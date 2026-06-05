"""Wrapper that monkey-patches httpx to use curl_cffi's Chrome TLS fingerprint,
then runs the gurume CLI / MCP server.

Tabelog uses TLS-level fingerprinting (JA3/JA4) to block standard Python HTTP
clients (httpx/requests/aiohttp). curl_cffi impersonates Chrome's TLS handshake
exactly, so requests pass through cleanly.

This patch replaces the sync `httpx.get` and the `httpx.AsyncClient`'s get/post
methods with curl_cffi-backed equivalents that return httpx.Response objects so
gurume's existing parsing code keeps working unchanged.

Usage:
  python gurume_patched.py mcp               # start MCP server (stdio)
  python gurume_patched.py search ...        # other gurume CLI commands
"""

from __future__ import annotations

import sys
from typing import Any

import httpx
from curl_cffi import requests as cc

_IMPERSONATE = "chrome"


_SKIP_HEADERS = {"content-encoding", "content-length", "transfer-encoding"}


def _to_httpx_response(cc_resp: Any, request: httpx.Request | None = None,
                      url: str | None = None, method: str = "GET") -> httpx.Response:
    """Convert a curl_cffi response to an httpx.Response.

    curl_cffi auto-decompresses the body, so we must strip Content-Encoding
    so httpx doesn't try to decompress again (causes 'incorrect header check').
    Same for Content-Length, which no longer matches after decompression.

    Also synthesize a dummy Request when gurume's parser code calls
    .raise_for_status() — httpx requires a request to be attached.
    """
    headers = []
    try:
        for k, v in cc_resp.headers.items():
            if str(k).lower() in _SKIP_HEADERS:
                continue
            headers.append((str(k), str(v)))
    except Exception:
        pass
    if request is None:
        request_url = url or (str(cc_resp.url) if hasattr(cc_resp, "url") else "https://tabelog.com/")
        request = httpx.Request(method, request_url)
    resp = httpx.Response(
        status_code=cc_resp.status_code,
        content=cc_resp.content,
        headers=headers,
        request=request,
    )
    return resp


# ---- Patch sync httpx.get ----
_orig_get = httpx.get


def patched_get(url, *, params=None, headers=None, cookies=None, auth=None,
                proxies=None, follow_redirects=False, verify=True, timeout=None,
                trust_env=True, **kwargs):
    h = dict(headers) if headers else {}
    h.setdefault("Accept-Language", "ja-JP,ja;q=0.9,en;q=0.8")
    cc_resp = cc.get(
        str(url),
        params=params,
        headers=h,
        cookies=cookies,
        timeout=timeout if isinstance(timeout, (int, float)) else 30,
        allow_redirects=bool(follow_redirects),
        impersonate=_IMPERSONATE,
    )
    return _to_httpx_response(cc_resp, url=str(url), method="GET")


httpx.get = patched_get


# ---- Patch httpx.AsyncClient ----
_OrigAsyncClient = httpx.AsyncClient


class _PatchedAsyncClient:
    """Drop-in replacement for httpx.AsyncClient that calls curl_cffi sync under the hood.

    gurume uses `async with httpx.AsyncClient(...) as client: await client.get(...)`.
    We don't need real async — curl_cffi sync calls return fast enough; wrapping
    each call in `asyncio.to_thread` keeps the event loop responsive.
    """

    def __init__(self, *args, timeout=None, follow_redirects=False, **kwargs):
        self._timeout = timeout if isinstance(timeout, (int, float)) else 30
        self._follow = bool(follow_redirects)
        # Store any cookies that gurume might pass in for session continuity
        self._cookies = kwargs.get("cookies")

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def get(self, url, *, params=None, headers=None, cookies=None, **kwargs):
        import asyncio
        h = dict(headers) if headers else {}
        h.setdefault("Accept-Language", "ja-JP,ja;q=0.9,en;q=0.8")

        def _do():
            return cc.get(
                str(url), params=params, headers=h,
                cookies=cookies or self._cookies,
                timeout=self._timeout,
                allow_redirects=self._follow,
                impersonate=_IMPERSONATE,
            )

        cc_resp = await asyncio.to_thread(_do)
        return _to_httpx_response(cc_resp, url=str(url), method="GET")

    async def post(self, url, *, params=None, headers=None, data=None, json=None, cookies=None, **kwargs):
        import asyncio
        h = dict(headers) if headers else {}
        h.setdefault("Accept-Language", "ja-JP,ja;q=0.9,en;q=0.8")

        def _do():
            return cc.post(
                str(url), params=params, headers=h, data=data, json=json,
                cookies=cookies or self._cookies,
                timeout=self._timeout,
                allow_redirects=self._follow,
                impersonate=_IMPERSONATE,
            )

        cc_resp = await asyncio.to_thread(_do)
        return _to_httpx_response(cc_resp, url=str(url), method="POST")

    async def aclose(self):
        return


