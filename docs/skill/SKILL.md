---
name: wanderlog
description: Manages Wanderlog trips through the wanderlog-mcp server — lists trips, exports them to local Markdown/JSON, creates new trips, edits itineraries, pushes scenario variants, and (when @shinzolabs/gmail-mcp is installed) scans the user's Gmail to detect booking changes and reflect them in Wanderlog. Use when the user mentions Wanderlog, asks to view/edit their trips, wants to save a trip plan as a file, build a new trip from a plan file, sync local changes back to Wanderlog, scan email for travel updates, or work with travel itineraries in any way.
---

# Wanderlog Trip Management

Manages the user's Wanderlog account via the `wanderlog-mcp` server (installed in `~/.cursor/mcp.json`). Supports bidirectional sync: pull trips from Wanderlog into local Markdown/JSON files, build scenario variants locally, and push modifications back as new trips or edits. When the optional `@shinzolabs/gmail-mcp` server is also installed, supports scanning the user's Gmail for booking confirmations/changes/cancellations and reflecting them into Wanderlog trips after explicit user confirmation (Workflow E).

## File Storage Convention

All trip files live under `C:\Users\User\wanderlog-trips\`. Name files using the pattern `<destination>-<start_date>[.<version>][.qualifier].<ext>`:

| Pattern | Purpose | Example |
|---|---|---|
| `<dest>-<YYYY-MM-DD>.{json,md}` | Original export from Wanderlog | `shizuoka-2026-05-21.md` |
| `<dest>-<YYYY-MM-DD>.<version>.{json,md}` | Local scenario variant (planning only, not pushed) | `shizuoka-2026-05-21.rain_ver.md` |
| `<dest>-<YYYY-MM-DD>.<version>-on-wanderlog.{json,md}` | Re-export after pushing variant to Wanderlog (verification) | `shizuoka-2026-05-21.rain_ver-v2-on-wanderlog.md` |
| `<dest>-<YYYY-MM-DD>.<version>.plan.json` | Plan JSON consumed by `push-trip.js` to create a new trip | `shizuoka-2026-05-21.rain_ver.plan.json` |

**`.md`** = human-readable Wanderlog-formatted text (also editable). **`.json`** = original MCP response wrapper around the same text, plus metadata.

## Helper Scripts

Pre-built scripts in `~/.cursor/wanderlog-setup/`:

| Script | Purpose |
|---|---|
| `export-trip.js <trip_key> <output_basename>` | Pulls a trip from Wanderlog → writes `<basename>.json` + `<basename>.md` |
| `push-trip.js <plan.json>` | Reads a plan JSON → creates a new trip (rate-limited 2s between calls) |
| `get-cookie-via-cdp.js` | Re-extract `connect.sid` cookie when expired (~1 year) |

All scripts auto-read the cookie from `~/.cursor/mcp.json`. Run them from `~/.cursor/wanderlog-setup/` so they can find `node_modules`.

PowerShell PATH refresh is needed if Node was just installed:
```powershell
$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")
```

## Workflow A — Export trip to local files

When the user asks to save/export/download a trip:

1. If trip_key unknown, call `wanderlog_list_trips` (MCP) and show the user the list.
2. Run the export script:
   ```powershell
   Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
   node export-trip.js <trip_key> <destination-startdate>
   ```
3. Show the generated `.md` file preview to the user.

## Workflow B — Create a scenario variant (local only)

When the user asks for "a version of this trip for X" (rain, sunny, kids, budget, etc.):

1. Read the original `.md` and `.json` to understand fixed vs. modifiable elements:
   - **Fixed**: flights, existing hotel bookings with cancellation deadlines, reservations with IDs
   - **Modifiable**: places per day, day headings, future bookings
2. Identify the variant's theme and what changes (places to remove, places to add, hotels to swap).
3. Write **both** `.md` (human-readable narrative) and `.json` (structured) files using the variant naming convention.
4. Each variant JSON should include a `changes_from_original` block listing hotels_changed, places_added, places_removed for traceability.

Do NOT push to Wanderlog yet — variants are planning artifacts. Push only when the user confirms.

## Workflow C — Push a variant as a NEW trip in Wanderlog

When the user says "add this to wanderlog as a new trip" or "make a separate trip":

1. Convert the variant scenario into a **plan JSON** (see [reference.md](reference.md) for the full schema).
2. Save it as `<dest>-<date>.<version>.plan.json` in `wanderlog-trips/`.
3. Run:
   ```powershell
   Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
   node push-trip.js "C:\Users\User\wanderlog-trips\<dest>-<date>.<version>.plan.json"
   ```
4. Re-export the new trip after ~10 seconds wait (ShareDB sync) to verify:
   ```powershell
   node export-trip.js <new_trip_key> <dest>-<date>.<version>-on-wanderlog
   ```
5. Inspect the result for missing items (see [reference.md](reference.md) "Critical pitfalls").

## Workflow D — Edit an existing trip

When the user asks to modify an existing trip (add place, change time, rename day, etc.):

1. Look up the trip_key (from a known basename or via `wanderlog_list_trips`).
2. Use MCP tools directly with `trip_key`:
   - Add place: `wanderlog_add_place` (with `day`, `start_time`, `end_time`, `note`)
   - Update existing place: `wanderlog_annotate_place`
   - Remove place: `wanderlog_remove_place`
   - Rename day: `wanderlog_rename_day`
   - Add hotel/note/checklist: `wanderlog_add_hotel` / `_add_note` / `_add_checklist`
3. **Wait 1-2 seconds between calls** even for single edits, to avoid ShareDB conflicts.
4. After the edit, re-export the trip to update the local file.

## Workflow E — Scan Gmail and reflect changes into Wanderlog

Requires the `gmail` MCP server (`@shinzolabs/gmail-mcp`) to be registered in `~/.cursor/mcp.json`. See [reference.md](reference.md) → "Gmail MCP setup" if missing.

When the user asks "scan my email for travel changes", "check Gmail for booking updates", "내 메일에서 여행 관련 변경사항 찾아줘" or similar:

1. **Identify target trip(s)** — Ask the user which trip to reconcile against if ambiguous. Get the relevant `trip_key` and date range (start_date − 60 days → end_date + 7 days is a reasonable default search window).
2. **Build a Gmail search query** combining typical sender domains and travel keywords. Use Gmail search syntax (works with `gmail_list_messages` `q` param):
   ```
   (from:(*@booking.com OR *@agoda.com OR *@hotels.com OR *@expedia.com
          OR *@airbnb.com OR *@rakuten*.com OR *@jal.co.jp OR *@ana.co.jp
          OR *@flypeach.com OR *@jejuair.net OR *@koreanair.com OR *@asiana.com
          OR *@hertz.com OR *@toyotarentacar.com OR *@kayak.com OR *@wanderlog.com)
    OR subject:(reservation OR confirmation OR booking OR itinerary OR cancel
                OR change OR refund OR "체크인" OR "예약" OR "변경" OR "취소"))
   after:YYYY/MM/DD before:YYYY/MM/DD
   -label:Wanderlog-Processed
   ```
   - Tune sender list to known providers from the existing trip notes (hotels, airlines).
   - The `-label:Wanderlog-Processed` exclusion prevents reprocessing once you label handled mails (step 7).
3. **List candidates**: `gmail_list_messages` with `maxResults=30, q=<query>`. Then `gmail_get_message` per candidate (with `format="full"`) to read subject + body. Decode base64url body parts; for `text/html` parts strip tags or prefer `text/plain` alternative.
4. **Classify each mail** into one of:
   - `NEW` — fresh confirmation for a booking not yet in the trip
   - `UPDATE` — change to an existing booking (time, room, flight no., price)
   - `CANCEL` — cancellation notice
   - `IRRELEVANT` — promotional / unrelated → skip
5. **Cross-reference with the trip**: Run `wanderlog_get_trip(trip_key)` (or read the local `.md` export). Match hotel/flight by name, date, confirmation number. Note ambiguous matches.
6. **Show the user a summary table and ASK for confirmation** before any write. Format:
   | # | Type | Source mail (subject, date) | Proposed Wanderlog action | Confidence |
   Wait for user approval. Allow per-item rejection. **Never auto-write without explicit "go" / "apply" / "반영해줘".**
7. **Apply approved changes via wanderlog-mcp** with the same 2-second rate-limit rule (see Pitfall #1):
   - NEW hotel → `wanderlog_add_hotel`
   - NEW activity → `wanderlog_add_place` (with `note` capturing the confirmation #)
   - UPDATE → `wanderlog_annotate_place` (update `start_time`/`end_time`/`note`) — if the change is to a hotel and structure differs, fold it into the place's note rather than recreating
   - CANCEL → `wanderlog_remove_place` (and add a freestanding day note explaining the cancellation, so context is preserved)
   - After each successful action, label the source mail: `gmail_modify_message(messageId, addLabelIds=["Wanderlog-Processed"])` (create the label first with `gmail_create_label` if it doesn't exist — check via `gmail_list_labels`).
8. **Append to changelog**: write a dated entry to `C:\Users\User\wanderlog-trips\<dest>-<date>.changelog.md` with one bullet per applied change, including source mail subject + date + Gmail message ID so the trail is reproducible.
9. **Re-export the trip** after ~5 s so the local `.md/.json` reflects the new state.

### Search query construction tips
- Start narrow (specific hotel/airline domain you already know is in the trip), expand if no hits.
- For Japanese hotels, also include the Japanese name in `subject:` searches — many hotel chains send Japanese-only confirmations: `subject:(予約 OR 確認 OR キャンセル)`.
- Date narrowing matters: travel confirmations arrive 1–3 months pre-trip and changes can land days before; default to `start_date − 90 days` → `end_date + 3 days`.
- If user mentions a specific event ("호텔이 취소됐다는 메일 왔어"), search directly: `from:hotel-domain subject:cancel after:2026/05/01`.

## Workflow F — Add Japan navigation MAPCODEs to every place

When the user asks "마프코드 추가해줘", "일본 내비게이션용 코드 알려줘", "let me find the Japan mapcode for each place", etc.:

1. **Fetch the trip's raw tripPlan with embedded Google Places coords** via the REST endpoint (the MCP `get_trip` tool does NOT include coords):
   ```powershell
   node "$HOME\.cursor\wanderlog-setup\fetch-trip-geos.js" <trip_key> <basename>
   ```
2. **Extract every place from the 4 user-facing sections** (`호텔 및 숙소` / `Places to visit` / `식당` / `쇼핑`):
   ```powershell
   node "$HOME\.cursor\wanderlog-setup\extract-places-with-coords.js"
   ```
3. **Resolve mapcodes via japanmapcode.com** (POST `lat=&lng=` → `{success, mapcode}` JSON — Denso numeric format, the one car satnavs actually accept):
   ```powershell
   node "$HOME\.cursor\wanderlog-setup\fetch-mapcodes.js"
   ```
4. **Apply with `wanderlog_annotate_place`** — ordinal prefix `"1st <name>"` + 2s sleep + note arg = only the new mapcode fragment (Pitfall #15: `annotate_place` prepends, never replaces):
   ```powershell
   node "$HOME\.cursor\wanderlog-setup\apply-mapcodes.js"
   ```

Result: every place note begins with `🚗 MAPCODE: <Denso-numeric>` followed by any pre-existing note. Use `mapcode.com` for non-Japan trips; use **japanmapcode.com** for Japan because most factory navis (Toyota/Nissan/Honda) reject the alphanumeric format `mapcode.com` returns.

Full pipeline details, schemas, and gotchas: [reference.md](reference.md) → "Japan MAPCODE pipeline".

## Workflow G — Add nearest-parking lots to every place

When the user asks "주차장도 추가해줘", "Find parking spots near each place", "주차 마프코드도", etc. — typically run after Workflow F so the parking line lands above the mapcode line.

For each place, prepend a single line to its note:
- **Hotels with self-parking** (wanderlog amenities has `Free parking` / `Paid parking` / etc.) → `🅿 자체 주차장: <amenity list>`
- **Hotels with no amenity data** → `🅿 주차 정보 불명 — 호텔에 직접 확인`
- **Attractions / restaurants / shops** → run Google Places autocomplete("parking", radius=1500m) via wanderlog's REST passthrough → fetch each candidate's `getPlaceDetails` for coordinates → keep the closest 3 → fetch each parking's Denso mapcode via japanmapcode.com → emit `🅿 인근: <name1> (<distance>m, MC:<code>) / <name2> ... / <name3> ...`
- **No Google results** → `🅿 인근 등록 주차장 없음 — 현장 안내 따르기`

### Pipeline scripts
```powershell
# 1. (one-time) probe data quality on a few samples — confirm OSM vs Google coverage
node "$HOME\.cursor\wanderlog-setup\parking-probe.js"

