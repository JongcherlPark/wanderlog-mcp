# Wanderlog Skill — Reference

Detailed material referenced from `SKILL.md`. Read only when needed.

## Table of Contents
- [Plan JSON schema (for push-trip.js)](#plan-json-schema)
- [MCP tool schemas](#mcp-tool-schemas)
- [Initial setup](#initial-setup)
- [Gmail MCP setup (optional, for Workflow E)](#gmail-mcp-setup)
- [Gmail MCP tool reference](#gmail-mcp-tool-reference)
- [Japan MAPCODE pipeline (Workflow F)](#japan-mapcode-pipeline-workflow-f)
- [Parking pipeline (Workflow G)](#parking-pipeline-workflow-g)
- [Detailed troubleshooting](#detailed-troubleshooting)

---

## Plan JSON Schema

Consumed by `~/.cursor/wanderlog-setup/push-trip.js`. All sections optional except `trip`.

```json
{
  "trip": {
    "title": "시즈오카 종철, 현성 (rain_ver) v2",
    "destination": "Shizuoka",
    "start_date": "2026-05-21",
    "end_date":   "2026-05-25",
    "privacy": "private"
  },

  "day_headings": [
    { "day": "2026-05-21", "heading": "Day 1 — Arrival" },
    { "day": "2026-05-22", "heading": "Day 2 — Coastal drive" }
  ],

  "hotels": [
    { "hotel": "Nippondaira Hotel Shizuoka",
      "check_in": "2026-05-21", "check_out": "2026-05-22" }
  ],

  "intro_notes": {
    "2026-05-21": "✈ Flight 7C 1601 ICN→FSZ 07:05 arrival\n🚗 Rental car: FSZ pickup\n🍽 19:00 dinner reservation ID 0D0ABGEX"
  },

  "outro_notes": {
    "2026-05-21": "❌ Excluded (rain-dependent): Mt. Fuji viewpoints, ..."
  },

  "days": {
    "2026-05-21": [
      { "place": "Kunōzan Tōshōgū",
        "start_time": "12:30", "end_time": "14:00",
        "note": "1159 stairs, indoor-friendly even in rain" }
    ]
  },

  "checklists": [
    { "title": "Rain Version 사전 준비",
      "items": ["Book Hotel Ambia", "Cancel Green Lake by 5/19"],
      "day": null }
  ]
}
```

### Schema rules
- All dates `YYYY-MM-DD` (ISO).
- All times `HH:MM` (24-hour). `end_time` requires `start_time`.
- `day_headings[].heading` may be `""` to reset Wanderlog's auto-heading.
- `checklists[].day` is `null` (trip-level packing list) or a date string (day-specific tasks).
- Per-day `places` arrays should be ordered chronologically — Wanderlog does not auto-sort.

### Place name selection guide

For each place, choose the search term in this priority order:

1. **English standard name** if internationally recognized (`Hakone Shrine`, `Asebino`, `Hotel Ambia Shofukaku`).
2. **Japanese kanji** for Japanese landmarks/restaurants when English fails (`MOA美術館`, `来宮神社`, `堂ヶ島 トンボロ`, `門脇つり橋`).
3. **English + city disambiguator** if a name is generic (`Kakita-gawa Springs` alone, but `Kinomiya Shrine Atami` to disambiguate from other Kinomiya shrines).
4. **Avoid Korean transliterations** — wanderlog's Google Places matcher rarely finds them.

If a place returns "Place not found", retry with the next variant. `push-trip.js` reports failures with names; you can re-run a tiny patch script with alternates.

---

## MCP Tool Schemas

Full schemas for each tool exposed by `wanderlog-mcp`. Use `CallMcpTool` with `server: "wanderlog"` and the relevant `toolName` if available, otherwise spawn `npx -y wanderlog-mcp` via stdio (see existing scripts for the pattern).

### Reading

**`wanderlog_list_trips`** — no arguments. Returns bulleted list of trips with titles, dates, place counts, and 16-char keys.

**`wanderlog_get_trip`** — `{ trip_key, day? }`. Returns full itinerary text (or just one day if `day` filter given).

**`wanderlog_get_trip_url`** — `{ trip_key }`. Returns shareable `https://wanderlog.com/plan/<key>` link.

**`wanderlog_search_places`** — `{ trip_key, query }`. Useful when an `add_place` keeps returning "Place not found" — first search to find the canonical name.

### Trip lifecycle

**`wanderlog_create_trip`** — `{ destination, start_date, end_date, title?, privacy? }`. Creates empty trip with one day section per date. Returns the new 16-char key in the response text. Privacy default `private`.

**`wanderlog_update_trip_dates`** — `{ trip_key, start_date, end_date, force? }`. Safety-default refuses if shrinking would delete days that contain content. Pass `force: true` only after warning the user.

**`wanderlog_rename_day`** — `{ trip_key, day, heading }`. `day` accepts `"day 3"`, `"May 4"`, or `"2026-05-04"`. Pass `heading: ""` to reset.

### Content management

**`wanderlog_add_place`** — `{ trip_key, place, day?, note?, start_time?, end_time? }`. **Prefer** passing `note` and times here instead of separate `add_note` calls — keeps them on the place. Omit `day` to add to the trip's "Places to visit" list.

**`wanderlog_annotate_place`** — `{ trip_key, place, note?, start_time?, end_time? }`. Updates an existing place. Place is resolved by natural-language reference; if ambiguous, returns a disambiguation list.

**`wanderlog_remove_place`** — `{ trip_key, place }`. Natural-language reference; supports ordinals (`"2nd Starbucks"`).

**`wanderlog_add_hotel`** — `{ trip_key, hotel, check_in, check_out }`. Auto-creates the Hotels section if absent.

**`wanderlog_add_note`** — `{ trip_key, text, day? }`. Use for freestanding day intro/outro notes. For per-place notes, use the `note` argument on `add_place` instead.

**`wanderlog_add_checklist`** — `{ trip_key, items, title?, day? }`. Trip-level (omit `day`) for packing lists, day-level for day-specific tasks.

**`wanderlog_add_expense`** — `{ trip_key, place, amount, currency, category? }`. Links to an existing place; useful for tracking budget.

### Unsupported by wanderlog-mcp
- Flights as structured entries (use a day note)
- Rental car blocks (use a day note)
- Reservation entries with structured fields (use notes; preserve reservation IDs verbatim)
- Trip deletion (Wanderlog UI only)
- Place reordering within a day (Wanderlog UI drag-drop)

---

## Initial Setup

Only required if `~/.cursor/mcp.json` is missing a working `wanderlog` server entry. Otherwise skip.

### Prerequisites
- **Node.js ≥ 22** on system PATH (Cursor's bundled `node.exe` does NOT include npm/npx). Install via `winget install OpenJS.NodeJS.LTS`.
- Chrome installed (used for the cookie extraction step).
- A Wanderlog account.

### Step 1 — Create the helper directory
```powershell
$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.cursor\wanderlog-setup" | Out-Null
Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
npm init -y | Out-Null
npm install better-sqlite3 chrome-remote-interface --no-audit --no-fund
```

### Step 2 — Place the three helper scripts
If `get-cookie-via-cdp.js`, `export-trip.js`, `push-trip.js` are missing, re-create them from a previous skill copy or this skill's git history. They are part of the user's existing setup; do not regenerate from scratch unless necessary.

### Step 3 — Extract the `connect.sid` cookie
Chrome 127+ uses App-Bound Encryption (v20), so direct SQLite decryption no longer works. Use the CDP method:

```powershell
Set-Location "$env:USERPROFILE\.cursor\wanderlog-setup"
node get-cookie-via-cdp.js 1> cookie.txt 2> cdp.log
```

A fresh Chrome window opens. The user logs in to wanderlog.com in that window. The script prints the cookie to `cookie.txt` and exits. **Treat cookie.txt as a password** — delete after registering.

If PowerShell wrote `cookie.txt` as UTF-16, fix the encoding:
```powershell
$c = [IO.File]::ReadAllText("cookie.txt").Trim()
[IO.File]::WriteAllText("cookie.txt", $c, [Text.UTF8Encoding]::new($false))
```

### Step 4 — Register in `~/.cursor/mcp.json`
```powershell
$cookie = [IO.File]::ReadAllText("$env:USERPROFILE\.cursor\wanderlog-setup\cookie.txt").Trim()
$mcpPath = "$env:USERPROFILE\.cursor\mcp.json"
$obj = @{ mcpServers = @{ wanderlog = @{
  command = "npx"; args = @("-y", "wanderlog-mcp")
  env = @{ WANDERLOG_COOKIE = $cookie }
}}}
$json = $obj | ConvertTo-Json -Depth 10
[IO.File]::WriteAllText($mcpPath, $json, [Text.UTF8Encoding]::new($false))
Remove-Item "$env:USERPROFILE\.cursor\wanderlog-setup\cookie.txt" -Force
```

### Step 5 — Restart Cursor
Required for the new MCP server to be picked up by the current chat. After restart, ask the user to test with *"list my Wanderlog trips"*.

### Cookie refresh (~once a year)
Re-run Steps 3 and 4 when MCP tools start returning `Wanderlog session invalid or expired`.

---

## Gmail MCP Setup

Optional. Required only for Workflow E (scan Gmail → reflect changes into Wanderlog). Uses [`@shinzolabs/gmail-mcp`](https://github.com/shinzo-labs/gmail-mcp).

### Files this creates
- `~/.gmail-mcp/gcp-oauth.keys.json` — Google Cloud Desktop OAuth client (you create in Cloud Console).
- `~/.gmail-mcp/credentials.json` — refresh token (created by the auth flow).
- Entry `mcpServers.gmail` in `~/.cursor/mcp.json`.

### Step 1 — Google Cloud Console (once per organization)
1. https://console.cloud.google.com → create a new project (e.g. `wanderlog-gmail-mcp`).
2. **APIs & Services → Library** → enable **Gmail API**.
3. **APIs & Services → OAuth consent screen**:
   - User Type: **External**
   - App name, support email, dev contact → fill in
   - Add the user's own Gmail as a **Test user** (Publishing status: Testing is fine — no Production verification needed for personal use)
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Desktop app** (required — Web app type will fail)
   - Download JSON → save as `~/.gmail-mcp/gcp-oauth.keys.json`

The downloaded JSON has shape `{ "installed": { "client_id": ..., "client_secret": ... } }`. If it has `"web"` at the top level instead, you picked the wrong application type — delete and recreate as Desktop app.

### Step 2 — Run the auth flow (once per user)
```powershell
npx -y @shinzolabs/gmail-mcp auth
```
Prints `Please visit this URL to authenticate: https://accounts.google.com/o/oauth2/v2/auth?...` and listens on `http://localhost:3000/oauth2callback`.

- Open the URL in the user's default browser (the helper script in PowerShell: `Start-Process <URL>`).
- The user picks their Google account → sees "Google hasn't verified this app" → **Advanced → Go to <app name> (unsafe)** (normal for Testing mode).
- Approves the requested Gmail scopes (`gmail.modify`, `gmail.compose`, `gmail.send`, `gmail.settings.basic`, `gmail.settings.sharing`).
- The script exits cleanly when the localhost callback fires; `~/.gmail-mcp/credentials.json` now contains `access_token` + `refresh_token` + `expiry_date`.

### Step 3 — Register in `~/.cursor/mcp.json`
Add a second entry beside `wanderlog`:
```json
{
  "mcpServers": {
    "wanderlog": { "command": "npx", "args": ["-y", "wanderlog-mcp"],
                   "env": { "WANDERLOG_COOKIE": "s%3A..." } },
    "gmail":     { "command": "npx", "args": ["-y", "@shinzolabs/gmail-mcp"] }
  }
}
```
No `env` block is needed for the local install — the MCP server reads credentials from `~/.gmail-mcp/` by default.

### Step 4 — Restart Cursor
Required for the new MCP server to be picked up. After restart, test with *"list my Gmail labels"* → should return the user's label list (Inbox, Sent, plus user labels).

### Refreshing
- The refresh_token typically lasts indefinitely while the OAuth client and Testing status are unchanged.
- If revoked (user clicked "Remove access" at https://myaccount.google.com/permissions, or the OAuth client was rotated), re-run `npx -y @shinzolabs/gmail-mcp auth`.

---

## Gmail MCP Tool Reference

Selected tools relevant to Workflow E. Full list at https://github.com/shinzo-labs/gmail-mcp.

### Reading
- **`gmail_get_profile`** — `{}` — returns `emailAddress`, message/thread counts. Useful as auth sanity check.
- **`gmail_list_messages`** — `{ q?, maxResults?, labelIds?, pageToken? }` — `q` accepts Gmail's full search syntax (`from:`, `subject:`, `after:`/`before:` in `YYYY/MM/DD`, `has:attachment`, `label:foo`, `-label:bar`, etc.). Returns metadata only — no body.
- **`gmail_get_message`** — `{ id, format? }` — `format` ∈ `"minimal" | "full" | "raw" | "metadata"`. Use `"full"` to get `payload.parts[].body.data` (base64url).
- **`gmail_list_threads`** / **`gmail_get_thread`** — for conversation-grouped views.

### Body decoding pattern (shinzolabs/gmail-mcp specific)
**Important**: Unlike the raw Gmail API, `@shinzolabs/gmail-mcp` returns `payload.body.data` **already decoded** as plain UTF-8 text (no base64url decoding needed). The MCP response is JSON-stringified inside `content[0].text`; parse it first, then walk the payload tree.

```javascript
function extractText(payload) {
  if (!payload) return "";
  if (payload.body && payload.body.data) {
    const txt = payload.body.data;  // already decoded plain text
    return payload.mimeType === "text/html"
      ? txt.replace(/<style[\s\S]*?<\/style>/gi, "")
           .replace(/<script[\s\S]*?<\/script>/gi, "")
           .replace(/<[^>]+>/g, " ")
           .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
           .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
           .replace(/\s+/g, " ").trim()
      : txt;
  }
  if (payload.parts) {
    const plain = payload.parts.find(p => p.mimeType === "text/plain");
    if (plain) return extractText(plain);
    const html = payload.parts.find(p => p.mimeType === "text/html");
    if (html) return extractText(html);
    return payload.parts.map(extractText).filter(Boolean).join("\n---\n");
  }
  return "";
}
```

### Actual tool names (verified via tools/list on shinzolabs/gmail-mcp v1.7.4)
The tool names do **NOT** have a `gmail_` prefix (unlike `wanderlog_*`). Use these exact names:

```
list_messages, get_message, modify_message, delete_message,
trash_message, untrash_message, batch_modify_messages, batch_delete_messages,
list_threads, get_thread, modify_thread, trash_thread, untrash_thread, delete_thread,
list_labels, get_label, create_label, update_label, patch_label, delete_label,
get_profile, list_drafts, get_draft, create_draft, update_draft, send_draft,
delete_draft, watch_mailbox, stop_mail_watch,
list_filters, get_filter, create_filter, delete_filter,
get_auto_forwarding, update_auto_forwarding, get_imap, update_imap,
get_pop, update_pop, get_vacation, update_vacation, get_language, update_language,
list_send_as, get_send_as, create_send_as, update_send_as, patch_send_as, verify_send_as, delete_send_as,
list_delegates, get_delegate, add_delegate, remove_delegate,
list_forwarding_addresses, get_forwarding_address, create_forwarding_address, delete_forwarding_address,
list_smime_info, get_smime_info, insert_smime_info, set_default_smime_info, delete_smime_info
```

### `get_message` argument schema
- `id` (required) — Gmail message ID
- `includeBodyHtml` (optional, default `false`) — **Must set to `true` when you want HTML-only emails to include body content**. Many Korean/Japanese hotel confirmations are HTML-only; with default `false` the body is empty.

There is NO `format` or `userId` parameter (different from the raw Gmail API).

### Labels
- **`gmail_list_labels`** — `{}` — returns all labels (system + user). Find or create the `Wanderlog-Processed` label here.
- **`gmail_create_label`** — `{ name, labelListVisibility?, messageListVisibility? }` — returns the new label including its `id`.
- **`gmail_modify_message`** — `{ id, addLabelIds?, removeLabelIds? }` — apply the processed label after a successful Wanderlog write.

### Safety
- **Do NOT use `gmail_send_message` / `gmail_delete_message` / `gmail_trash_message` in Workflow E.** Workflow E is strictly read + label.
- The skill should refuse to use these tools unless the user explicitly asks ("draft a reply to ...", "delete the email about ...").

---

## Japan MAPCODE Pipeline (Workflow F)

For Japanese rental-car trips, you can enrich every place note with the Denso **numeric** mapcode that car satnav systems accept. Pipeline (4 helper scripts in `~/.cursor/wanderlog-setup/`):

### Step 1 — Fetch full tripPlan with embedded coords
`fetch-trip-geos.js <trip_key> <basename>` hits `GET /api/tripPlans/{tripKey}?clientSchemaVersion=2&registerView=true` directly (same endpoint wanderlog-mcp uses) and writes the raw response. Coords live at:
```
tripPlan.itinerary.sections[i].blocks[j].place.geometry.location.{lat,lng}
```
(Standard Google Places API field.)

> Note: the MCP `wanderlog_get_trip` tool does NOT expose coords — it returns a text-only summary. Use the REST endpoint directly when you need coordinates.

### Step 2 — Extract target places from 4 user-facing sections
`extract-places-with-coords.js` reads the JSON dump and pulls every `place` block from these section headings (configurable):
- `호텔 및 숙소`
- `Places to visit`
- `식당`
- `쇼핑`

For each block it captures `(section, name, lat, lng, address, existing_note)` where `existing_note` is the Quill Delta text op flattened to plain text. Output: `<basename>.places-for-mapcode.json`.

### Step 3 — Resolve mapcodes via japanmapcode.com
`fetch-mapcodes.js` POSTs each coord to:
```
POST https://japanmapcode.com/mapcode
Content-Type: application/x-www-form-urlencoded; charset=UTF-8
Body: lat=<float>&lng=<float>
Response: {"success": true, "mapcode": "25 536 186*25"}
```
The mapcode is the **Denso numeric format** that Toyota/Nissan/Honda factory navis accept. Rate-limit 500ms between calls. Output: `<basename>.with-mapcodes.json`.

> Why NOT `api.mapcode.com`? It returns `NN2.SK`-style alphanumeric mapcodes (Mapcode Foundation format), which most Japanese factory navis reject. Denso's own server `post.denso-communications.jp` is dead (DNS removed).

### Step 4 — Annotate each place
`apply-mapcodes.js` calls `wanderlog_annotate_place(place="1st <name>", note=<mapcode-only line>)` for each place, with 2s sleep. Two crucial details:

1. **`"1st <name>"` ordinal prefix**: places appear both in the category section AND in day sections; the category section sorts first in wanderlog's `sections` array, so ordinal `1st` reliably targets the category entry.
2. **Note arg should contain ONLY the new mapcode fragment**, not the existing note (see Pitfall #15 — `annotate_place` prepends, doesn't replace). With `note = "🚗 MAPCODE: <code>"` the result becomes `"🚗 MAPCODE: <code>\n<existing>"` cleanly.

### Failure modes
- **unicode quotation marks** in the place name (e.g. `"Iso-no-yu"` containing U+201C/U+201D) defeat exact-match. Retry with a substring of the ASCII portion: `"1st Iso-no-yu"`.
- **HTTP 5xx from japanmapcode.com**: occasional. Re-run `fetch-mapcodes.js` for the failed coord (results JSON has `mapcode_error` field).

---

## Parking Pipeline (Workflow G)

For Japanese rental-car trips, you can prepend a parking-lot recommendation to every place's note. Run **after** the mapcode workflow (Workflow F) so the layout is:

```
🅿 <parking info>            <- Workflow G adds this
🚗 MAPCODE: <code>           <- Workflow F added this
<everything else (existing)>
```

### Step 1 — Probe data sources (optional, one-time validation)
`parking-probe.js` runs 4 sample places against three data sources:
1. **Wanderlog `block.place.amenities`** — already in the trip dump. Only useful for hotels (`Free parking`).
2. **OSM Overpass** (`https://overpass.kumi.systems/api/interpreter` — the kumi mirror; the main `overpass-api.de` rejects most user agents with HTTP 406).
3. **Wanderlog `/api/placesAPI/autocomplete/v2` + `/getPlaceDetails/v2`** (Google Places passthrough — uses your cookie, no API key needed).

Skim the output to verify expectations match reality before running the full pipeline.

### Step 2 — Enrich (`enrich-parking.js`)
For every place in the 4 user-facing sections:
- **Hotels** (`section === "호텔 및 숙소"`): scan `block.place.amenities` keys for `/park/i` matches → list. If empty, mark "주차 정보 불명".
- **Other places**: POST `/api/placesAPI/autocomplete/v2?request={input:"parking", location:{lat,lng}, radius:1500, language:"en"}` → first 8 usable predictions (skip ones with empty `structured_formatting.main_text`) → for each, GET `/api/placesAPI/getPlaceDetails/v2?placeId=...` → keep `(name, address, lat, lng, types, amenities)` → compute haversine distance → sort by distance → keep top 3 → fetch `japanmapcode.com/mapcode` for each.

Output: `<basename>.parking.json`. Rate-limit `getPlaceDetails` at 300 ms and `japanmapcode.com` at 400 ms (polite to both free APIs).

### Step 3 — Apply (`apply-parking.js`)
`wanderlog_annotate_place(place="1st <name>", note=<one parking line>)` for each. Sleep 2 s between calls. The line is prepended (per Pitfall #15) so the existing note + the mapcode line from Workflow F stay intact.

### Honest output characteristics from the Shizuoka 2026 run
| Outcome | Count (out of 40) | Examples |
|---|---|---|
| Hotel with explicit `Free parking` amenity | 2 | Nippondaira, Asebino |
| Hotel with no amenity data → fallback warning | 2 | NIPPON RESORT 無為自然 (boutique), Green Lake (small inn) |
| 2-3 nearby parkings found within 1500 m | 19 | Most attractions and city restaurants |
| Only 1 nearby parking | 14 | Mostly rural / coastal spots |
| Zero nearby parking — Google does not know | 3 | Akazawa Onsen Day Spa, Aji Aji, 大次郎丸 (anomalous: large attractions whose own parking lots are not separately catalogued in Google Places) |

### Failure modes
- **Place name with U+201C/U+201D quotes** (e.g. `Public Spa on the beach "Iso-no-yu"`): same fallback as Workflow F — call `apply-parking.js` first; retry the single failure manually with a quote-free substring like `"1st Iso-no-yu"`.
- **`undefined` predictions** in autocomplete: skip with the `isUsableCandidate` filter. They're low-confidence/structural placeholders the prediction service returns for vague spatial bias.
- **getPlaceDetails returning very far-away result as the "closest"**: happens when nothing relevant exists within 1500 m. The line still says `(<3000>m)` honestly; the user reads it and decides.

### When to expand the workflow
- **Need fee/hours info**: switch to OSM Overpass for matches that have `parking:fee` / `opening_hours` tags. Coverage is good only in city centers.
- **Need walking-distance instead of straight-line**: switch to Google Directions API (requires paid API key).
- **Want to insert the parking as a separate calendar block on the day**: `wanderlog_add_place` with `day=<date>`, `place=<parking place_id>`, `start_time=<arrival_time - 10min>`. Skipped here because it clutters the itinerary; one-line prepend is the default.

### Step 4 — v2 boost (query diversification, optional)
After v1 finishes, audit `<basename>.parking.json` for WEAK records (`nearby` empty / closest >800m / ≤2 candidates with closest >500m). For these, run `enrich-parking-v2.js`:

- **5 query variants** per place: `parking` (en), `駐車場` `コインパーキング` `観光駐車場` `道の駅` (ja). Each fans out to 5 autocomplete predictions, each detailed via `getPlaceDetails`. Filter to entries whose name/type/secondary-text contains parking-related keywords (`parking|駐車|パーキング|park|道の駅|michi`) — drops false-positive nearby POIs like 公園/spas.
- **OSM Overpass** (broad): `amenity=parking` node+way+relation within 1500m via `overpass.kumi.systems`. De-dup against Google by 50m proximity (Google passthrough sometimes returns the same lot Google indexed from OSM).
- **Merge → sort by distance → top-5 → fetch mapcode** for each.

Then `analyze-v2.js` classifies the impact and `apply-parking-v2.js` writes only HUGE-tier results (new candidate `<200m` OR `≥50%` closer than v1's best) with prefix `🅿+ 더 가까운 주차장: ...` so the v1 line stays for context.

**Empirical Shizuoka 2026 results** (21 weak cases):
- 12 HUGE improvements (Shuzenji 96%↓, Dogashima 96%↓, Haikara 97%↓, Kinosuke 93%↓, Iso-no-yu 87%↓, NEKO 87%↓, Kadowaki 84%↓, Hokkawa 81%↓, Kunōzan 69%↓, Tombolo 56%↓, plus Aji Aji/大次郎丸 found from 0)
- 9 unchanged (truly no closer registered parking)

This is the practical ceiling for static data without paying for NAVITIME. See "Real-time availability" note for why higher-quality real-time options aren't feasible for personal use.

### Real-time availability data sources (out of scope; for reference)
| Source | Real-time | Personal access | Comment |
|---|---|---|---|
| **NAVITIME 駐車場検索 API** | ✅ 5-min updates, 99K lots, car-size filter, opening hours, payment | 90-day free trial via form; "法人企業様向け" but not technically blocking | Only realistic option for personal/short-term use. https://api-sdk.navitime.co.jp/api/specs/contact_trial.html |
| HERE Parking API | ✅ | OEM-only ("for in-vehicle applications") | Not for app developers |
| TomTom Parking Availability | ✅ 10-min | not in freemium; sales contact required | Korea added 2026, Japan unconfirmed |
| Parkopedia | ✅ partial | OEM B2B (Tesla/BMW/Audi/Mercedes) | Enterprise pricing |
| PPPark! 駐車場検索 API | search/pricing only (no real-time 満空) | ¥60K/month + usage; B2B | Free option is HTML-embed widget only |
| Akippa | reservation slots only | no public API | Reservation-based service |
| Times24/三井リパーク | ✅ own apps | no API | Reverse-engineering violates ToS |
| JARTIC VICS past data | ❌ past only | ¥100K/year via DVD-R/BD-R | Annual archive only |
| 国土交通省 JARTIC traffic API | ❌ traffic only | free (WFS) | No parking data |
| Government open data (国土数値情報, 京都/大阪/静岡 portals) | ❌ static | free CSV/Shapefile | Inventory only, no occupancy |
| Wanderlog cookie passthrough → Google Places | ❌ (some `Free parking` flags) | free with cookie | Currently used in Workflow G v1+v2 |

---

## Detailed Troubleshooting

### `EBUSY` when reading Chrome cookie database
Chrome is running and holding the file. Either close Chrome (annoying — many tabs) or use the CDP method (preferred — does not touch the user's main profile).

### `EINVAL` on `spawn npx`
On Windows + Node 24, `npx.cmd` needs `shell: true`. Existing scripts already do this. Custom scripts: `spawn("npx", args, { shell: true })`.

### `ERR_INVALID_ARG_VALUE ... must be a string without null bytes`
The cookie file is UTF-16. Re-encode as UTF-8 without BOM (see Step 3 fix).

### "ShareDB handshake timeout" on first export after create
Wait 10–15 seconds and retry. Wanderlog's real-time sync layer needs a moment to publish the new trip.

### "Place not found" with everything reasonable tried
Use `wanderlog_search_places` to discover the canonical name. If even that fails, the place might not be in Google Places — fold it into a freestanding day note ("📍 Kumomi 해변 무료 노천 'Iso-no-yu' — search 어려움, UI에서 추가").

### Same place added twice
`wanderlog_add_place` does not deduplicate. The user can drag-delete duplicates in the Wanderlog UI; or call `wanderlog_remove_place` with an ordinal (`"2nd Nippondaira Hotel"`).

### Day mapping off by one (places land on previous day)
Confirmed cause: ShareDB race condition with fast bursts. Solutions, in order:
1. Re-run with 2-second sleeps (default in `push-trip.js`).
2. If trip is already messy, ask user to delete in UI and re-push fresh.
3. As a last resort, manually remove + re-add each shifted place via `wanderlog_remove_place` + `wanderlog_add_place` with 2s sleeps.

### Missing items reported by `push-trip.js`
The summary at the end of `push-trip.js` lists failures with the `Place not found :: ...` text. For each:
1. Try the Japanese kanji name.
2. Try with a city suffix (`Kinomiya Shrine Atami`).
3. Try removing chain/descriptor words (`Hotel Ambia` instead of `Hotel Ambia Shofukaku Yaizu`).
4. If 3 variants fail, add as a freestanding note describing what should be added manually.

### Gmail MCP — `invalid_grant` / 401 on any tool call
The refresh token is no longer accepted. Causes: user revoked the OAuth app at https://myaccount.google.com/permissions; OAuth client deleted/rotated in Cloud Console; refresh_token reached its absolute expiry (rare).
1. Delete `~/.gmail-mcp/credentials.json`.
2. Run `npx -y @shinzolabs/gmail-mcp auth` again.
3. Restart Cursor.

### Gmail MCP — `Insufficient Permission` (403)
The granted scopes don't cover the tool you called. Either:
- Re-run the auth flow (newer package versions request additional scopes), or
- If labeling fails specifically: confirm the scopes include `gmail.modify` — `gmail.readonly` alone is not enough.

### Gmail MCP — body is empty
`format="full"` was called, but the message is in MIME structure where `body.data` is nested in `parts[].parts[]` (multipart/related). Recursively walk parts; treat `multipart/alternative` by preferring `text/plain` then falling back to stripped `text/html`. See the `extractText` snippet in [Gmail MCP Tool Reference](#gmail-mcp-tool-reference).

### Gmail MCP — search returns too few or too many
- Too few: `q` is over-narrow. Drop `subject:` constraints and rely only on `from:`.
- Too many: add `-label:Wanderlog-Processed` and tighten the date window. For non-English confirmations, the trip's hotel name may not appear literally — search by the booking site domain instead of by hotel name.

### Wanderlog has its own Gmail scanner enabled — duplicates appear
This skill's Workflow E and Wanderlog's built-in scanner can both add the same confirmation. To avoid:
- Recommend the user disable Wanderlog's built-in: Wanderlog → Settings → Linked mailboxes → Disconnect.
- Or before any `wanderlog_add_*` in Workflow E, scan the existing trip for an item already matching the confirmation; skip with `IRRELEVANT (duplicate)`.

### shinzolabs/gmail-mcp port conflict (EADDRINUSE)
The MCP server also opens an HTTP listener on `PORT` (default 3000), even when used over stdio. Two failure modes:
1. **Conflict with other process** (e.g. previous OAuth auth flow's leftover server): override with `PORT=<free port>` in env.
2. **Concurrent stdio calls** from helper scripts collide on the same port. Solution: each helper script picks a unique port (we use 3047/3048/3049 in the workspace).

In `~/.cursor/mcp.json` the default works because Cursor only spawns one instance. But ad-hoc helper scripts under `~/.cursor/gmail-setup/` must set `PORT`:
```javascript
const env = { ...process.env, PORT: "3047" };
```

### Windows: process tree zombies after killing shell-spawned MCP servers
When `spawn("npx", [...], { shell: true })` is used on Windows, `child.kill()` terminates only the cmd shell. The grandchild (the actual node process holding the HTTP port) survives and keeps `PORT` busy. This is why running a helper script twice in a row can fail with `EADDRINUSE`.

Always use `taskkill /F /T /PID <ppid>` (the `/T` flag terminates the entire tree):
```javascript
function killTree(pid) {
  if (process.platform !== "win32" || !pid) return;
  try {
    require("child_process").execSync(`taskkill /F /T /PID ${pid}`, { stdio: "ignore", windowsHide: true });
  } catch {}
}
// at cleanup: killTree(child.pid); child.kill();
```

This applies to both `wanderlog-mcp` and `@shinzolabs/gmail-mcp` helper scripts.

### shinzolabs/gmail-mcp slow boot (initialize timeout)
The server takes ~2–3 seconds after spawn to bind its HTTP port and validate OAuth credentials before it will respond to JSON-RPC. Sending `initialize` immediately causes a timeout with no error message (stderr stays empty). Always sleep 3s after spawn before the first send:
```javascript
const child = spawn(...);
await new Promise(r => setTimeout(r, 3000));  // wait for boot
const initId = send("initialize", ...);
```

`wanderlog-mcp` does not need this delay.

### Cookie capture via CDP returns anonymous sessions
The `get-cookie-via-cdp.js` helper opens Chrome in a **fresh temp profile**. That profile has no Google SSO and is logged out, so the first `connect.sid` Chrome receives is an **anonymous session cookie** — valid syntax (`s%3A...`), correct length, but rejected by wanderlog-mcp with `Authentication required`.

Mitigations, in order of reliability:
1. **Manual paste**: ask user to open https://wanderlog.com in their normal Chrome profile → F12 → Application → Cookies → copy `connect.sid` value → paste in chat. Most reliable.
2. **CDP with explicit user login**: keep the CDP script polling for several minutes and ask the user to log in inside the temp Chrome window. Combine with a **strict** validator (see below).
3. **Strict cookie validator** (improved `get-cookie-validated.js`): for each captured `connect.sid`, spawn `wanderlog-mcp` and call `wanderlog_list_trips`. Accept only when the response does NOT contain `Authentication required`. This is the most accurate validation but adds ~5s per cookie probe.

The naive HTTP probe (`GET /me`, `GET /home`) is unreliable because wanderlog is a React SPA — many paths return 200 HTML even for anonymous sessions.

### `wanderlog_annotate_place` ambiguity for hotels that also appear as day entries
When a place exists both in `🏨 호텔 및 숙소` and in a day's place list (e.g. Asebino, Nippondaira), `wanderlog_annotate_place(place: "Asebino")` returns:
```
Multiple places match "Asebino":
  1. Asebino (호텔 및 숙소)
  2. Asebino (day 2026-05-23)
Retry with a more specific reference or an ordinal prefix (e.g. "1st Asebino").
```

Use the ordinal prefix to disambiguate. **For booking-related updates (room/price/reservation #), target the hotel entry: `"1st Asebino"`**. For day-specific context, target the day entry: `"2nd Asebino"`. This is NOT considered an error by `wanderlog-mcp` (returns `isError: false`), so any custom failure detector must include `Multiple places match` in its error patterns:

```javascript
const isFailureText = (t) => /not found|^error|authentication required|expired|submit op timeout|failed|unauthorized|insufficient|Multiple places match/i.test(t);
```
