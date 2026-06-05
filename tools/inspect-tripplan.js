// Inspect the shape of itinerary inside the fetched tripPlan to find lat/lng.
const fs = require("fs");
const path = require("path");
const os = require("os");

const f = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json");
const env = JSON.parse(fs.readFileSync(f, "utf8"));
const tripPlan = env.tripPlan || {};
const resources = env.resources || {};
console.log("env top-level keys:", Object.keys(env));
console.log("resources keys:", Object.keys(resources));
for (const k of Object.keys(resources)) {
  const v = resources[k];
  console.log(`  resources.${k}: ${Array.isArray(v) ? `array(${v.length})` : typeof v}`);
}
console.log("");
// Inspect placeMetadata
const pm = resources.placeMetadata || [];
console.log(`\n=== placeMetadata sample (${pm.length} items) ===`);
console.log(JSON.stringify(pm[0], null, 2).slice(0, 1500));
console.log("\nplaceMetadata[0] keys:", Object.keys(pm[0] || {}));
console.log("\nplaceMetadata names (first 10):");
pm.slice(0, 10).forEach((p, i) => console.log(`  ${i+1}. ${p.name || "?"} | lat=${p.lat ?? p.latitude ?? "?"} lng=${p.lng ?? p.longitude ?? "?"} | placeId=${(p.googleMapsPlaceId || p.placeId || "").slice(0,15)}...`));

// Inspect sections
const sections = tripPlan.itinerary?.sections;
console.log(`\n=== itinerary.sections ===`);
console.log("type:", typeof sections, Array.isArray(sections) ? `array(${sections.length})` : "");
if (Array.isArray(sections) && sections.length) {
  console.log("section[0] keys:", Object.keys(sections[0]));
  console.log("section[0] preview:", JSON.stringify(sections[0], null, 2).slice(0, 1200));
}

console.log("\n=== old itinerary block (truncated) ===");
console.log("tripPlan.itinerary type:", typeof tripPlan.itinerary, Array.isArray(tripPlan.itinerary) ? `array(${tripPlan.itinerary.length})` : "");
if (tripPlan.itinerary) {
  if (Array.isArray(tripPlan.itinerary)) {
    console.log("first itinerary item keys:", Object.keys(tripPlan.itinerary[0] || {}));
    console.log("first item:", JSON.stringify(tripPlan.itinerary[0], null, 2).slice(0, 1500));
  } else {
    console.log("itinerary keys:", Object.keys(tripPlan.itinerary));
    console.log("itinerary sample:", JSON.stringify(tripPlan.itinerary, null, 2).slice(0, 1500));
  }
}
