# Wanderlog automation tools

Node.js scripts that extend wanderlog-mcp for batch operations: scheduling, Tabelog enrichment, mapcodes, parking, and note cleanup.

## Quick start

```bash
npm install
```

Set your Wanderlog cookie in `~/.cursor/mcp.json` (see `../examples/mcp.json.example`).

Run from this directory:

```bash
node export-trip.js <trip_key> <output_basename>
node tabelog-pipeline.js
node enrich-and-clean.mjs --dry-run
```

See [../EXTENSIONS.md](../EXTENSIONS.md) for the full tool list and workflow notes.
