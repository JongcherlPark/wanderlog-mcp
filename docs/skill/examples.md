# Wanderlog Skill — Worked Examples

Real-world walkthrough referenced from `SKILL.md`. Use as a pattern for similar requests.

---

## Example 1 — Pull a trip into local files

**User**: *"내 도쿄 여행을 텍스트 파일로 저장해줘."*

1. List trips first to find the key:
   - Call `wanderlog_list_trips` (MCP) → show the user the bulleted list with keys.
   - User identifies "도쿄여행 - 진형, 종철 · 2026-05-08 → 2026-05-11" with key `odusgglwkbjzlpvt`.
2. Export:
   ```powershell
   Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
   node export-trip.js odusgglwkbjzlpvt tokyo-2026-05-08
   ```
3. Read `C:\Users\User\wanderlog-trips\tokyo-2026-05-08.md` and present a preview.

Result: two files in `wanderlog-trips/` — `.md` (readable) and `.json` (with metadata + raw MCP wrapper).

---

## Example 2 — Build scenario variants (Shizuoka rain_ver / sunny_ver)

**User context**: 5-day trip to Shizuoka (5/21–5/25). 4 hotels already booked. Rental car, return flight from FSZ at 10:00 on 5/25. Weather forecast shows rain for 5/21–24.

**User**: *"날씨가 좋은 경우 vs. 비 오는 경우 두 버전 일정을 만들어줘. 비 오는 버전은 5/24 숙소도 후지산 뷰에서 1박 3만엔 미만의 다른 곳으로 추천해."*