# 2. collect parking info for every place in the 4 sections
node "$HOME\.cursor\wanderlog-setup\enrich-parking.js"

# 3. prepend the 🅿 line via wanderlog_annotate_place (2 s rate-limit)
node "$HOME\.cursor\wanderlog-setup\apply-parking.js"
```

### Why Google Places passthrough beats OSM
OSM data is rich for Japanese city centers (Times24, 三井のリパーク chains tagged with `fee=yes` and capacity) but **0 hits within 1.5 km of most rural attractions** (mountain shrines, waterfalls, coastal lookouts). Google Places knows about temple parking lots, food-park lots, and named single-parcel lots that OSM lacks. Use the wanderlog cookie-authenticated passthrough at `/api/placesAPI/autocomplete/v2` (free, no Google API key needed).

### Honest limitations
- Distance is **straight-line haversine**, not road-following. Actual walking time can be longer.
- "Most efficient" is **distance-only**. Google Places autocomplete does NOT expose fee or operating hours; `getPlaceDetails.amenities` has some `Free parking` flags but coverage is uneven.
- ~5-10% of rural places still return 0 candidates within 1500 m — note clearly says "현장 안내 따르기". For these, the user must rely on at-site signage or the destination's own parking lot at the spot.
- The parking lot's own mapcode in the note **is what the user types into the satnav**, not the place's mapcode (which is the place's exact coords, often not navigable by car).

### v2 boost — query diversification for weak cases
When the user wants higher-quality parking data ("주차장 정보 좀 더 보강", "더 가까운 데 있는지 다시 찾아봐"), run the v2 enrichment to refine cases where v1 missed close-in options:

1. **Identify WEAK** from `shizuoka-2026-05-21.parking.json` (or whatever the v1 output file is): `nearby` empty, OR closest >800m, OR ≤2 candidates with closest >500m. Typically 15-25 of 40 places qualify.
2. **Re-query with 5 variants** via `enrich-parking-v2.js`:
   - Google Places autocomplete: `parking` (en), `駐車場` `コインパーキング` `観光駐車場` `道の駅` (ja)
   - OSM Overpass (`overpass.kumi.systems`, `amenity=parking` nodes+ways+relations, 1500m)
   - Dedupe by `place_id` (Google) or 50m proximity (cross-source); sort by distance; top-5 with mapcode.
3. **Filter to HUGE only** before applying: `analyze-v2.js` classifies as HUGE if a new candidate is `<200m` OR represents `≥50%` distance reduction vs v1. SMALL/MODERATE updates create noise — skip them.
4. **Apply v2 line** via `apply-parking-v2.js` with a different prefix (`🅿+ 더 가까운 주차장: ...`) so users can compare against the v1 line, which is preserved (Pitfall #15 prepend behavior).

In Shizuoka test: 21 weak cases → 12 HUGE improvements (e.g. Haikara Chinese Nisshintei 671m → 18m, Shuzenji Temple 3252m → 130m, Dogashima Shokudo 3099m → 117m). 9 cases stayed v1-only because there really are no closer registered parking lots within 1.5km.

### Real-time availability (満空情報) — out of scope, only NAVITIME has it for personal-friendly access
PPPark!/Akippa/Parkopedia/HERE/TomTom/Times24/三井リパーク all have either no public API, OEM-only B2B pricing, or block reverse-engineering by ToS. **NAVITIME 駐車場検索 API** is the only realistic option (5-min availability updates, 99,000 lots, ¥0 for 90 days via trial form at `https://api-sdk.navitime.co.jp/api/specs/contact_trial.html`). Form is marked "法人企業様向け" but does not technically block individual applications. JARTIC VICS data is past-only and ¥100K/year via DVD. Government open data (国土数値情報 etc.) covers static parking lots, not availability.

