"""Monkey-patch gurume's hardcoded User-Agent to a current Chrome UA, then attempt a search.

If this works, we can produce an MCP-wrapper script that does the same patch
before invoking gurume.cli.main().
"""

import json

# Modern Chrome 132 UA (Tabelog should accept this)
MODERN_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/132.0.0.0 Safari/537.36"
)

import gurume.search
import gurume.restaurant
import gurume.detail
import gurume.suggest

print("Before override:")
print("  search.USER_AGENT     :", gurume.search.USER_AGENT)
print("  restaurant.USER_AGENT :", gurume.restaurant.USER_AGENT)

gurume.search.USER_AGENT = MODERN_UA
gurume.restaurant.USER_AGENT = MODERN_UA
gurume.detail.USER_AGENT = MODERN_UA
gurume.suggest.USER_AGENT = MODERN_UA

print("\nAfter override -> trying search...\n")

from gurume.restaurant import query_restaurants, SortType, RestaurantSearchRequest

# Test 1: Direct sync helper
try:
    restaurants = query_restaurants(area="銀座", keyword="寿司", sort_type=SortType.RANKING)
    print(f"[TEST 1] query_restaurants(area=銀座, keyword=寿司) -> {len(restaurants)} results")
    for r in restaurants[:3]:
        print(f"  - {r.name}  rating={r.rating}  url={r.url}")
except Exception as e:
    print(f"[TEST 1] EXCEPTION: {type(e).__name__}: {e}")

print()

# Test 2: RestaurantSearchRequest (used by MCP)
try:
    req = RestaurantSearchRequest(area="熱海", cuisine="寿司", sort_type=SortType.RANKING)
    rs = req.search_sync()
    print(f"[TEST 2] RestaurantSearchRequest(熱海, 寿司) -> {len(rs)} results")
    for r in rs[:3]:
        print(f"  - {r.name}  rating={r.rating}")
except Exception as e:
    print(f"[TEST 2] EXCEPTION: {type(e).__name__}: {e}")

print()

# Test 3: Verify it's reading our patched constant
print(f"[TEST 3] final patched value: {gurume.search.USER_AGENT}")
