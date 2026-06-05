// Extract the 27 "여행지" (호텔/관광/쇼핑) + the excluded-from-results dining
// list (식당 섹션 13 + day-section dining-type places).
//
// Output: shizuoka-2026-05-21.tabelog-destinations.json
//   { destinations: [...], excluded_dining: [...] }

const fs = require("fs");
const path = require("path");
const os = require("os");

const geosPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json");
const env = JSON.parse(fs.readFileSync(geosPath, "utf8"));

const TOP_KEEP = new Set(["호텔 및 숙소", "Places to visit", "쇼핑"]); // 여행지
const TOP_DINING = "식당"; // 제외

const destinations = [];
const excluded_dining = [];

function pickCity(addr) {
  if (!addr) return null;
  // Japanese-style address contains "..., <city>, Shizuoka" pattern when from Google Places
  // Try several extraction patterns
  // Pattern A: "..., <City> Ward, Shizuoka" or ", <City>, Shizuoka 4xx"
  const wardMatch = addr.match(/([A-Za-zŌōĀāŪūĒē]+)\s+Ward,\s+([A-Za-zŌōĀāŪūĒē]+),/);
  if (wardMatch) return `${wardMatch[2]} ${wardMatch[1]}`; // "Shizuoka Shimizu"

  // ", <City>, Shizuoka 4xx" — city before prefecture
  const cityMatch = addr.match(/,\s+([A-Za-zŌōĀāŪūĒēĪīŌōŪū\-]+),\s+(Shizuoka|Yamanashi|Kanagawa)\s+\d{3}-\d{4}/);
  if (cityMatch) return cityMatch[1];

  // "<City>, <District> District, Shizuoka 4xx"
  const distMatch = addr.match(/([A-Za-zŌōĀāŪūĒē]+),\s+([A-Za-zŌōĀāŪūĒē]+)\s+District/);
  if (distMatch) return `${distMatch[2]}-gun ${distMatch[1]}`;

  // Japanese kanji "熱海市" / "西伊豆町" / "下田市"
  const kanjiCity = addr.match(/([\u4e00-\u9fff]+(?:市|町|村|区))/);
  if (kanjiCity) return kanjiCity[1];

  return null;
}

const sections = env.tripPlan.itinerary.sections;
for (const s of sections) {
  const heading = s.heading || "";
  const blocks = s.blocks || [];
  for (const b of blocks) {
    if (b.type !== "place" && !b.place) continue;
    const p = b.place;
    if (!p) continue;
    const name = p.name;
    const lat = p.geometry?.location?.lat;
    const lng = p.geometry?.location?.lng;
    const addr = p.formatted_address;
    const types = p.types || [];
    const placeId = p.placeId;
    const city = pickCity(addr);

    const item = { name, lat, lng, addr, city, placeId, section: heading, types };

    // food-like place: has "restaurant" / "food" / "meal_takeaway" / "cafe" type
    const isFoodType = types.some((t) => /restaurant|food|cafe|meal_takeaway|bakery|bar/.test(t));

    if (TOP_KEEP.has(heading)) {
      destinations.push(item);
    } else if (heading === TOP_DINING) {
      excluded_dining.push(item);
    } else if (heading === "") {
      // Day-section block — include in dest list if not food, exclude (for dedup) if food
      if (isFoodType) {
        excluded_dining.push(item);
      }
      // Non-food day-section places are typically already captured in Places-to-visit;
      // skip to avoid duplicate destinations.
    }
  }
}

// De-dupe destinations by (name, lat, lng) — day-section + Places-to-visit may overlap
const seen = new Set();
const dedupDest = [];
for (const d of destinations) {
  const k = `${d.name}|${d.lat}|${d.lng}`;
  if (seen.has(k)) continue;
  seen.add(k);
  dedupDest.push(d);
}

// Print summary
console.log("=== 여행지 (총", dedupDest.length, "곳) ===");
const byCity = new Map();
for (const d of dedupDest) {
  const c = d.city || "(no-city)";
  if (!byCity.has(c)) byCity.set(c, []);
  byCity.get(c).push(d.name);
}
for (const [c, names] of [...byCity.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${c.padEnd(28)} (${names.length}):`, names.join(", ").slice(0, 100));
}

console.log("\n=== 제외 dining (총", excluded_dining.length, "곳) ===");
for (const d of excluded_dining) {
  console.log(`  - [${d.section || "day"}] ${d.name}  | ${d.city || ""}`);
}

const out = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-destinations.json");
fs.writeFileSync(out, JSON.stringify({ destinations: dedupDest, excluded_dining }, null, 2), "utf8");
console.log(`\nWrote ${out}`);