Full details + worked example: [reference.md](reference.md) → "Parking pipeline".

## Critical Pitfalls (Learned the Hard Way)

These are non-obvious failures that happen with `wanderlog-mcp` + Wanderlog's ShareDB. **Always apply.**

### 1. Always rate-limit at 2 seconds between calls
Fast bursts cause day mapping to shift by one (places for May 22 land on May 21, etc.). `push-trip.js` enforces this; if calling MCP directly with multiple ops, sleep 1.5–2s between each.

### 2. Japanese place names need kanji/hiragana, not Korean
Search matching is weak for Korean transliterations. Use the original Japanese:
- `기노미야 신사` → `来宮神社`
- `MOA 미술관` → `MOA美術館`
- `가도와키 현수교` → `門脇つり橋`
- `도가시마 톰볼로` → `堂ヶ島 トンボロ`

If Korean fails, fall back to English standard name, then Japanese kanji. For famous chain stores keep brand name (e.g. `Shizuoka Isetan` matches; `시즈오카 이세탄` does not).

### 3. "Place not found" hides in successful responses
`wanderlog_add_place` returns `isError: false` even when the place wasn't matched — the text says `"Place not found"`. Always scan response text for `not found`, `submit op timeout`, and `^error:`. `push-trip.js` already does this.

