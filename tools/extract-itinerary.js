// Extract the actual day-by-day itinerary structure from the trip dump:
// - flights (arrival/departure times)
// - hotels (check-in/check-out)
// - day-section blocks in order, with coords/types/section-index
// Output: shizuoka-2026-05-21.itinerary.json

const fs = require("fs");
const path = require("path");
const os = require("os");

const geosPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json");
const env = JSON.parse(fs.readFileSync(geosPath, "utf8"));

const out = { flights: [], hotels: [], rental: null, days: [] };

const sections = env.tripPlan.itinerary.sections;

// Trip start/end
const ts = env.tripPlan.itinerary.startDate || env.tripPlan.startDate;
const te = env.tripPlan.itinerary.endDate || env.tripPlan.endDate;
out.trip_dates = { start: ts, end: te };

// Identify day sections (those with non-trivial content but no specific heading)
// We'll number them in order they appear
const dayIdxOrder = [];
sections.forEach((s, idx) => {
  // The 4 day sections have empty heading (we observed earlier)
  // and at least 1 block of type "place"
  if (!s.heading && (s.blocks || []).some((b) => b.type === "place" || b.place)) {
    dayIdxOrder.push(idx);
  }
});

// Now walk through sections and pick out flights / hotels / rental
for (const s of sections) {
  for (const b of s.blocks || []) {
    if (b.type === "flight") {
      // Inspect raw flight block to get times if available
      out.flights.push(JSON.parse(JSON.stringify(b)));
    } else if (b.type === "rentalCar") {
      out.rental = JSON.parse(JSON.stringify(b));
    } else if (s.heading === "호텔 및 숙소" && b.place) {
      out.hotels.push({
        name: b.place.name,
        lat: b.place.geometry?.location?.lat,
        lng: b.place.geometry?.location?.lng,
        addr: b.place.formatted_address,
        placeId: b.place.placeId,
        types: b.place.types || [],
        block_id: b._id || b.id,
        raw: JSON.parse(JSON.stringify(b)),
      });
    }
  }
}

// Now build days
dayIdxOrder.forEach((sIdx, dayNum) => {
  const s = sections[sIdx];
  const blocks = (s.blocks || []).filter((b) => b.type === "place" || b.place);
  const places = blocks.map((b, i) => ({
    order: i + 1,
    name: b.place?.name,
    lat: b.place?.geometry?.location?.lat,
    lng: b.place?.geometry?.location?.lng,
    addr: b.place?.formatted_address,
    placeId: b.place?.placeId,
    types: b.place?.types || [],
    block_id: b._id || b.id,
    section_idx: sIdx,
    note_text: b.note?.text || "",
  }));
  out.days.push({
    day_num: dayNum + 1,
    section_idx: sIdx,
    place_count: places.length,
    places,
  });
});

console.log(JSON.stringify({
  trip_dates: out.trip_dates,
  flight_count: out.flights.length,
  hotel_count: out.hotels.length,
  days: out.days.map((d) => ({ day_num: d.day_num, count: d.place_count, names: d.places.map((p) => p.name) })),
}, null, 2));

// Dump flights raw structure (first one) for time inspection
if (out.flights[0]) {
  console.log("\n=== First flight raw keys ===");
  console.log(Object.keys(out.flights[0]));
  console.log(JSON.stringify(out.flights[0], null, 2).slice(0, 2000));
}

console.log("\n=== Hotels ===");
for (const h of out.hotels) {
  console.log(`  ${h.name}  | ${h.lat},${h.lng}  | placeId=${h.placeId}`);
}

const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.itinerary.json");
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");
console.log(`\nWrote ${outPath}`);
