// V2 parking enrichment for WEAK cases only.
// Strategy: diversify Google Places autocomplete queries (5 variants in EN/JA)
// + OSM Overpass (broad amenity=parking* in 1500m via kumi.systems mirror).
// Output: shizuoka-2026-05-21.parking-v2.json with merged top-5 candidates per place.

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const weakPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.weak-candidates.json");
const weak = JSON.parse(fs.readFileSync(weakPath, "utf8"));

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

async function gpAutocomplete(query, lat, lng, lang) {
  const request = { input: query, sessiontoken: crypto.randomUUID(), location: { latitude: lat, longitude: lng }, radius: 1500, language: lang };
  const qs = `request=${encodeURIComponent(JSON.stringify(request))}`;
  const res = await wlGet(`/api/placesAPI/autocomplete/v2?${qs}`);
  if (res.status !== 200) return [];
  try { const env = JSON.parse(res.body); return env.data || []; } catch { return []; }
}

async function gpDetails(placeId, lang) {
  const res = await wlGet(`/api/placesAPI/getPlaceDetails/v2?placeId=${encodeURIComponent(placeId)}&language=${lang}`);
  if (res.status !== 200) return null;
  try { const env = JSON.parse(res.body); return env.data || null; } catch { return null; }
}

function fetchMapcode(lat, lng) {
  return new Promise((resolve, reject) => {
    const body = `lat=${lat}&lng=${lng}`;
    const req = https.request({
      method: "POST", hostname: "japanmapcode.com", path: "/mapcode",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Content-Length": Buffer.byteLength(body),
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Origin: "https://japanmapcode.com", Referer: "https://japanmapcode.com/en", Accept: "*/*",
      },
      timeout: 15000,
    }, (res) => {
      let data = "";
      res.on("data", (d) => { data += d; });
      res.on("end", () => {
        try {
          const j = JSON.parse(data);
          if (j.success && j.mapcode) resolve(j.mapcode);
          else reject(new Error(`no mapcode: ${data.slice(0, 100)}`));
        } catch (e) { reject(new Error(`parse: ${data.slice(0, 100)}`)); }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.write(body); req.end();
  });
}

async function osmParking(lat, lng, radius = 1500) {
  // Overpass QL: amenity=parking nodes/ways within radius
  const q = `[out:json][timeout:25];(node["amenity"="parking"](around:${radius},${lat},${lng});way["amenity"="parking"](around:${radius},${lat},${lng});relation["amenity"="parking"](around:${radius},${lat},${lng}););out center tags 30;`;
  const body = `data=${encodeURIComponent(q)}`;
  return new Promise((resolve) => {
    const req = https.request({
      method: "POST", hostname: "overpass.kumi.systems", path: "/api/interpreter",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": Buffer.byteLength(body),
        Accept: "*/*",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
      timeout: 30000,
    }, (res) => {
      let buf = "";
      res.on("data", (d) => { buf += d; });
      res.on("end", () => {
        if (res.statusCode !== 200) return resolve([]);
        try {
          const j = JSON.parse(buf);
          const items = (j.elements || []).map((e) => {
            const latE = e.lat ?? e.center?.lat;
            const lngE = e.lon ?? e.center?.lon;
            if (!latE) return null;
            return {
              source: "osm",
              osm_id: `${e.type}/${e.id}`,
              name: e.tags?.name || e.tags?.["name:ja"] || e.tags?.operator || "Parking (OSM)",
              lat: latE,
              lng: lngE,
              distance_m: Math.round(haversine(lat, lng, latE, lngE)),
              tags: {
                fee: e.tags?.fee,
                parking: e.tags?.parking,
                capacity: e.tags?.capacity,
                access: e.tags?.access,
              },
            };
          }).filter(Boolean);
          resolve(items);
        } catch { resolve([]); }
      });
    });
    req.on("error", () => resolve([]));
    req.on("timeout", () => { req.destroy(); resolve([]); });
    req.write(body); req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUERIES = [
  { q: "parking", lang: "en" },
  { q: "駐車場", lang: "ja" },
  { q: "コインパーキング", lang: "ja" },
  { q: "観光駐車場", lang: "ja" },
  { q: "道の駅", lang: "ja" },
];

function isUsable(p) {
  const main = p.structured_formatting?.main_text;
  if (!main || main === "undefined") return false;
  if (!p.place_id) return false;
  return true;
}

async function enrichOne(rec) {
  const merged = new Map(); // placeId/osm_id -> candidate
  // 1) existing v1 candidates
  for (const c of (rec.current_candidates || [])) {
    merged.set(c.placeId || `prev/${c.name}`, { source: "gplaces_v1", ...c });
  }
  // 2) Google Places query diversification
  for (const { q, lang } of QUERIES) {
    const preds = await gpAutocomplete(q, rec.lat, rec.lng, lang);
    await sleep(300);
    for (const p of preds.filter(isUsable).slice(0, 5)) {
      if (merged.has(p.place_id)) continue;
      const det = await gpDetails(p.place_id, lang);
      await sleep(250);
      if (!det || !det.geometry?.location) continue;
      const loc = det.geometry.location;
      const dist = Math.round(haversine(rec.lat, rec.lng, loc.lat, loc.lng));
      // Heuristic: only include if name/types look parking-related OR is michi-no-eki (which always has parking)
      const looksParking = /(parking|駐車|パーキング|park|道の駅|michi)/i.test(det.name || "")
        || (det.types || []).some((t) => /parking|park/.test(t))
        || /(parking|駐車|道の駅)/i.test(p.structured_formatting?.main_text || "")
        || /(parking|駐車|道の駅)/i.test(p.structured_formatting?.secondary_text || "");
      if (!looksParking) continue;
      if (dist > 2500) continue; // hard radius cap
      merged.set(p.place_id, {
        source: "gplaces_v2_" + q,
        placeId: p.place_id,
        name: det.name,
        address: det.formatted_address || "",
        lat: loc.lat, lng: loc.lng, distance_m: dist,
        types: det.types || [],
      });
    }
  }
  // 3) OSM Overpass
  const osmRes = await osmParking(rec.lat, rec.lng, 1500);
  await sleep(400);
  for (const o of osmRes) {
    // De-dupe with existing: 50m proximity heuristic
    let dup = false;
    for (const v of merged.values()) {
      if (haversine(o.lat, o.lng, v.lat, v.lng) < 50) { dup = true; break; }
    }
    if (dup) continue;
    if (o.distance_m > 2500) continue;
    merged.set(o.osm_id, o);
  }
  // 4) Sort by distance, take top 5
  const all = [...merged.values()].sort((a, b) => a.distance_m - b.distance_m);
  const top = all.slice(0, 5);
  // 5) Mapcode for each new candidate (skip if already has)
  for (const t of top) {
    if (t.mapcode) continue;
    try {
      t.mapcode = await fetchMapcode(t.lat, t.lng);
    } catch (e) { t.mapcode = null; t.mapcode_error = e.message; }
    await sleep(400);
  }
  return { merged_top: top, total_seen: merged.size };
}

(async () => {
  const results = [];
  for (let i = 0; i < weak.length; i++) {
    const rec = weak[i];
    const before = (rec.current_candidates || []).length;
    try {
      const r = await enrichOne(rec);
      const newOnes = r.merged_top.filter((c) => c.source !== "gplaces_v1");
      const txt = r.merged_top.map((c) => `${c.name.slice(0, 30)} (${c.distance_m}m, ${c.source.replace("gplaces_", "g.")})`).slice(0, 4).join(" / ");
      console.log(`[${String(i + 1).padStart(2, "0")}/${weak.length}] ${rec.name.padEnd(36)} v1=${before} v2_total=${r.total_seen} new=${newOnes.length} | ${txt.slice(0, 140)}`);
      results.push({ ...rec, v2: r });
    } catch (e) {
      console.log(`[${String(i + 1).padStart(2, "0")}/${weak.length}] ERR ${rec.name}: ${e.message}`);
      results.push({ ...rec, v2: { error: e.message } });
    }
    await sleep(500);
  }
  const out = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.parking-v2.json");
  fs.writeFileSync(out, JSON.stringify(results, null, 2), "utf8");
  console.log(`\nWrote ${out}`);
})();