### 4. Restaurants inside hotels collapse to the hotel
Searching `Japanese Cuisine FUJI Nippondaira Hotel` resolves to the hotel itself (duplicate entry). Either:
- Fold the restaurant into a `note` on the hotel place ("19:00 dinner @ FUJI, reservation ID XXX"), or
- Add the restaurant in a freestanding day note instead of as a place.

### 5. Some categories cannot be expressed via MCP
Wanderlog has these block types that `wanderlog-mcp` does NOT support; preserve them in notes:
- Rental car blocks
- Flights (use a day intro note instead)
- Reservations with structured fields (use notes)

### 6. Trip deletion requires the Wanderlog web UI
There is no `wanderlog_delete_trip` MCP tool. Direct the user to https://wanderlog.com/plan/<trip_key> → Trip settings → Delete.

### 7. ShareDB sync delay after creation
After `wanderlog_create_trip` the new trip may return "ShareDB handshake timeout" on immediate `wanderlog_get_trip`. Wait 10–15s before re-export.

### 8. Wanderlog UI does not auto-sort by time
Places added later appear at the bottom of a day even if their `start_time` is earlier. The user has to drag-reorder in Wanderlog. Order the calls in time-sequence within each day to minimize cleanup.

### 9. Gmail body decoding via `@shinzolabs/gmail-mcp` is NOT standard Gmail API
Important non-obvious facts about this MCP server's `get_message` tool:
1. **Tool name is `get_message`, NOT `gmail_get_message`** (no prefix). Same for `list_messages`, `modify_message`, `list_labels`, `create_label`.
2. **`body.data` is already plain UTF-8 text**, not base64url-encoded. Do not call `Buffer.from(.., "base64url")`.
3. **`includeBodyHtml: false` (default) returns empty `body.data` for HTML-only mails** — always pass `includeBodyHtml: true` if you need full content. Many Japanese/Korean hotel confirmations are HTML-only.
4. **No `format` or `userId` parameter** — only `id` and `includeBodyHtml`.