### Step 1 — Re-read the original
Read both `shizuoka-2026-05-21.md` and `shizuoka-2026-05-21.json`. Identify:
- **Fixed**: 2 flights, 4 hotel bookings (with cancellation deadlines), 1 restaurant reservation (FUJI, ID 0D0ABGEX).
- **Modifiable**: per-day place lists, 5/24 hotel (rain_ver only — Green Lake's value is Mt. Fuji view).

### Step 2 — Research the new hotel for rain_ver
The replacement must be:
- ≤ ¥30,000 / night for 2 pax
- Reachable to FSZ (Mt. Fuji Shizuoka Airport) by 10:00 on 5/25
- Suited to a rainy-day finale (onsen, sea view, kaiseki)

Web search for *"Yaizu onsen ryokan under 30000 yen 2026"*. **Result**: Hotel Ambia Shofukaku (Yaizu, 26 min to FSZ, ¥22,000–28,000, 4.58★, ocean-view onsen).

### Step 3 — Decide what changes per scenario

**sunny_ver** (keep Mt. Fuji-dependent items):
- Day 4 Kawaguchiko viewpoints (Arakurayama → Mt. Fuji panoramic ropeway → Oishi Park) at golden hour
- Day 3 Hakone (Lake Ashi cruise + Owakudani — both require visibility)
- 5/24 hotel: Green Lake (unchanged)

**rain_ver** (replace Mt. Fuji-dependent items):
- Day 1: drop Mt. Fuji bridge, Sengen Taisha, Shiraito Falls → add Kunōzan Tōshōgū, Shizuoka Hobby Square, indoor shopping
- Day 2: add MOA Museum of Art (rainy-day winner)
- Day 3: drop all of Hakone → East Izu coast (Hokkawa Onsen, Jogasaki Coast, Kadowaki Bridge, Hien/Joren Falls)
- Day 4: drop all of Kawaguchiko → West Izu coast (Dogashima Tombolo, Ryugu Sea Cave, Kumomi Onsen) → Yaizu
- 5/24 hotel: Hotel Ambia Shofukaku (Yaizu)
- Bonus: 5/25 morning drive shortens from 2h30m (Kawaguchiko→FSZ) to 26 min (Yaizu→FSZ)

### Step 4 — Write the variant files

Create FOUR files in `wanderlog-trips/`:
- `shizuoka-2026-05-21.sunny_ver.md`
- `shizuoka-2026-05-21.sunny_ver.json`
- `shizuoka-2026-05-21.rain_ver.md`
- `shizuoka-2026-05-21.rain_ver.json`

Each `.md` follows this structure:
```markdown
# <Trip Title> — <Version Label>
**<Dates> · <Days> · <Concept tagline>**

> Concept paragraph

## ✈ Flights (fixed)
## 🏨 Hotels
## 🍽 Reservations (fixed)
## 📅 Day-by-day (each day with a 시간/일정/비고 table)
## 🌧/☀ Key points
## 💴 (if a new hotel is recommended) Hotel info table
```

Each `.json` has a top-level `version`, `concept`, `weather_assumption`, `flights`, `hotels` (with `status: "fixed" | "CHANGED"`), `reservations`, `itinerary` (date → places[]), and a `changes_from_original` block (`hotels_changed`, `places_added`, `places_removed`).

### Step 5 — Do NOT push yet

Variants are local-only planning artifacts. The user decides closer to departure which scenario to push.

---

## Example 3 — Push a variant as a new Wanderlog trip

**User**: *"rain_ver를 Wanderlog에 새 trip으로 추가해줘."*

### Step 1 — Convert the .md variant into a plan JSON
The variant `.md` is human-narrative. Convert it to the plan JSON schema (see `reference.md` → "Plan JSON Schema"). For the Shizuoka case the file would be:

```
C:\Users\User\wanderlog-trips\shizuoka-2026-05-21.rain_ver.plan.json
```

Critical details when converting:
- For Japanese landmarks/restaurants, prefer kanji search names (`MOA美術館`, `来宮神社`, `堂ヶ島 トンボロ`, `門脇つり橋`).
- Restaurants inside hotels → fold into the hotel place's `note`, NOT a separate place.
- Hard-to-search places (e.g. `Iso-no-yu`) → put into an `outro_notes` entry instead of `days`.
- Flight info, rental car, reservation IDs → consolidate into the **5/21 intro_note**.
- Each day's `days[date]` array sorted by start_time.

### Step 2 — Run the push
```powershell
Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
node push-trip.js "C:\Users\User\wanderlog-trips\shizuoka-2026-05-21.rain_ver.plan.json"
```

Expected runtime: ~3 minutes (rate-limited 2s × ~40 calls + actual API time). Final lines:
```
=== SUMMARY ===
trip_key: <16 hex chars>
url: https://wanderlog.com/plan/<key>
ok: 41  fail: 0
```

### Step 3 — Verify (after 10s ShareDB wait)
```powershell
Start-Sleep -Seconds 10
node export-trip.js <new_trip_key> shizuoka-2026-05-21.rain_ver-on-wanderlog
```

Read the resulting `.md` and check:
- Hotels section has all 4 hotels.
- Each day section has the expected number of places with `HH:MM–HH:MM` times.
- No "Submit op timeout" placeholders.

### Step 4 — Handle failures listed in the summary
For each `fail` entry, retry with alternate names (see [reference.md](reference.md) "Detailed troubleshooting" → "Missing items"). Sleep 2s between retry attempts.

### Step 5 — Tell the user what to clean up
There are usually 1–3 minor UI cleanups left to the user:
- A place added late may appear at the bottom of its day (Wanderlog does not auto-sort) — drag-reorder.
- A note targeted for day N may land on day N-1 if added near the day boundary — drag-move.

Provide the `https://wanderlog.com/plan/<key>` link so the user can verify.

---

## Example 4 — Quick edit to an existing trip

**User**: *"시즈오카 5/22에 미시마 스카이워크 추가해줘."*

1. Look up trip_key (from a known basename or `wanderlog_list_trips`). Say it's `kfzzyodvcbxfoonk`.
2. Call MCP directly (one call):
   - Tool: `wanderlog_add_place`
   - Args: `{ trip_key: "kfzzyodvcbxfoonk", place: "三島スカイウォーク", day: "2026-05-22", start_time: "10:00", end_time: "11:30", note: "후지산 뷰 (맑은 날만). Mishima Skywalk 일본 최장 보행자 현수교" }`
3. Wait 2 seconds.
4. Re-export to refresh local file:
   ```powershell
   Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
   node export-trip.js kfzzyodvcbxfoonk shizuoka-2026-05-21
   ```
5. Confirm the new place appears at the right time in 5/22.

---

## Example 5 — Scan Gmail and apply travel changes (Workflow E)

**User**: *"내 최근 메일 스캔해서 시즈오카 여행 관련 변경사항 있으면 반영해줘."*

### Step 1 — Confirm target trip
Ask if ambiguous; here it's clearly the Shizuoka 2026-05-21 trip. Resolve `trip_key` via `wanderlog_list_trips` (e.g. `kfzzyodvcbxfoonk`). Today is 2026-05-17, trip is 5/21–5/25, so search window: 2026-02-21 → 2026-05-28.

### Step 2 — Construct query
Look at the trip's known providers (from the `.md`/`.json`): Booking.com, Rakuten Travel, JAL, Toyota Rental Car, plus generic confirmation keywords. Compose:

```
(from:(*@booking.com OR *@rakuten*.co.jp OR *@jal.co.jp OR *@toyotarentacar.com OR *@wanderlog.com)
 OR subject:(reservation OR confirmation OR cancellation OR booking
             OR 予約 OR 確認 OR キャンセル OR 변경 OR 취소))
after:2026/02/21 before:2026/05/28
-label:Wanderlog-Processed
```

### Step 3 — Fetch and read
```
gmail_list_messages({ q: <query>, maxResults: 30 })
→ for each id: gmail_get_message({ id, format: "full" })
```

Decode `payload.parts[].body.data` (base64url). Prefer `text/plain` parts; fall back to stripped `text/html`.

### Step 4 — Classify (example results)
| # | Date | From | Subject | Class | Detail |
|---|------|------|---------|-------|--------|
| 1 | 5/10 | rakuten travel | 予約変更のお知らせ — Asebino | UPDATE | Check-in 16:00 → 14:00 |
| 2 | 5/12 | toyota rentacar | 予約確認 — Shin-Fuji ekimae | NEW | 5/22 09:00 pickup, conf# A12345 |
| 3 | 5/14 | booking.com | Cancellation — Green Lake | CANCEL | 5/24 booking cancelled |
| 4 | 4/02 | jal.co.jp | 予約確認 — JL089/JL094 | NEW (already in trip) | duplicate — skip |
| 5 | 5/15 | newsletter | 5월 봄 특가 | IRRELEVANT | promo — skip |

### Step 5 — Present summary, request confirmation

> *"5건의 메일을 분석했습니다. 다음 3건을 Wanderlog에 반영하려고 합니다:*
> *1) Asebino 체크인 시간 16:00 → 14:00 (annotate)*
> *2) 5/22 Shin-Fuji ekimae 토요타 렌터카 픽업 09:00 (add_place 또는 day intro note)*
> *3) 5/24 Green Lake 예약 취소 (remove + 노트로 사유 보존)*
> *4건은 무관/중복으로 스킵.*
>
> *진행할까요? 개별 항목 거부 가능합니다."*

