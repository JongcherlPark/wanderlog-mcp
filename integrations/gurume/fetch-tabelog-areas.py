"""Fetch Tabelog prefecture index pages to map city/district names -> URL slugs."""
import json
import re
import sys
from curl_cffi import requests as cc
from bs4 import BeautifulSoup

PREFS = ["shizuoka", "kanagawa", "yamanashi"]

result = {}
for pref in PREFS:
    url = f"https://tabelog.com/{pref}/"
    print(f"FETCH {url}", file=sys.stderr)
    resp = cc.get(url, impersonate="chrome", timeout=30, allow_redirects=True)
    if resp.status_code != 200:
        print(f"  status={resp.status_code}", file=sys.stderr)
        continue
    soup = BeautifulSoup(resp.text, "lxml")
    # Tabelog index pages have anchors like <a href="/shizuoka/A2202/"> with text labels
    # Look at <a> with href matching /{pref}/A{n}/ pattern
    pat = re.compile(rf"^/{pref}/(A\d+)/(?:(A\d+)/)?$")
    found = {}
    for a in soup.find_all("a", href=True):
        m = pat.match(a["href"])
        if not m:
            continue
        a1, a2 = m.group(1), m.group(2)
        label = a.get_text(strip=True)
        if not label or len(label) > 60:
            continue
        slug = f"{pref}/{a1}" + (f"/{a2}" if a2 else "")
        # Skip duplicates (keep first label that is purely Japanese)
        if slug in found:
            continue
        found[slug] = label
    result[pref] = found
    print(f"  {len(found)} area entries", file=sys.stderr)

print(json.dumps(result, ensure_ascii=False, indent=2))