See [reference.md](reference.md) → "Gmail MCP Tool Reference" for the full corrected schema + extractor.

### 10. Never auto-apply Gmail-derived changes without user confirmation
Email parsers can hallucinate hotel names, mis-extract dates (Korean ISO vs US format), or pick up cancelled-and-replaced bookings as still-active. Always present a summary and require explicit user approval before any `wanderlog_*` write. The `Wanderlog-Processed` label is set *after* the write succeeds, not before — so a misapplied write can be detected and re-run.

### 11. Wanderlog's own Gmail integration vs. this skill
Wanderlog has a built-in Gmail-scanning feature (Settings → Linked mailboxes) that auto-adds confirmations to *some* trip. If the user has it enabled, expect duplicate entries when Workflow E also writes. Either ask the user to disable Wanderlog's built-in scanner, or always check for existing duplicates via `wanderlog_get_trip` before adding a NEW item.

### 12. gmail-mcp helper scripts need PORT override + 3s boot delay + taskkill
Three independent gotchas when writing ad-hoc Node helper scripts that spawn `@shinzolabs/gmail-mcp`:
- **PORT conflict**: the server also opens an HTTP listener (default 3000). Pass `env: { PORT: "3047" }` (or another free port) per helper script to avoid `EADDRINUSE`.
- **Boot delay**: 3 seconds between `spawn(...)` and the first `initialize` JSON-RPC message, or initialize silently times out with empty stderr.
- **Tree-kill on Windows**: `child.kill()` after `spawn(..., { shell: true })` leaves the grandchild node process alive holding the port. Use `taskkill /F /T /PID <pid>` for true cleanup.

