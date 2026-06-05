// Fetch parking candidates for the 21 day-section targets.
// Uses wanderlog's placesAPI/autocomplete passthrough (Google Places).
// Strategy: 2 queries (JA "駐車場" + EN "parking"), merge, dedupe by place_id,
//   compute distance to target, return top 5 within 1500 m.

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const dests = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "day-section.tabelog-destinations.json"), "utf8")).destinations;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function wlGet(pth) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      method: "GET", hostname: "wanderlog.com", path: pth,
      headers: {
        Accept: "application/json, text/plain, */*",
        Cookie: `connect.sid=${COOKIE}`, Origin: "https://wanderlog.com",
        Referer: "https://wanderlog.com/", "User-Agent": "Mozilla/5.0 Chrome/127",
      }, timeout: 20000,
    }, (res) => {
      let buf = "";
      res.on("data", (d) => { buf += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: buf }));
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.end();
  });
}

async function gpAutocomplete(query, lat, lng, lang) {
  const request = { input: query, sessiontoken: crypto.randomUUID(), location: { latitude: lat, longitude: lng }, radius: 1500, language: lang };
  const qs = `request=${encodeURIComponent(JSON.stringify(request))}`;
  const res = await wlGet(`/api/placesAPI/autocomplete/v2?${qs}`);
  if (res.status !== 200) return [];
  try { return (JSON.parse(res.body).data) || []; } catch { return []; }
}

async function gpDetails(placeId, lang) {
  const res = await wlGet(`/api/placesAPI/getPlaceDetails/v2?placeId=${encodeURIComponent(placeId)}&language=${lang}`);
  if (res.status !== 200) return null;
  try { return JSON.parse(res.body).data || null; } catch { return null; }
}

function fetchMapcode(lat, lng) {
  return new Promise((resolve, reject) => {
    const body = `lat=${lat}&lng=${lng}`;
    const req = https.request({
      method: "POST", hostname: "japanmapcode.com", path: "/mapcode",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Content-Length": Buffer.byteLength(body),
        "User-Agent": "Mozilla/5.0 Chrome/127", Origin: "https://japanmapcode.com",
        Referer: "https://japanmapcode.com/en", Accept: "application/json",
      }, timeout: 12000,
    }, (res) => {
      let buf = "";
      res.on("data", (d) => { buf += d; });
      res.on("end", () => {
        try { const j = JSON.parse(buf); if (j.success) resolve(j.mapcode); else reject(new Error("nomc")); } catch { reject(new Error("parse")); }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.write(body); req.end();
  });
}

(async () => {
  const results = [];
  for (let i = 0; i < dests.length; i++) {
    const d = dests[i];
    console.log(`\n[${i + 1}/${dests.length}] ${d.name}  (${d.lat?.toFixed(4)},${d.lng?.toFixed(4)})`);

    const candidates = new Map(); // place_id -> { ... }
    for (const [q, lang] of [["駐車場", "ja"], ["parking", "en"]]) {
      const preds = await gpAutocomplete(q, d.lat, d.lng, lang);
      for (const p of preds.slice(0, 8)) {
        if (!p.place_id) continue;
        if (candidates.has(p.place_id)) continue;
        candidates.set(p.place_id, {
          place_id: p.place_id,
          name: p.structured_formatting?.main_text || p.description,
          types: p.types || [],
        });
      }
      await sleep(200);
    }

    // Fetch details for each candidate to get coords (limit to 8 unique candidates)
    const cands = [...candidates.values()].slice(0, 8);
    const enriched = [];
    for (const c of cands) {
      const det = await gpDetails(c.place_id, "ja");
      const loc = det?.geometry?.location;
      if (!loc) continue;
      const dist = Math.round(haversine(d.lat, d.lng, loc.lat, loc.lng));
      if (dist > 1500) continue;
      // Get mapcode for each parking
      let mc = null;
      try { mc = await fetchMapcode(loc.lat, loc.lng); } catch {}
      enriched.push({ ...c, lat: loc.lat, lng: loc.lng, distance_m: dist, mapcode: mc });
      await sleep(120);
    }
    enriched.sort((a, b) => a.distance_m - b.distance_m);
    const top5 = enriched.slice(0, 5);
    for (const e of top5) {
      console.log(`    ${e.distance_m}m  ${e.name}  MC=${e.mapcode || "?"}`);
    }
    results.push({ name: d.name, lat: d.lat, lng: d.lng, parkings: top5 });
    await sleep(200);
  }

  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "day-section.parking.json"),
    JSON.stringify(results, null, 2), "utf8");
  console.log("\nwrote day-section.parking.json");
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