Wait for user's explicit "go" / "반영해줘".

### Step 6 — Apply with 2s rate-limit
```
[1] wanderlog_annotate_place(trip_key, place_query="Asebino", note="check-in 14:00 (변경 5/10)")  ;; sleep 2s
[2] wanderlog_add_note(trip_key, day="2026-05-22", note="09:00 토요타 렌터카 픽업 (Shin-Fuji ekimae, conf# A12345)")  ;; sleep 2s
[3] wanderlog_remove_place(trip_key, place_query="Green Lake")  ;; sleep 2s
    wanderlog_add_note(trip_key, day="2026-05-24", note="❌ Green Lake 예약 취소됨 (5/14). 대체 숙소 미정.")
```

Label processed mails:
```
gmail_list_labels  → find or create "Wanderlog-Processed" (gmail_create_label)
for each handled id:
  gmail_modify_message({ id, addLabelIds: [<processed_label_id>] })
```

### Step 7 — Append changelog
Append to `C:\Users\User\wanderlog-trips\shizuoka-2026-05-21.changelog.md`:
```markdown
## 2026-05-17 (Gmail scan)
- UPDATE: Asebino check-in 16:00 → 14:00 — src: rakuten 2026-05-10 "予約変更のお知らせ" (msgId=18f3a2c...)
- NEW:    5/22 09:00 토요타 렌터카 픽업 Shin-Fuji ekimae conf#A12345 — src: toyota 2026-05-12 (msgId=...)
- CANCEL: 5/24 Green Lake — src: booking 2026-05-14 (msgId=...)
```