httpx.AsyncClient = _PatchedAsyncClient


# ---- Area-slug patch for Shizuoka / Yamanashi / Kanagawa city-level lookups ----
# gurume's built-in area_mapping only supports prefecture-level slugs (and 3 cities:
# 札幌/名古屋/神戸). Sending "熱海市" returns slug=None which makes Tabelog fall back
# to the nationwide ranking page. We extend the slug table with the actual city /
# district codes scraped from https://tabelog.com/sitemap/{pref}/.
import re as _re

CUSTOM_AREA_PATHS: dict[str, str] = {
    # Shizuoka
    "葵区": "shizuoka/A2201/A220101",
    "駿河区": "shizuoka/A2201/A220101",
    "静岡市葵区": "shizuoka/A2201/A220101",
    "静岡市駿河区": "shizuoka/A2201/A220101",
    "静岡市": "shizuoka/A2201/A220101",
    "清水": "shizuoka/A2201/A220102",
    "清水区": "shizuoka/A2201/A220102",
    "静岡市清水区": "shizuoka/A2201/A220102",
    "浜松": "shizuoka/A2202/A220201",
    "浜松市": "shizuoka/A2202/A220201",
    "袋井": "shizuoka/A2202/A220202",
    "磐田": "shizuoka/A2202/A220202",
    "森町": "shizuoka/A2202/A220202",
    "掛川": "shizuoka/A2202/A220203",
    "掛川市": "shizuoka/A2202/A220203",
    "湖西": "shizuoka/A2202/A220204",
    "新居": "shizuoka/A2202/A220204",
    "焼津": "shizuoka/A2203/A220301",
    "藤枝": "shizuoka/A2203/A220301",
    "島田": "shizuoka/A2203/A220302",
    "島田市": "shizuoka/A2203/A220302",
    "菊川": "shizuoka/A2203/A220303",
    "御前崎": "shizuoka/A2203/A220303",
    "牧之原": "shizuoka/A2203/A220303",
    "富士": "shizuoka/A2204/A220401",
    "富士市": "shizuoka/A2204/A220401",
    "富士宮": "shizuoka/A2204/A220401",
    "富士宮市": "shizuoka/A2204/A220401",
    "御殿場": "shizuoka/A2204/A220402",
    "御殿場市": "shizuoka/A2204/A220402",
    "裾野": "shizuoka/A2204/A220402",
    "沼津": "shizuoka/A2205/A220501",
    "沼津市": "shizuoka/A2205/A220501",
    "三島": "shizuoka/A2205/A220501",
    "三島市": "shizuoka/A2205/A220501",
    "清水町": "shizuoka/A2205/A220501",  # 駿東郡清水町
    "長泉": "shizuoka/A2205/A220501",
    "熱海": "shizuoka/A2205/A220502",
    "熱海市": "shizuoka/A2205/A220502",
    "函南": "shizuoka/A2205/A220502",
    "函南町": "shizuoka/A2205/A220502",
    "伊東": "shizuoka/A2205/A220503",
    "伊東市": "shizuoka/A2205/A220503",
    "下田": "shizuoka/A2205/A220503",
    "下田市": "shizuoka/A2205/A220503",
    "東伊豆": "shizuoka/A2205/A220503",
    "東伊豆町": "shizuoka/A2205/A220503",
    "河津": "shizuoka/A2205/A220503",
    "河津町": "shizuoka/A2205/A220503",
    "韮山": "shizuoka/A2205/A220504",
    "修善寺": "shizuoka/A2205/A220504",
    "伊豆": "shizuoka/A2205/A220504",
    "伊豆市": "shizuoka/A2205/A220504",
    "伊豆の国": "shizuoka/A2205/A220504",
    "伊豆の国市": "shizuoka/A2205/A220504",
    "西伊豆": "shizuoka/A2205/A220505",
    "西伊豆町": "shizuoka/A2205/A220505",
    "南伊豆": "shizuoka/A2205/A220505",
    "南伊豆町": "shizuoka/A2205/A220505",
    "松崎": "shizuoka/A2205/A220505",
    "松崎町": "shizuoka/A2205/A220505",
    # Yamanashi
    "甲府": "yamanashi/A1901/A190101",
    "甲斐": "yamanashi/A1901/A190101",
    "中央": "yamanashi/A1901/A190101",
    "山梨市": "yamanashi/A1901/A190102",
    "笛吹": "yamanashi/A1901/A190103",
    "石和温泉": "yamanashi/A1901/A190103",
    "甲州市": "yamanashi/A1901/A190104",
    "北杜": "yamanashi/A1902/A190201",
    "小淵沢": "yamanashi/A1902/A190201",
    "清里": "yamanashi/A1902/A190201",
    "韮崎市": "yamanashi/A1902/A190202",
    "富士吉田": "yamanashi/A1903/A190301",
    "富士吉田市": "yamanashi/A1903/A190301",
    "山中湖": "yamanashi/A1903/A190302",
    "忍野": "yamanashi/A1903/A190302",
    "河口湖": "yamanashi/A1903/A190303",
    "鳴沢": "yamanashi/A1903/A190303",
    "富士河口湖": "yamanashi/A1903/A190303",
    "富士河口湖町": "yamanashi/A1903/A190303",
    "大月": "yamanashi/A1905/A190501",
    "都留": "yamanashi/A1905/A190501",
    "上野原": "yamanashi/A1905/A190502",
    "道志": "yamanashi/A1905/A190502",
    # Kanagawa (Hakone & nearby)
    "小田原": "kanagawa/A1409/A140901",
    "南足柄": "kanagawa/A1409/A140902",
    "箱根": "kanagawa/A1410/A141001",
    "箱根町": "kanagawa/A1410/A141001",
    "湯河原": "kanagawa/A1410/A141002",
    "真鶴": "kanagawa/A1410/A141002",
}


