// Extract enrichment targets from day-sections:
//   - For each place block in a day section, capture: name, types, coords,
//     current note.text, block id, section index.
//   - Also do the same for all non-day sections (호텔/Places to visit/식당)
//     so we know which entries already have signatures.
//
// Output: enrichment-targets.json (groups: day_section[], existing[])

const fs = require("fs");
const path = require("path");
const os = require("os");

const env = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json"), "utf8"));

const sections = env.tripPlan.itinerary.sections;

// Restaurant/cafe keywords (skip)
const FOOD_TYPE = new Set([
  "restaurant", "food", "cafe", "coffee_shop", "meal_takeaway", "meal_delivery", "bakery",
  "japanese_restaurant", "fine_dining_restaurant", "kyoto_cuisine_restaurant",
  "seafood_restaurant", "ramen_restaurant", "japanese_izakaya_restaurant", "japanese_authentic_restaurant",
  "family_restaurant", "western_restaurant", "chinese_restaurant", "soba_noodle_shop", "yakiniku_restaurant",
  "food_court", "seafood_market", "japanese_sweets_restaurant",
]);

// Hotel/lodging types (skip if appears in day-section, since hotels are enriched in 호텔 section)
const HOTEL_TYPE = new Set(["hotel", "lodging", "resort_hotel", "japanese_inns", "ryokan"]);

function looksLikeRestaurant(types, name) {
  const t = (types || []).map((x) => x.toLowerCase());
  if (t.some((x) => FOOD_TYPE.has(x))) return true;
  // Sub-keyword fallback in name
  if (/(restaurant|식당|cafe|coffee|bakery|sweet|izakaya|이자카야|찻집|커피)/i.test(name || "")) return true;
  return false;
}

function looksLikeHotel(types, name) {
  const t = (types || []).map((x) => x.toLowerCase());
  if (t.some((x) => HOTEL_TYPE.has(x))) return true;
  if (/(호텔|hotel|료칸|ryokan|inn|resort|민박|온천여관)/i.test(name || "")) return true;
  return false;
}

const dayPlaces = [];
const otherPlaces = [];
const ignored = [];

sections.forEach((s, sIdx) => {
  const heading = s.heading || "";
  const isDay = !heading && (s.blocks || []).some((b) => b.type === "place" || b.place);
  for (const b of (s.blocks || [])) {
    if (b.type !== "place" || !b.place) continue;
    const p = b.place;
    const entry = {
      block_id: b._id || b.id,
      section_idx: sIdx,
      section_heading: heading,
      section_kind: isDay ? "day" : (heading || "other"),
      name: p.name,
      lat: p.geometry?.location?.lat,
      lng: p.geometry?.location?.lng,
      types: p.types || [],
      placeId: p.placeId,
      addr: p.formatted_address,
      note_text: b.note?.text || "",
      start_time: b.startTime ?? null,
      end_time: b.endTime ?? null,
      is_food: looksLikeRestaurant(p.types, p.name),
      is_hotel: looksLikeHotel(p.types, p.name),
    };
    if (isDay) dayPlaces.push(entry);
    else otherPlaces.push(entry);
  }
});

// Group day places by day order
const dayOrder = [];
sections.forEach((s, sIdx) => {
  if (!s.heading && (s.blocks || []).some((b) => b.type === "place" || b.place)) dayOrder.push(sIdx);
});

const byDay = dayOrder.map((sIdx, dayNum0) => ({
  day_num: dayNum0 + 1,
  date: ["2026-05-21", "2026-05-22", "2026-05-23", "2026-05-24", "2026-05-25"][dayNum0],
  places: dayPlaces.filter((p) => p.section_idx === sIdx),
}));

const targets = {
  // Enrichment candidates: day places that are NOT food and NOT hotel
  enrichment: dayPlaces.filter((p) => !p.is_food && !p.is_hotel),
  // Note-cleanup candidates: all day places (including food + hotel)
  note_cleanup_all: dayPlaces,
  // For reference
  by_day: byDay,
  other_section_places: otherPlaces,
};

console.log("== Day-section places summary ==");
for (const d of byDay) {
  console.log(`\nDay ${d.day_num} (${d.date}) - ${d.places.length} places`);
  for (const p of d.places) {
    const tag = p.is_food ? "🍴" : p.is_hotel ? "🏨" : "📍";
    console.log(`  ${tag} ${p.name}  [${(p.types || []).slice(0, 2).join(",")}]  ${p.note_text ? "note=" + (p.note_text.length) + "c" : "no note"}`);
  }
}

console.log(`\n== Enrichment targets (non-food, non-hotel day places): ${targets.enrichment.length} ==`);
for (const t of targets.enrichment) {
  console.log(`  - ${t.name}  (day ${t.section_idx})  types=[${(t.types || []).slice(0, 2).join(",")}]`);
}

fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "enrichment-targets.json"),
  JSON.stringify(targets, null, 2), "utf8");
console.log("\nwrote enrichment-targets.json");