`wanderlog-mcp` does not need any of these (no HTTP port, fast boot, no zombie process).

### 13. `wanderlog_annotate_place` returns "Multiple places match" as success
When a hotel name appears both in `🏨 호텔 및 숙소` and in a day section (very common — Asebino, Nippondaira, etc.), the call returns `isError: false` with text starting `Multiple places match "<name>":`. Custom failure detectors must include this pattern. Retry with an ordinal prefix: `"1st <name>"` targets the hotel entry, `"2nd <name>"` targets the day entry. Booking-related notes (room, price, reservation number) belong on the **hotel** (1st) entry.

### 15. `annotate_place` PREPENDS to the existing note — it does NOT replace
Quill Delta `{ insert: "<text>\n" }` op (rich-text subtype) operates at cursor position 0, so the new text is inserted **before** the existing note instead of replacing it. Consequences:
- If you naively send `note = "<existing>\n<new line>"` thinking it replaces the note, the result is `"<existing>\n<new line><existing>"` — the original text appears twice.
- For **empty** notes this works fine: insert-into-empty-doc looks like a clean write.
- **Correct pattern for adding content to a non-empty note**: send only the new fragment as `note` argument. Example: `note = "🚗 MAPCODE: 25 536 186*25"`. Result: `"🚗 MAPCODE: 25 536 186*25\n<existing>"` — new content prepended, original preserved exactly once.
- If you must completely replace a note, there is no MCP tool for that — direct ShareDB op (`retain` + `delete` + `insert`) is needed, or have the user edit it in the Wanderlog web UI.

### 16. Japan navigation MAPCODE (Denso numeric format) via japanmapcode.com
For Japanese rental-car trips, adding the **Denso numeric mapcode** (e.g. `25 536 186*25`) to every place note is highly useful — Toyota/Nissan/Honda factory navi systems accept it as the most precise & reliable destination input.

- **Coordinates source**: Wanderlog's `/api/tripPlans/{tripKey}` REST endpoint returns each itinerary block's `place.geometry.location.lat/lng` (Google Places format). The `wanderlog_get_trip` MCP tool does NOT expose coords; fetch the raw REST response with cookie auth instead. See `~/.cursor/wanderlog-setup/fetch-trip-geos.js`.
- **Mapcode service**: `POST https://japanmapcode.com/mapcode` with `Content-Type: application/x-www-form-urlencoded` body `lat=<f>&lng=<f>` returns `{success, mapcode}` JSON. Free, no key. Note `mapcode.com` returns a different alphanumeric format (`NN2.SK`) that Japanese factory navis often reject — use **japanmapcode.com** for the Denso numeric format that car navis actually accept.
- **Denso's own server `post.denso-communications.jp` is dead** (DNS no longer resolves) — older scraping scripts referencing it will fail.
- **Pipeline** (see `~/.cursor/wanderlog-setup/extract-places-with-coords.js`, `fetch-mapcodes.js`, `apply-mapcodes.js`):
  1. fetch tripPlan → extract `(name, lat, lng, existing_note)` for the 4 user-facing sections (`호텔 및 숙소`, `Places to visit`, `식당`, `쇼핑`)
  2. POST each coord to `japanmapcode.com/mapcode` (500ms apart is polite)
  3. `wanderlog_annotate_place(place="1st <name>", note="🚗 MAPCODE: <code>")` with 2s sleep
  4. Always use `"1st <name>"` ordinal prefix so the mapcode lands on the category-section entry, not the duplicate day-section entry.
