// Compute a per-place start/end schedule for every day of the Shizuoka trip.
//
// Inputs:  shizuoka-2026-05-21.itinerary.json (day-by-day place list with coords)
// Routing: OSRM public endpoint (open-source driving routing). Fallback to
//          haversine * 1.4 / avg-speed if OSRM is down.
// Stay:    type/name-based default with manual overrides.
// Buffer:  +30 min per transition (parking, walking, getting back to car).
// Start:   Day 1 = 10:00 after flight + rental pickup; Day 2-4 = 09:00 hotel
//          checkout; Day 5 = 06:00 hotel checkout to make 10:00 flight.
//
// Output:  shizuoka-2026-05-21.schedule.json + console table

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const http = require("http");

const it = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.itinerary.json"), "utf8"));

const TRANSITION_BUFFER_MIN = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Stay-time defaults ----
// Returned in minutes. Order: hard name overrides → keyword match → google "types" → fallback.
const NAME_STAY = {
  // Day 1
  "후지산 꿈의 대교": 25,
  "Fujisanhongusengentaishahonden": 45,
  "Yokozeki": 60,                                  // unagi specialty restaurant
  "Shiraito Falls": 40,
  "시미즈 어시장 가시노이치 마구로관": 75,       // lunch + market browse
  "쿠보야마 주판점": 25,
  "Toys Cabin": 30,
  "Shizuoka Isetan": 45,
  "Surugaya Flagship Store Surugaya Bldg.": 30,
  "시즈오카 하비스퀘어": 40,
  "후지": 30,                                       // ambiguous block
  "닛폰다이라 호텔": 15,                            // check-in only
  "Nippondaira Hotel": 15,
  // Day 2
  "AJIYA": 75,
  "Uchiura Gyokyou IKESUYA": 75,
  "기노미야 신사": 35,
  "아타미성": 50,
  "NIPPON RESORT 無為自然-ATAMI-": 15,
  "Jogasaki Coast": 60,
  "Mt. Omuro": 60,
  // Day 3
  "Ramen Iida Shoten": 75,
  "Chuka Soba Uosei": 60,
  "Hakone Shrine": 50,
  "Hakone Sightseeing Cruise Motohakone-ko Pier": 75,
  "Owakudani": 60,
  "Hakone-Yumoto Station": 20,
  "Hakone Yuryo": 90,
  "슈젠지": 35,
  "Asebino": 15,
  // Day 4
  "Gotemba Premium Outlets": 180,
  "Sawayaka Gotemba Premium Outlet branch": 75,
  "아라쿠라야마 센겐공원 전망대": 60,
  "Mont Blanc": 60,
  "후지요시다킨세이켄 후지 찻집": 45,
  "카와구치코 후지산 파노라마 로프웨이": 70,
  "오이시 공원": 40,
  "Green Lake": 15,
};

function stayMinutes(place) {
  if (NAME_STAY[place.name] !== undefined) return NAME_STAY[place.name];
  const types = place.types || [];
  if (types.includes("lodging") || /hotel|호텔|ホテル|inn|ryokan|민박|旅館|료칸/i.test(place.name)) return 15;
  if (types.includes("amusement_park")) return 180;
  if (types.includes("shopping_mall") || types.includes("department_store")) return 90;
  if (types.includes("store") || types.includes("clothing_store")) return 35;
  if (types.includes("restaurant") || types.includes("food") || types.includes("cafe") || types.includes("meal_takeaway") || types.includes("bakery")) return 75;
  if (types.includes("spa") || types.includes("onsen")) return 75;
  if (types.includes("place_of_worship") || types.includes("church") || types.includes("hindu_temple")) return 35;
  if (types.includes("museum")) return 75;
  if (types.includes("zoo") || types.includes("aquarium")) return 120;
  if (types.includes("park") || types.includes("natural_feature") || types.includes("tourist_attraction")) return 45;
  return 45;
}

