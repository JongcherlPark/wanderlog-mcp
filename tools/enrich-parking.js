// For every place in the 4 user-facing sections, find parking info:
//   - Hotels: read self-parking amenities from the wanderlog trip dump
//   - Others: Google Places autocomplete("parking", radius=1500) -> getPlaceDetails -> top 3 by distance
//     plus japanmapcode.com for each parking's mapcode.
//
// Output: shizuoka-2026-05-21.parking.json

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const placesInPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.places-for-mapcode.json");
const geosPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.geos.json");

const places = JSON.parse(fs.readFileSync(placesInPath, "utf8"));
const geosEnv = JSON.parse(fs.readFileSync(geosPath, "utf8"));

function findItineraryBlock(sectionName, placeName) {
  const s = geosEnv.tripPlan.itinerary.sections.find((x) => x.heading === sectionName);
  if (!s) return null;
  return (s.blocks || []).find((b) => b.place?.name === placeName);
}

function selfParkingFromAmenities(block) {
  const amen = block?.place?.amenities || {};
  const lines = [];
  for (const [k, v] of Object.entries(amen)) {
    if (/park/i.test(k) && v === true) lines.push(k);
  }
  return lines; // e.g. ["Free parking", "Free street parking"]
}

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function httpsRequest(opts, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(opts, (res) => {
      let buf = "";
      res.on("data", (d) => { buf += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: buf }));
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    if (body) req.write(body);
    req.end();
  });
}

async function wlGet(pth) {
  return httpsRequest({
    method: "GET",
    hostname: "wanderlog.com",
    path: pth,
    headers: {
      Accept: "application/json, text/plain, */*",
      Cookie: `connect.sid=${COOKIE}`,
      Origin: "https://wanderlog.com",
      Referer: "https://wanderlog.com/",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/127",
    },
    timeout: 30000,
  });
}

async function autocompleteParking(lat, lng, radius = 1500) {
  const request = { input: "parking", sessiontoken: crypto.randomUUID(), location: { latitude: lat, longitude: lng }, radius, language: "en" };
  const qs = `request=${encodeURIComponent(JSON.stringify(request))}`;
  const res = await wlGet(`/api/placesAPI/autocomplete/v2?${qs}`);
  if (res.status !== 200) return { error: `autocomplete status ${res.status}` };
  try {
    const env = JSON.parse(res.body);
    return env.data || [];
  } catch (e) { return { error: `parse: ${e.message}` }; }
}

async function getPlaceDetails(placeId) {
  const res = await wlGet(`/api/placesAPI/getPlaceDetails/v2?placeId=${encodeURIComponent(placeId)}&language=en`);
  if (res.status !== 200) return { error: `details status ${res.status}` };
  try {
    const env = JSON.parse(res.body);
    return env.data || null;
  } catch (e) { return { error: `parse: ${e.message}` }; }
}

function fetchMapcode(lat, lng) {
  return new Promise((resolve, reject) => {
    const body = `lat=${lat}&lng=${lng}`;
    const req = https.request({
      method: "POST",
      hostname: "japanmapcode.com",
      path: "/mapcode",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Content-Length": Buffer.byteLength(body),
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Origin: "https://japanmapcode.com",
        Referer: "https://japanmapcode.com/en",
        Accept: "*/*",
      },
      timeout: 15000,
    }, (res) => {
      let data = "";
      res.on("data", (d) => { data += d; });
      res.on("end", () => {
        try {
          const j = JSON.parse(data);
          if (j.success && j.mapcode) resolve(j.mapcode);
          else reject(new Error(`no mapcode: ${data.slice(0, 200)}`));
        } catch (e) { reject(new Error(`parse: ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Skip placeholder/"undefined" predictions: they correspond to vague entries without main_text
function isUsableCandidate(p) {
  const main = p.structured_formatting?.main_text;
  if (!main || main === "undefined") return false;
  if (!p.place_id) return false;
  return true;
}

async function findTop3Parking(lat, lng) {
  const preds = await autocompleteParking(lat, lng, 1500);
  if (!Array.isArray(preds)) return { error: preds.error || "autocomplete failed" };
  const usable = preds.filter(isUsableCandidate);
  // Fetch details for up to first 8 usable to compute distance, then sort and pick top 3
  const enriched = [];
  for (const p of usable.slice(0, 8)) {
    const det = await getPlaceDetails(p.place_id);
    await sleep(300);
    if (!det || det.error) continue;
    const loc = det.geometry?.location;
    if (!loc) continue;
    enriched.push({
      placeId: p.place_id,
      name: det.name || p.structured_formatting?.main_text,
      address: det.formatted_address || p.structured_formatting?.secondary_text || "",
      lat: loc.lat,
      lng: loc.lng,
      distance_m: Math.round(haversine(lat, lng, loc.lat, loc.lng)),
      types: det.types,
      amenities: det.amenities,
    });
  }
  enriched.sort((a, b) => a.distance_m - b.distance_m);
  const top3 = enriched.slice(0, 3);
  // Attach mapcode for each
  for (const t of top3) {
    try {
      t.mapcode = await fetchMapcode(t.lat, t.lng);
    } catch (e) { t.mapcode = null; t.mapcode_error = e.message; }
    await sleep(400);
  }
  return { candidates: top3, raw_count: preds.length };
}

(async () => {
  const results = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    const block = findItineraryBlock(p.section, p.name);

    if (p.section === "호텔 및 숙소") {
      const lines = selfParkingFromAmenities(block);
      console.log(`[${String(i + 1).padStart(2, "0")}/40] HOTEL  | ${p.name.padEnd(38)} -> self-parking: ${JSON.stringify(lines)}`);
      results.push({ ...p, mode: "self", self_parking: lines, nearby: null });
    } else {
      try {
        const r = await findTop3Parking(p.lat, p.lng);
        if (r.error) {
          console.log(`[${String(i + 1).padStart(2, "0")}/40] ERR    | ${p.name.padEnd(38)} -> ${r.error}`);
          results.push({ ...p, mode: "nearby", error: r.error });
        } else {
          const tops = r.candidates.map((c) => `${c.name} (${c.distance_m}m, MC:${c.mapcode || "?"})`).join(" / ");
          console.log(`[${String(i + 1).padStart(2, "0")}/40] NEARBY | ${p.name.padEnd(38)} -> [${r.candidates.length}/${r.raw_count}] ${tops.slice(0, 130)}`);
          results.push({ ...p, mode: "nearby", nearby: r.candidates });
        }
      } catch (e) {
        console.log(`[${String(i + 1).padStart(2, "0")}/40] EXC    | ${p.name} -> ${e.message}`);
        results.push({ ...p, mode: "nearby", error: e.message });
      }
      await sleep(500);
    }
  }
  const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.parking.json");
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
  console.log(`\nWrote ${outPath}`);
})();