- **Failure modes**:
  - Names containing unicode quotation marks (`U+201C` `"`, `U+201D` `"`) won't match via exact/substring normalize (does not strip them). Fallback: try a substring like `"1st <name-without-quotes>"`.
  - If the place's name has no existing note, do NOT include the existing text in your `note` arg (per Pitfall #15); otherwise you get duplication. For places that already had a note (typically only hotels), send only the mapcode line — it will prepend cleanly.

### 14. CDP-based cookie capture returns anonymous sessions
`get-cookie-via-cdp.js` opens Chrome in a temp profile with no SSO, so the captured `connect.sid` is anonymous and rejected by `wanderlog-mcp`. Solutions:
1. Ask the user to manually copy `connect.sid` from their main Chrome (F12 → Application → Cookies → wanderlog.com) and paste it in chat. **Most reliable.**
2. Use `get-cookie-validated.js` which validates each candidate cookie against wanderlog-mcp before accepting. **Slow but correct.**

The naive HTTP probe (`GET /me`, `GET /home`) is unreliable: wanderlog is a React SPA and most paths return 200 HTML even for anonymous sessions.

## When something fails

- **One specific place failed**: retry with alternate name variants (Japanese kanji, English standard, with/without city suffix). 4-5 variants usually find one match.
- **Many items dropped**: ShareDB race condition — the trip is salvageable but messy. Best path: ask the user to delete the trip in the Wanderlog UI, then run `push-trip.js` again from the plan JSON.
- **Cookie expired** (`Wanderlog session invalid or expired`): run `node get-cookie-via-cdp.js`, paste new cookie into `~/.cursor/mcp.json` `mcpServers.wanderlog.env.WANDERLOG_COOKIE`, restart Cursor.
- **Gmail "invalid_grant" or 401** (`gmail` MCP tool calls fail with auth error): the OAuth refresh token in `~/.gmail-mcp/credentials.json` was revoked or expired. Re-run `npx -y @shinzolabs/gmail-mcp auth` to regenerate, then restart Cursor.
- **Gmail "Insufficient Permission" / scope error**: the granted OAuth scopes are missing one needed by an MCP tool. Easiest fix is to delete `~/.gmail-mcp/credentials.json` and re-run the auth flow; if a new scope was added by the MCP package, also delete and recreate the OAuth client in Google Cloud Console.

## Available MCP Tools (Summary)

14 tools, full schemas in [reference.md](reference.md):

```
Reading:  wanderlog_list_trips, wanderlog_get_trip, wanderlog_get_trip_url, wanderlog_search_places
Trip:     wanderlog_create_trip, wanderlog_update_trip_dates, wanderlog_rename_day
Content:  wanderlog_add_place, wanderlog_annotate_place, wanderlog_remove_place,
          wanderlog_add_hotel, wanderlog_add_note, wanderlog_add_checklist, wanderlog_add_expense
```

## Initial Setup (only needed once per machine)

If the helper scripts or `~/.cursor/mcp.json` `wanderlog` entry are missing, see [reference.md](reference.md) → "Initial setup" for the cookie extraction and MCP registration steps. After the first setup the cookie lasts ~1 year.

## Additional Resources

- Full MCP tool schemas, plan JSON schema, troubleshooting: [reference.md](reference.md)
- Worked example (Shizuoka rain_ver / sunny_ver scenarios): [examples.md](examples.md)
