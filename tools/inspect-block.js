// Inspect the raw block structure for specific places to see where the note
// actually lives (note.text vs another field), and where reservation info
// might be stored.
const fs = require("fs");
const path = require("path");
const os = require("os");
const env = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json"), "utf8"));

const TARGET_NAMES = ["후지", "후지산 꿈의 대교", "Yokozeki", "Kunōzan Tōshōgū", "Nippondaira Hotel", "Asebino"];

const sections = env.tripPlan.itinerary.sections;
for (const s of sections) {
  for (const b of s.blocks || []) {
    if (b.type !== "place" || !b.place) continue;
    if (!TARGET_NAMES.some((n) => b.place.name === n || (b.place.name || "").includes(n))) continue;
    console.log("\n========================================");
    console.log(`section.heading="${s.heading || ""}"  place.name="${b.place.name}"`);
    console.log("block keys:", Object.keys(b).join(", "));
    for (const k of Object.keys(b)) {
      if (k === "place") {
        console.log(`  place keys:`, Object.keys(b[k]).join(", "));
      } else {
        const v = b[k];
        const repr = typeof v === "object" ? JSON.stringify(v, null, 2).slice(0, 400) : JSON.stringify(v);
        console.log(`  ${k} = ${repr}`);
      }
    }
  }
}
