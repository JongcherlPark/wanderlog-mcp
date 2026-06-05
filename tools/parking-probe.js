// Probe data quality from 3 sources for parking info:
//  1) Wanderlog itinerary block.place.amenities + placeMetadata (already in our trip dump)
//  2) Wanderlog's /api/placesAPI/getPlaceDetails/v2 (Google Places under wanderlog's API key)
//  3) OSM Overpass API (free, no key) for nearby amenity=parking within 400m
//
// Run on 4 sample places spanning the trip: 1 hotel, 1 famous attraction (with own parking),
// 1 niche attraction (likely no own parking), 1 city restaurant (street parking only).

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const SAMPLES = [
  { name: "Nippondaira Hotel",   lat: 34.9801528,  lng: 138.4652556,  placeId: "ChIJXytlSts2GmARjfeCUCN2-20", kind: "hotel" },
  { name: "Kunōzan Tōshōgū",     lat: 34.9706000,  lng: 138.4761000,  placeId: "ChIJ5eGCOiU3GmARi-3Gl1Y_KMM", kind: "famous-attraction" },
  { name: "Hien Waterfall",      lat: 35.2333000,  lng: 138.9700000,  placeId: null,                          kind: "niche-attraction" },
  { name: "Miyamoto",            lat: 34.9676000,  lng: 138.3868000,  placeId: null,                          kind: "city-restaurant" },
];

function httpsGet(host, pth, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { method: "GET", hostname: host, path: pth, headers: { Accept: "*/*", "User-Agent": "Mozilla/5.0", ...headers }, timeout: 30000 },
      (res) => {
        let body = "";
        res.on("data", (d) => { body += d; });
        res.on("end", () => resolve({ status: res.statusCode, body }));
      },
    );
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.end();
  });
}

function httpsPost(host, pth, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { method: "POST", hostname: host, path: pth, headers: { "User-Agent": "Mozilla/5.0", Accept: "*/*", "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body), ...headers }, timeout: 30000 },
      (res) => {
        let buf = "";
        res.on("data", (d) => { buf += d; });
        res.on("end", () => resolve({ status: res.statusCode, body: buf }));
      },
    );
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Source 1: pull what wanderlog already gave us for this trip ----
function loadWanderlogTripDump() {
  return JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json"), "utf8"));
}
function wanderlogParkingInfo(env, sampleName) {
  const sections = env.tripPlan.itinerary.sections;
  for (const s of sections) {
    for (const b of (s.blocks || [])) {
      const name = b.place?.name;
      if (!name) continue;
      if (!name.toLowerCase().includes(sampleName.toLowerCase()) &&
          !sampleName.toLowerCase().includes(name.toLowerCase())) continue;
      const amen = b.place.amenities || {};
      return {
        found_in_section: s.heading,
        types: b.place.types,
        amenities: amen,
        relevant_amenities: Object.fromEntries(Object.entries(amen).filter(([k]) => /park/i.test(k))),
      };
    }
  }
  return { not_found: true };
}

// ---- Source 2: wanderlog's getPlaceDetails passthrough to Google Places ----
async function wanderlogPlaceDetails(placeId) {
  if (!placeId) return { skipped: "no placeId" };
  const pth = `/api/placesAPI/getPlaceDetails/v2?placeId=${encodeURIComponent(placeId)}&language=en`;
  const res = await httpsGet("wanderlog.com", pth, { Cookie: `connect.sid=${COOKIE}`, Origin: "https://wanderlog.com", Referer: "https://wanderlog.com/" });
  if (res.status !== 200) return { status: res.status, body: res.body.slice(0, 200) };
  let env;
  try { env = JSON.parse(res.body); } catch { return { parse_failed: true }; }
  const d = env.data || {};
  const amen = d.amenities || {};
  return {
    types: d.types,
    parking_amenities: Object.fromEntries(Object.entries(amen).filter(([k]) => /park/i.test(k))),
    address: d.formatted_address,
  };
}

// ---- Source 3: OSM Overpass nearby parking ----
async function osmNearbyParking(lat, lng, radiusM = 800) {
  // Overpass QL: parking nodes/ways/relations within radius
  const q = `[out:json][timeout:25];(node["amenity"="parking"](around:${radiusM},${lat},${lng});way["amenity"="parking"](around:${radiusM},${lat},${lng});relation["amenity"="parking"](around:${radiusM},${lat},${lng}););out center tags 25;`;
  const res = await httpsPost("overpass.kumi.systems", "/api/interpreter", `data=${encodeURIComponent(q)}`);
  if (res.status !== 200) return { status: res.status, body: res.body.slice(0, 200) };
  let env;
  try { env = JSON.parse(res.body); } catch { return { parse_failed: true }; }
  const elements = env.elements || [];
  return elements.map((e) => {
    const t = e.tags || {};
    const cLat = e.lat ?? e.center?.lat;
    const cLng = e.lon ?? e.center?.lon;
    const distance = (cLat && cLng) ? haversine(lat, lng, cLat, cLng) : null;
    return {
      type: e.type,
      id: e.id,
      name: t.name || t["name:en"] || t["name:ja"] || "(unnamed)",
      fee: t.fee || t["parking:fee"] || "(unknown)",
      capacity: t.capacity || "(unknown)",
      operator: t.operator,
      parking_kind: t.parking,
      opening_hours: t.opening_hours,
      distance_m: distance ? Math.round(distance) : null,
      lat: cLat,
      lng: cLng,
    };
  }).sort((a, b) => (a.distance_m || 99999) - (b.distance_m || 99999));
}

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

(async () => {
  const env = loadWanderlogTripDump();
  const report = [];
  for (const s of SAMPLES) {
    console.log(`\n=== ${s.kind.toUpperCase()}: ${s.name} (${s.lat},${s.lng}) ===`);

    // Source 1
    const wl = wanderlogParkingInfo(env, s.name);
    console.log(`\n[1] Wanderlog itinerary block amenities:`);
    console.log(`    types: ${JSON.stringify(wl.types)}`);
    console.log(`    parking-related amenities: ${JSON.stringify(wl.relevant_amenities)}`);

    // Source 2
    const gp = await wanderlogPlaceDetails(s.placeId);
    console.log(`\n[2] Wanderlog->Google Places getPlaceDetails:`);
    console.log(`    ${JSON.stringify(gp)}`);

    // Source 3
    const osm = await osmNearbyParking(s.lat, s.lng, 400);
    console.log(`\n[3] OSM Overpass nearby parking (radius 400m): ${Array.isArray(osm) ? osm.length : "ERROR"} hits`);
    if (Array.isArray(osm)) {
      osm.slice(0, 5).forEach((p, i) => {
        console.log(`    ${i + 1}. ${p.name} | ${p.distance_m}m | fee=${p.fee} cap=${p.capacity} operator=${p.operator || "?"} hours=${p.opening_hours || "?"}`);
      });
    } else {
      console.log("    ", osm);
    }
    report.push({ sample: s, wanderlog: wl, gplaces: gp, osm: Array.isArray(osm) ? osm : { error: osm } });
    await sleep(1500); // polite to Overpass
  }
  const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "parking-probe.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
  console.log(`\nWrote ${outPath}`);
})();
