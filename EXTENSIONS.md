# Wanderlog MCP Extensions (JongcherlPark fork)

This fork keeps the upstream [wanderlog-mcp](https://github.com/shaikhspeare/wanderlog-mcp) MCP server and adds automation tools built for Japan travel planning workflows.

## Repository layout

| Path | Description |
|---|---|
| `src/`, `dist/` | Upstream wanderlog-mcp server (TypeScript) |
| `tools/` | Node.js automation scripts (export, schedule, Tabelog, parking, mapcode, enrichment) |
| `integrations/gurume/` | Patched Gurume/Tabelog MCP wrapper (`curl_cffi` TLS bypass + municipal area slugs) |
| `docs/skill/` | Cursor Agent skill for Wanderlog workflows |
| `examples/mcp.json.example` | Sample Cursor MCP config (no secrets) |

## Setup

1. Install Node.js >= 22 and Git.
2. Copy `examples/mcp.json.example` to `~/.cursor/mcp.json` and set `WANDERLOG_COOKIE`.
3. Install tool dependencies:

```bash
cd tools
npm install
```

4. For Tabelog integration, install `uv` and ensure `integrations/gurume/gurume_patched.py` is referenced in MCP config (see example).

5. Optional: set `WANDERLOG_DATA_DIR` to override the default data directory (`tools/data`).

## Tool categories

### Trip export / import
- `export-trip.js`, `push-trip.js`, `fetch-trip-geos.js`, `re-export-trip.js`

### Itinerary scheduling
- `extract-itinerary.js`, `compute-schedule.js`, `apply-schedule-v2.js`

### Tabelog restaurant recommendations
- `extract-tabelog-destinations.js`, `tabelog-pipeline.js`, `apply-tabelog-v2.js`, `gurume-client.js`

### Mapcode (Japan car navigation)
- `fetch-mapcodes.js`, `fetch-mapcodes-day.js`, `apply-mapcodes.js`

### Parking search
- `enrich-parking.js`, `enrich-parking-v2.js`, `fetch-parking-day.js`, `apply-parking-v2.js`

### Note enrichment & cleanup
- `enrich-extract-targets.js`, `build-day-destinations.js`, `enrich-and-clean.mjs` — uses ShareDB rich-text ops to **replace** notes (MCP `annotate_place` only prepends)

### Gmail + audit utilities
- `audit-trip.js`, `final-audit.js`, `get-cookie-via-cdp.js`

## Important pitfalls (learned in production)

- `wanderlog_annotate_place` **prepends** notes; use `enrich-and-clean.mjs` for full note replacement.
- `wanderlog_remove_place` expects `place_ref`, not `place`.
- Use `on YYYY-MM-DD` suffix to disambiguate duplicate place names.
- ShareDB mutations need ~1.5s delay between calls to avoid race conditions.
- Place notes live in `block.text.ops` (Quill delta), not `block.note.text`.

## Data files

Runtime outputs (trip JSON, logs) are gitignored. By default scripts write to `tools/data/` or `~/.cursor/wanderlog-setup/` depending on the script — see each script header.
