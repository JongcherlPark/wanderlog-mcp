"""Diagnose whether 403 is UA-only or also IP/TLS based.

Try four levels of camouflage:
  T1) Bare gurume UA (Chrome 91) - baseline
  T2) Modern Chrome UA only
  T3) Modern Chrome UA + full sec-ch-ua / Accept / Accept-Language headers
  T4) curl_cffi (real Chrome TLS fingerprint)
"""

import httpx

URL = "https://tabelog.com/tokyo/rstLst/sushi/?SrtT=rt&PG=1"

def try_request(label, headers, use_curl_cffi=False):
    try:
        if use_curl_cffi:
            from curl_cffi import requests as cc
            resp = cc.get(URL, headers=headers, impersonate="chrome", timeout=30)
            print(f"[{label}] curl_cffi status={resp.status_code} len={len(resp.text)}")
        else:
            resp = httpx.get(URL, headers=headers, follow_redirects=True, timeout=30)
            print(f"[{label}] httpx status={resp.status_code} len={len(resp.text)}")
        if resp.status_code == 200 and "tabelog" in resp.text.lower():
            print(f"  -> sample title: {resp.text[resp.text.find('<title>'):resp.text.find('</title>')+8][:200]}")
    except Exception as e:
        print(f"[{label}] EXCEPTION: {type(e).__name__}: {str(e)[:200]}")

# T1: gurume's stock UA (Chrome 91)
try_request("T1 gurume UA", {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
})

# T2: Modern Chrome 132 UA only
try_request("T2 modern UA", {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
})

# T3: Modern UA + full Chrome header set
try_request("T3 full headers", {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "ja-JP,ja;q=0.9,en;q=0.8",
    "Accept-Encoding": "gzip, deflate, br, zstd",
    "DNT": "1",
    "Sec-CH-UA": '"Chromium";v="132", "Not_A Brand";v="24", "Google Chrome";v="132"',
    "Sec-CH-UA-Mobile": "?0",
    "Sec-CH-UA-Platform": '"Windows"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1",
})

# T4: curl_cffi with chrome TLS fingerprint
try_request("T4 curl_cffi chrome", {
    "Accept-Language": "ja-JP,ja;q=0.9,en;q=0.8",
}, use_curl_cffi=True)