// ---- OSRM routing ----
function osrmDriving(p1, p2) {
  return new Promise((resolve) => {
    const url = `http://router.project-osrm.org/route/v1/driving/${p1.lng},${p1.lat};${p2.lng},${p2.lat}?overview=false&alternatives=false`;
    const u = new URL(url);
    const req = http.request(
      { method: "GET", hostname: u.hostname, path: u.pathname + u.search, headers: { "User-Agent": "wanderlog-schedule/1.0" }, timeout: 15000 },
      (res) => {
        let buf = "";
        res.on("data", (d) => { buf += d; });
        res.on("end", () => {
          try {
            const j = JSON.parse(buf);
            const r = j.routes?.[0];
            if (r) resolve({ duration_min: Math.round(r.duration / 60), distance_km: Math.round(r.distance / 100) / 10, source: "osrm" });
            else resolve(null);
          } catch { resolve(null); }
        });
      }
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
    req.end();
  });
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function travelTime(p1, p2) {
  const osr = await osrmDriving(p1, p2);
  if (osr) return osr;
  // Fallback: haversine × 1.4 detour @ avg 45 km/h
  const km = haversineKm(p1.lat, p1.lng, p2.lat, p2.lng) * 1.4;
  return { duration_min: Math.round((km / 45) * 60), distance_km: Math.round(km * 10) / 10, source: "haversine-fallback" };
}

// ---- Time arithmetic ----
function timeAdd(hhmm, minutes) {
  const [h, m] = hhmm.split(":").map(Number);
  let total = h * 60 + m + minutes;
  const overflow = Math.floor(total / 1440); // overnight catch
  total = total % 1440;
  if (total < 0) total += 1440;
  const oh = Math.floor(total / 60);
  const om = total % 60;
  return { time: `${String(oh).padStart(2, "0")}:${String(om).padStart(2, "0")}`, overflow };
}

// ---- Synthetic places: arrival / departure / "Asebino is hotel for night 3, but also the day 3 destination" ----

// Hotels (lat/lng for connecting from/to hotel at day boundaries)
const HOTELS = {
  d1_to_d2: { name: "Nippondaira Hotel", lat: 34.9801528, lng: 138.4652556 },
  d2_to_d3: { name: "NIPPON RESORT 無為自然-ATAMI-", lat: 35.0418403, lng: 139.0968949 },
  d3_to_d4: { name: "Asebino", lat: 34.887771, lng: 138.92567309999998 },
  d4_to_d5: { name: "Green Lake", lat: 35.5137281, lng: 138.7719133 },
};

// Airport
const FSZ = { name: "Mt Fuji Shizuoka Airport (FSZ)", lat: 34.7958057, lng: 138.1879181 };

// ---- Day-by-day pass ----
async function run() {
  const schedule = { days: [], created_at: new Date().toISOString() };

  // Day 1 — flight arrives 09:00. Rental pickup adds ~60 min → start 10:00 at FSZ airport.
  // Insert FSZ as an implicit step 0 connecting to first place's travel time.
  // Day 5 — checkout from Green Lake @ 06:00 → drive to FSZ → 10:00 flight.
  const DAY_STARTS = ["10:00", "09:00", "09:00", "09:00"]; // local time
  const DAY_START_LOC = [FSZ, HOTELS.d1_to_d2, HOTELS.d2_to_d3, HOTELS.d3_to_d4]; // where each day begins

  // Explicit removals per user (already removed from Wanderlog directly via this run)
  // Day 1 Isetan/Gotemba and Day 3 Cruise are removed from itinerary already.
  const REMOVE_BY_DAY_NAME = {};

  // Anchor placements (forced fixed start/end - other items flow around it)
  // Day index (0-based) -> { placeName: { arrive, depart, stay_min } }
  const ANCHORS = {
    0: { "후지": { arrive: "18:00", depart: "20:00", stay_min: 120, reason: "예약 18:00 (2시간 코스)" } },
  };

  // Operating-hours warnings (display only — do not shift schedule)
  const HOURS_WARN = {
    "Shizuoka Isetan": "백화점 보통 20:00 마감",
    "Surugaya Flagship Store Surugaya Bldg.": "보통 20:00 마감",
    "시즈오카 하비스퀘어": "보통 20:00 마감",
    "Owakudani": "케이블카 마지막 16:45",
    "Hakone-Yumoto Station": "역 내 상점 19:00 닫힘 (역 자체는 24h)",
    "Mont Blanc": "보통 18:00 마감",
    "후지요시다킨세이켄 후지 찻집": "보통 19:00 마감",
    "카와구치코 후지산 파노라마 로프웨이": "마지막 16:40 (보류)",
    "오이시 공원": "공원 자유 출입 (밤에는 어두움)",
    "쿠보야마 주판점": "보통 18:00 마감",
    "Toys Cabin": "보통 19:00 마감",
    "Hakone Shrine": "본전 17:00 마감 (참배는 24h)",
    "Mt. Omuro": "체어리프트 보통 16:30 마감",
    "Jogasaki Coast": "자유 출입 (해질녘 안전 주의)",
    "후지": "예약 18:00 (anchor)",
  };

  for (let d = 0; d < it.days.length; d++) {
    const day = it.days[d];
    const dayDate = ["2026-05-21", "2026-05-22", "2026-05-23", "2026-05-24"][d];
    const items = [];
    let curTime = DAY_STARTS[d];
    let prevLoc = DAY_START_LOC[d];
    const removeSet = REMOVE_BY_DAY_NAME[d + 1] || new Set();

    // Day 1 prelude: airport (09:00 land) → rental pickup → 10:00 depart airport
    if (d === 0) {
      items.push({
        order: 0, name: "FSZ Arrival + Rental pickup", lat: FSZ.lat, lng: FSZ.lng,
        kind: "prelude", arrive: "09:00", depart: "10:00",
        travel_from_prev_min: 0, travel_from_prev_km: 0,
        stay_min: 60, note: "9:00 도착 → 입국 + 렌터카 픽업 (~60분)",
      });
    } else {
      items.push({
        order: 0, name: `Hotel checkout: ${DAY_START_LOC[d].name}`, lat: DAY_START_LOC[d].lat, lng: DAY_START_LOC[d].lng,
        kind: "checkout", arrive: timeAdd(curTime, -15).time, depart: curTime,
        travel_from_prev_min: 0, travel_from_prev_km: 0, stay_min: 15,
      });
    }

    let ordCounter = 0;
    const anchorMap = ANCHORS[d] || {};
    for (let i = 0; i < day.places.length; i++) {
      const p = day.places[i];
      if (removeSet.has(p.name)) {
        items.push({
          order: -1, name: p.name, lat: p.lat, lng: p.lng,
          kind: "removed", reason: "duplicate-or-impossible",
        });
        continue;
      }
      ordCounter++;
      const tt = await travelTime(prevLoc, p);
      await sleep(120);
      const fullTravelMin = tt.duration_min + TRANSITION_BUFFER_MIN;
      const naturalArrive = timeAdd(curTime, fullTravelMin).time;
      const sm = stayMinutes(p);

      let arriveTime, departTime, anchor = false, anchorNote = null;
      const a = anchorMap[p.name];
      if (a) {
        // Forced anchor: do not compute from prev departure.
        arriveTime = a.arrive;
        departTime = a.depart;
        anchor = true;
        // Check if natural arrival overshoots anchor start
        const [na_h, na_m] = naturalArrive.split(":").map(Number);
        const [an_h, an_m] = a.arrive.split(":").map(Number);
        const naturalMin = na_h * 60 + na_m;
        const anchorMin = an_h * 60 + an_m;
        if (naturalMin > anchorMin) {
          anchorNote = `⚠️ 예상 도착 ${naturalArrive} > anchor ${a.arrive} — ${naturalMin - anchorMin}분 늦음 (사전 활동 압축 필요)`;
        } else if (anchorMin - naturalMin >= 15) {
          anchorNote = `여유 ${anchorMin - naturalMin}분 (예상 도착 ${naturalArrive})`;
        }
      } else {
        arriveTime = naturalArrive;
        departTime = timeAdd(arriveTime, sm).time;
      }

      items.push({
        order: ordCounter, name: p.name, lat: p.lat, lng: p.lng,
        types: p.types, kind: anchor ? "anchor" : "place",
        arrive: arriveTime, depart: departTime,
        anchor, anchor_note: anchorNote, natural_arrive: anchor ? naturalArrive : undefined,
        travel_from_prev_min: tt.duration_min, travel_buffer_min: TRANSITION_BUFFER_MIN,
        travel_total_min: fullTravelMin,
        travel_km: tt.distance_km, travel_source: tt.source,
        stay_min: anchor ? a.stay_min : sm,
        hours_warning: HOURS_WARN[p.name] || null,
      });
      curTime = departTime;
      prevLoc = p;
    }

    // End-of-day hotel arrival (if not the last day with explicit hotel as last item)
    // Day 1 last item = "닛폰다이라 호텔" already, similarly day 2/3/4.
    // For day 5 (departure), we model separately below.

    schedule.days.push({ day_num: d + 1, date: dayDate, start: DAY_STARTS[d], items });
  }

  // Day 5 departure: Green Lake -> FSZ
  const dep = await travelTime(HOTELS.d4_to_d5, FSZ);
  schedule.day5_departure = {
    date: "2026-05-25",
    hotel_checkout: "06:00",
    drive_min: dep.duration_min,
    drive_km: dep.distance_km,
    fsz_arrive_target: "08:30",  // 90 min before 10:00 boarding
    fsz_arrive_estimated: timeAdd("06:00", dep.duration_min).time,
    flight: "7C1602  FSZ 10:00 → ICN 12:15",
  };

  // Console pretty print
  for (const day of schedule.days) {
    console.log(`\n========== Day ${day.day_num} (${day.date})  start @ ${day.start} ==========`);
    for (const it of day.items) {
      if (it.kind === "removed") {
        console.log(`  ❌ REMOVED: ${it.name}  (${it.reason})`);
        continue;
      }
      const parts = [
        `${it.arrive}-${it.depart}`,
        it.anchor ? "[ANCHOR]" : `[${it.kind}]`,
        it.name,
      ];
      if (it.travel_from_prev_min) {
        parts.push(`(이동 ${it.travel_from_prev_min}m + ${it.travel_buffer_min}m 여유 = ${it.travel_total_min}m, ${it.travel_km}km, ${it.travel_source})`);
      }
      parts.push(`체류 ${it.stay_min}m`);
      if (it.anchor_note) parts.push(`⏰ ${it.anchor_note}`);
      if (it.hours_warning) parts.push(`⚠️ ${it.hours_warning}`);
      console.log("  " + parts.join("  "));
    }
  }
  console.log(`\n========== Day 5 (5/25) Departure ==========`);
  console.log(`  06:00 Green Lake checkout`);
  console.log(`  drive ${schedule.day5_departure.drive_min}m / ${schedule.day5_departure.drive_km}km → arrive FSZ ~${schedule.day5_departure.fsz_arrive_estimated}`);
  console.log(`  ${schedule.day5_departure.flight}`);

  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.schedule.json"), JSON.stringify(schedule, null, 2), "utf8");
}

run().catch((e) => { console.error("FATAL", e); process.exit(1); });
