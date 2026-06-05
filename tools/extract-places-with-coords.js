// Extract every place from the 4 target sections plus its lat/lng and existing inline note.
// Output: shizuoka-2026-05-21.places-for-mapcode.json
const fs = require("fs");
const path = require("path");
const os = require("os");

const TARGET_HEADINGS = ["호텔 및 숙소", "Places to visit", "식당", "쇼핑"];

const env = JSON.parse(
  fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json"), "utf8"),
);
const sections = env.tripPlan.itinerary?.sections || [];

function quillToText(text) {
  if (!text) return "";
  const ops = text.ops || [];
  return ops
    .map((op) => (typeof op.insert === "string" ? op.insert : ""))
    .join("")
    .replace(/\s+$/g, "");
}

const out = [];
for (const heading of TARGET_HEADINGS) {
  const s = sections.find((x) => x.heading === heading);
  if (!s) {
    console.warn(`[skip] section "${heading}" not found`);
    continue;
  }
  for (const block of s.blocks || []) {
    if (block.type !== "place") {
      console.warn(`[skip] non-place block in "${heading}": type=${block.type}`);
      continue;
    }
    const p = block.place || {};
    const loc = p.geometry?.location;
    if (!loc || typeof loc.lat !== "number" || typeof loc.lng !== "number") {
      console.warn(`[skip] no coords for ${p.name}`);
      continue;
    }
    out.push({
      section: heading,
      block_id: block.id,
      name: p.name,
      placeId: p.place_id,
      lat: loc.lat,
      lng: loc.lng,
      address: p.formatted_address || p.vicinity || "",
      existing_note: quillToText(block.text),
    });
  }
}

const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.places-for-mapcode.json");
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");
console.log(`Extracted ${out.length} places (with coords) -> ${outPath}`);
console.log("\nBreakdown by section:");
const by = {};
for (const p of out) by[p.section] = (by[p.section] || 0) + 1;
for (const [k, v] of Object.entries(by)) console.log(`  ${k}: ${v}`);

console.log("\nFirst 5 entries:");
out.slice(0, 5).forEach((p, i) =>
  console.log(
    `  [${i + 1}] ${p.section} | ${p.name} | ${p.lat},${p.lng} | note="${(p.existing_note || "").slice(0, 60)}${
      p.existing_note.length > 60 ? "…" : ""
    }"`,
  ),
);
