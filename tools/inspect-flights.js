// Inspect flight times + check whether day sections actually have local date markers
const fs = require("fs");
const path = require("path");
const os = require("os");

const env = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json"), "utf8"));

const out = { flights: [], days_meta: [] };
for (const s of env.tripPlan.itinerary.sections) {
  for (const b of s.blocks || []) {
    if (b.type === "flight") {
      out.flights.push({
        airline: b.flightInfo?.airline?.iata + b.flightInfo?.number,
        depart_city: b.depart?.airport?.cityName,
        depart_iata: b.depart?.airport?.iata,
        depart_time: b.depart?.time,
        depart_localTime: b.depart?.localTime,
        depart_date: b.depart?.date,
        arrive_city: b.arrive?.airport?.cityName,
        arrive_iata: b.arrive?.airport?.iata,
        arrive_time: b.arrive?.time,
        arrive_localTime: b.arrive?.localTime,
        arrive_date: b.arrive?.date,
        raw_keys: { depart: Object.keys(b.depart || {}), arrive: Object.keys(b.arrive || {}) },
      });
    }
  }
}

// Inspect day-sections metadata
let dayIdx = 0;
env.tripPlan.itinerary.sections.forEach((s, idx) => {
  if (!s.heading && (s.blocks || []).some((b) => b.type === "place" || b.place)) {
    dayIdx++;
    out.days_meta.push({
      day_num: dayIdx,
      section_idx: idx,
      keys: Object.keys(s),
      date: s.date || s.dateString || s.startDate,
      meta: { _id: s._id, sectionType: s.sectionType, dateRange: s.dateRange, day: s.day, date2: s.date },
    });
  }
});

console.log(JSON.stringify(out, null, 2));

// Also dump first flight raw block (depart/arrive subtrees) in full
const sec = env.tripPlan.itinerary.sections.find((s) => (s.blocks || []).some((b) => b.type === "flight"));
const f = sec.blocks.find((b) => b.type === "flight");
console.log("\n=== Flight depart raw ===\n" + JSON.stringify(f.depart, null, 2).slice(0, 1500));
console.log("\n=== Flight arrive raw ===\n" + JSON.stringify(f.arrive, null, 2).slice(0, 1500));

// And dump first day section raw to see if any date field
const daySec = env.tripPlan.itinerary.sections.find((s) => !s.heading && (s.blocks || []).some((b) => b.type === "place" || b.place));
console.log("\n=== Day section raw keys ===\n" + Object.keys(daySec));
console.log("\n=== Day section raw (sans blocks) ===\n" + JSON.stringify({ ...daySec, blocks: undefined }, null, 2).slice(0, 1500));