def _normalize_area_query(s: str) -> str:
    """Strip parens-prefecture qualifier like '西伊豆町(静岡県 賀茂郡)' -> '西伊豆町'.
    Also remove leading/trailing whitespace."""
    if not s:
        return s
    s = s.strip()
    m = _re.match(r"^([^(\s（]+)", s)
    return m.group(1) if m else s


def _patched_get_area_slug(area_name: str) -> str | None:
    """Drop-in replacement for gurume.area_mapping.get_area_slug that also knows about
    city / district codes for Shizuoka / Yamanashi / Kanagawa."""
    from gurume import area_mapping as _am

    candidates = []
    if area_name:
        candidates.append(area_name)
        candidates.append(_normalize_area_query(area_name))
        for sfx in ("市", "町", "村", "区"):
            if area_name.endswith(sfx):
                candidates.append(area_name[: -len(sfx)])

    for c in candidates:
        if c in CUSTOM_AREA_PATHS:
            return CUSTOM_AREA_PATHS[c]

    for c in candidates:
        s = _am._lookup_area_path(c)
        if s:
            return s

    return None


def _install_area_patch() -> None:
    """Override the area_mapping.get_area_slug symbol in every module that imports it.
    Must be called *before* gurume.search/restaurant runs."""
    import gurume.area_mapping as _am
    import gurume.search as _gs
    import gurume.restaurant as _gr
    import gurume.suggest as _gsug
    _am.get_area_slug = _patched_get_area_slug
    _gs.get_area_slug = _patched_get_area_slug
    _gr.get_area_slug = _patched_get_area_slug
    try:
        _gsug.get_area_slug = _patched_get_area_slug  # type: ignore[attr-defined]
    except AttributeError:
        pass


# ---- Now import & dispatch to gurume's CLI ----
def main() -> None:
    # Defer gurume import until after patch is in place
    _install_area_patch()
    from gurume.cli import app  # typer.Typer instance
    # Re-route argv so typer parses the user's args
    sys.argv = [sys.argv[0]] + sys.argv[1:]
    app()


if __name__ == "__main__":
    main()
