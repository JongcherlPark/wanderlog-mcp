"""Dump first 3000 chars of Tabelog Shizuoka page + all anchor hrefs matching shizuoka/.../ for inspection."""
import re
import sys
from curl_cffi import requests as cc
from bs4 import BeautifulSoup

import re
for pref in ["yamanashi", "kanagawa"]:
    resp = cc.get(f"https://tabelog.com/sitemap/{pref}/", impersonate="chrome", timeout=30)
    print(f"\n## {pref}")
    soup = BeautifulSoup(resp.text, "lxml")
    seen = set()
    for a in soup.find_all("a", href=True):
        href = a["href"]
        m = re.search(rf"/sitemap/{pref}/(A\d+)-(A\d+)/", href)
        if not m:
            continue
        slug = f"{pref}/{m.group(1)}/{m.group(2)}"
        if slug in seen:
            continue
        seen.add(slug)
        print(f"  {slug:32s} | {a.get_text(strip=True)[:40]}")