### Step 8 — Re-export
Wait 5s, then `node export-trip.js kfzzyodvcbxfoonk shizuoka-2026-05-21` to refresh the local `.md`/`.json`.

---

## Example 6 — Add Japan navigation MAPCODEs to every place (Workflow F)

**User**: 호텔 및 숙소 / Places to visit / 식당 / 쇼핑에 있는 장소들을 일본 내비게이션에서 입력할 수 있는 맵코드를 알아내어, wanderlog의 각 장소 메모에 추가할 수 있을까?

### Step 1 — Confirm the Denso numeric format is what's wanted
Quick check: Japan factory navi systems (Toyota / Nissan / Honda) accept `123 456 789*12` (Denso numeric), NOT `NN2.SK` (mapcode.com alphanumeric). Use `japanmapcode.com/mapcode` — the only currently working free JSON API for Denso numeric mapcodes.

### Step 2 — Fetch the raw tripPlan (coords are not in `wanderlog_get_trip`)
The MCP `get_trip` tool returns text only. Coordinates live in `tripPlan.itinerary.sections[i].blocks[j].place.geometry.location.{lat,lng}` of the raw REST response. Fetch it directly:

```powershell
node "$HOME\.cursor\wanderlog-setup\fetch-trip-geos.js" kfzzyodvcbxfoonk shizuoka-2026-05-21
```

Output: `shizuoka-2026-05-21.geos.json` (~850 KB) with `tripPlan` + `resources`. The `resources.placeMetadata` entries have `geo: null` for every place — that's normal; use the embedded `place.geometry.location` inside each itinerary `block.place` instead.

### Step 3 — Extract the 4 target sections + flatten existing notes
```powershell
node "$HOME\.cursor\wanderlog-setup\extract-places-with-coords.js"
```

For the Shizuoka trip this produced 40 places (호텔=4, Places to visit=22, 식당=13, 쇼핑=1). Only the 4 hotels had non-empty existing notes — important for the prepend-vs-replace decision in Step 5.

### Step 4 — Hit japanmapcode.com for each coord
```powershell
node "$HOME\.cursor\wanderlog-setup\fetch-mapcodes.js"
```

40 POST requests at 500ms apart ≈ 25 seconds. Result: every place gets a Denso numeric mapcode. Sample mapping:

| Place | Mapcode |
|---|---|
| Nippondaira Hotel | `25 536 186*25` |
| Mt. Fuji 인근 Road Station Asagiri Kogen | `312 296 220*06` |
| 城ヶ崎海岸 | `488 497 638*25` |
| Gotemba Premium Outlets | `50 806 427*15` |

### Step 5 — Annotate each place via wanderlog-mcp
```powershell
node "$HOME\.cursor\wanderlog-setup\apply-mapcodes.js"
```

The script sends `wanderlog_annotate_place(place="1st <name>", note="🚗 MAPCODE: <code>")` for each place, with 2 s sleep between calls (~80 s total).

