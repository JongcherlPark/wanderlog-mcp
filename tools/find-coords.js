// Search the entire fetched tripPlan/resources blob for any lat/lng pair near a place name.
const fs = require("fs");
const path = require("path");
const os = require("os");

const env = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json"), "utf8"));
const pm = env.resources.placeMetadata || [];

console.log(`placeMetadata count: ${pm.length}`);
console.log("All keys in first 3 places:");
pm.slice(0, 3).forEach((p, i) => {
  console.log(`\n[${i}] ${p.name}`);
  Object.entries(p).forEach(([k, v]) => {
    const t = typeof v;
    if (t === "object" && v !== null) {
      console.log(`  ${k}: ${Array.isArray(v) ? `array(${v.length})` : `object{${Object.keys(v).join(",")}}`}`);
    } else if (v !== null && v !== "") {
      console.log(`  ${k}: ${JSON.stringify(v).slice(0, 80)}`);
    } else {
      console.log(`  ${k}: ${v}`);
    }
  });
});

// Also check tripPlan.itinerary.sections.blocks - that's where places actually live in the itinerary
const sections = env.tripPlan.itinerary?.sections || [];
console.log(`\n=== sections (${sections.length}) ===`);
sections.forEach((s, i) => {
  console.log(`[${i}] heading="${s.heading}" type=${s.type} blocks=${(s.blocks || []).length}`);
});

// Take a non-empty section's first block
const placedSection = sections.find((s) => (s.blocks || []).length > 0);
if (placedSection) {
  console.log(`\n=== first block of "${placedSection.heading}" ===`);
  console.log(JSON.stringify(placedSection.blocks[0], null, 2).slice(0, 2500));
}

// Inspect first block of a regular section (호텔, Places to visit, 식당, 쇼핑)
const targetHeadings = ["호텔 및 숙소", "Places to visit", "식당", "쇼핑"];
for (const h of targetHeadings) {
  const s = sections.find((x) => x.heading === h);
  if (s && (s.blocks || []).length > 0) {
    console.log(`\n=== first block of "${h}" (type=${s.type}, ${s.blocks.length} blocks) ===`);
    console.log(JSON.stringify(s.blocks[0], null, 2).slice(0, 1800));
  }
}

// Recursively search for any "latitude" or "lng" or "lat" or "coords" in the blob
function findCoords(obj, pathStr = "", depth = 0) {
  if (depth > 8) return;
  if (obj === null || typeof obj !== "object") return;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    const p = pathStr ? `${pathStr}.${k}` : k;
    if (/^(lat|latitude)$/i.test(k) && typeof v === "number") {
      // Found a lat. Try sibling lng.
      const sib = obj.lng ?? obj.longitude ?? obj.lon;
      console.log(`  COORD at ${p}: ${v}, sibling=${sib} (parent keys: ${Object.keys(obj).join(",")})`);
      return;
    }
    if (typeof v === "object" && v !== null) findCoords(v, p, depth + 1);
  }
}
console.log("\n=== first 30 coord findings ===");
let count = 0;
const oldLog = console.log;
console.log = (...args) => { if (count++ < 30) oldLog(...args); };
findCoords(env);
console.log = oldLog;
console.log(`...total findings: ${count}`);