**CRITICAL nuance** (Pitfall #15): `annotate_place` *prepends* the new note rather than replacing it. So `note` should contain ONLY the new mapcode line. For empty existing notes (places to visit / 식당 / 쇼핑 in this trip), the result is a single clean line. For non-empty notes (the 4 hotels), the result becomes `"🚗 MAPCODE: <code>\n<existing>"` — also clean.

**If you instead naively passed `note = "<existing>\n🚗 MAPCODE: <code>"` thinking it replaces**, the prepend produces `"<existing>\n🚗 MAPCODE: <code>\n<existing>"` — the original text appears twice. (This was the actual failure mode on the first attempt for the 4 hotels; corrected later by re-running with mapcode-only note.)

### Step 6 — Handle the unicode-quote edge case
One place name (`Public Spa on the beach "Iso-no-yu"`) contains U+201C/U+201D quotation marks; `wanderlog-mcp`'s name normalize doesn't strip them, so exact/substring matching with the full name fails. Retry with a substring of the ASCII portion:

```javascript
arguments: { trip_key, place: "1st Iso-no-yu", note: "🚗 MAPCODE: 488 309 437*72" }
// -> Updated Public Spa on the beach "Iso-no-yu" in "시즈오카 종철, 현성".
```

### Step 7 — Re-export and update changelog
```powershell
node "$HOME\.cursor\wanderlog-setup\re-export-trip.js"
```

Append to `shizuoka-2026-05-21.changelog.md` a dated entry summarising: total mapcodes applied (40/40), the section breakdown, and the few interesting mapcodes for quick reference.

---

## Example 7 — Add nearest parking info to every place (Workflow G)

**User**: 우리 호텔/관광지/식당/쇼핑에 있는 장소들 각각 주차 가능한지, 또는 근처 무료/유료 주차장을 찾아서 가장 효율적인 곳을 일정에 넣어줘.

### Step 1 — Probe data quality (one-time)
Before touching all 40 places, run `parking-probe.js` on 4 samples spanning hotel / famous attraction / rural attraction / city restaurant. Findings from the actual Shizuoka run:

| Place type | OSM Overpass | Wanderlog amenities | Google Places (wanderlog passthrough) |
|---|---|---|---|
| Hotel (Nippondaira) | 7 unnamed | ✅ `Free parking: true` | Same as amenities |
| Famous attraction (Kunōzan Tōshōgū) | 0 | empty | ✅ "Parking lot Kusanagi" 1.3 km |
| Rural waterfall (Hien) | 0 | empty | ✅ "Ichinoyu Parking lot" 423 m |
| City restaurant (Miyamoto) | 25 (Times24 etc.) | empty | ✅ |

Conclusion: **Google Places passthrough wins** for completeness; OSM only helps city centers. The pipeline uses Google as the primary source.

### Step 2 — Decide format with the user
Ask the scope (all 40 vs. tourist-only) and the note style (single best vs. top-3 compact vs. best+alt). The Shizuoka trip picked **all 40, top-3 compact**.

### Step 3 — Enrich
```powershell
node "$HOME\.cursor\wanderlog-setup\enrich-parking.js"
```

For each non-hotel place:
1. POST `/api/placesAPI/autocomplete/v2?request={input:"parking", location:{lat,lng}, radius:1500}`
2. Skip predictions with empty `structured_formatting.main_text` (vague placeholders)
3. For each of the first 8 usable, GET `/api/placesAPI/getPlaceDetails/v2?placeId=...`
4. Compute haversine distance from the place; keep top 3
5. POST each parking coord to `japanmapcode.com/mapcode`

For each hotel: read `block.place.amenities` keys matching `/park/i` for `Free parking`-style flags.

Output: `shizuoka-2026-05-21.parking.json`. Took ~110 s for 40 places.

### Step 4 — Apply
```powershell
node "$HOME\.cursor\wanderlog-setup\apply-parking.js"
```

Sends `wanderlog_annotate_place(place="1st <name>", note=<one parking line>)` with 2 s sleep. The line **prepends** above the mapcode line from Workflow F.

Sample resulting lines:
- `🅿 자체 주차장: Free parking` (Nippondaira Hotel)
- `🅿 주차 정보 불명 — 호텔에 직접 확인` (NIPPON RESORT 無為自然 — boutique hotel with no Google amenity tags)
- `🅿 인근: Joren Falls 3rd Parking Lot (151m, MC:248 741 186*13) / Parking (235m, MC:248 741 309*56)` (Jōren Falls — 2 candidates within 250 m)
- `🅿 인근 등록 주차장 없음 — 현장 안내 따르기` (Akazawa Onsen Day Spa — Google does not catalogue this specific lot)

### Step 5 — Same Iso-no-yu retry trick
Place names with U+201C/U+201D quotes (`Public Spa on the beach "Iso-no-yu"`) fail name-matching just like in Workflow F. Use `"1st Iso-no-yu"` substring fallback in `retry-isonoyu-parking.js`.

### Final result for Shizuoka 2026 trip
40/40 places now have a 🅿 line prepended above the 🚗 MAPCODE line, ready for the rental car's satnav. Hotel notes: `🅿 자체 주차장 / 🚗 MAPCODE / Park Jongcherl ... 예약# ...`. Attraction notes: `🅿 인근 / 🚗 MAPCODE`.

### Step 6 — v2 boost (when user asks for higher quality)
**User follow-up**: "PPPark!, Akippa 같은 일본 주차 전문 앱 기준으로 가져오는건 어때? 실시간 만공정보가 매우 중요해."

What actually happens after honest API research (~30 min):
- **None of the Japanese parking specialist apps offer a personal-friendly API**. PPPark! is ¥60K/month B2B, Akippa has no public API, Parkopedia is OEM-only, HERE/TomTom require sales contact.
- **Only NAVITIME 駐車場検索 API** offers real-time 満空 with a 90-day free trial (form is marked "法人企業様向け" but doesn't technically reject individuals). Direct user there if they want real-time.
- **As a fallback**, run v2 with diversified queries to find closer-in static parking that v1 missed:

```powershell
# 1. Identify weak cases from v1 output
node -e "..."  # 21 cases for Shizuoka

# 2. Re-query with 5 variants + OSM
node "$HOME\.cursor\wanderlog-setup\enrich-parking-v2.js"
# ~14 min for 21 places × (5 queries + OSM + 5 mapcodes)

# 3. Classify impact
node "$HOME\.cursor\wanderlog-setup\analyze-v2.js"
# HUGE / BIG / SMALL / NONE buckets

# 4. Apply only HUGE-tier (avoids note noise)
node "$HOME\.cursor\wanderlog-setup\apply-parking-v2.js"
# Prepends "🅿+ 더 가까운 주차장: ..." for each HUGE case
```

Shizuoka concrete outcomes for the 21 weak cases:
- **12 HUGE improvements** — most dramatic: Haikara Chinese Nisshintei v1=671m → v2=18m (one block away!); Dogashima Shokudo v1=3099m → v2=117m; Shuzenji Temple v1=3252m → v2=130m.
- **9 unchanged** — places where the closest registered parking really is 700-2000m away (rural onsen, isolated coastal restaurants). These need NAVITIME real-time or on-site signage to do better.

The v2 line prepends *above* the v1 line, so the note ends up like:
```
🅿+ 더 가까운 주차장: 湯本観光駐車場（西） (18m, MC:57 222 407*87) / 箱根観光駐車場（東） (54m, MC:57 222 378*62) / パラカ 箱根湯本駅前第1 (86m, MC:57 222 376*25)
🅿 인근: 湯本観光駐車場（東） (671m, MC:57 222 378*62) / Hakone Yumoto Parking (1.2km, MC:57 222 195*04)
🚗 MAPCODE: 57 192 873*88
```

User can see both v1 and v2 candidates side by side and pick by preference (well-known landmark vs. closest).

---

## Example 8 — Cookie expired

**Symptom**: MCP tool calls start returning *"Wanderlog session invalid or expired"*.

1. Re-extract the cookie:
   ```powershell
   Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
   node get-cookie-via-cdp.js 1> cookie.txt 2> cdp.log
   ```
2. User logs in to wanderlog.com in the popup Chrome window (might be auto-login via Google).
3. Fix encoding if needed (see `reference.md` → "Initial setup" → Step 3 fix).
4. Update `~/.cursor/mcp.json` (replace the `WANDERLOG_COOKIE` value).
5. Delete `cookie.txt`.
6. Restart Cursor.
