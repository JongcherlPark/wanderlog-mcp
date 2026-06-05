// Probe wanderlog's Places-Autocomplete pass-through to Google Places for "parking" near
// the rural attractions that OSM returned 0 hits for.
const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const TARGETS = [
  { name: "Kunōzan Tōshōgū", lat: 34.9706, lng: 138.4761 },
  { name: "Hien Waterfall", lat: 35.2333, lng: 138.9700 },
  { name: "Jōren Falls", lat: 34.8595, lng: 138.9442 },
  { name: "Ryugu Sea Cave", lat: 34.6535, lng: 138.8390 },
  { name: "Miyamoto (city restaurant)", lat: 34.9676, lng: 138.3868 },
];

function httpsGet(host, pth, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { method: "GET", hostname: host, path: pth, headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/127", ...headers }, timeout: 30000 },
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

async function autocompleteParking(lat, lng, query = "parking", radius = 1500) {
  const request = {
    input: query,
    sessiontoken: crypto.randomUUID(),
    location: { latitude: lat, longitude: lng },
    radius,
    language: "en",
  };
  const qs = `request=${encodeURIComponent(JSON.stringify(request))}`;
  const res = await httpsGet("wanderlog.com", `/api/placesAPI/autocomplete/v2?${qs}`, {
    Cookie: `connect.sid=${COOKIE}`,
    Origin: "https://wanderlog.com",
    Referer: "https://wanderlog.com/",
  });
  if (res.status !== 200) return { status: res.status, body: res.body.slice(0, 200) };
  try {
    const env = JSON.parse(res.body);
    return env.data || [];
  } catch (e) {
    return { parse_error: e.message };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  for (const t of TARGETS) {
    console.log(`\n=== ${t.name} (${t.lat},${t.lng}) ===`);
    for (const q of ["parking", "駐車場", "코인 주차장"]) {
      const r = await autocompleteParking(t.lat, t.lng, q, 1500);
      if (!Array.isArray(r)) { console.log(`  [${q}] ERR: ${JSON.stringify(r).slice(0, 200)}`); continue; }
      console.log(`  [query="${q}"] ${r.length} predictions:`);
      r.slice(0, 5).forEach((p, i) => {
        const main = p.structured_formatting?.main_text ?? p.description;
        const sub = p.structured_formatting?.secondary_text ?? "";
        console.log(`    ${i + 1}. ${main}${sub ? ` — ${sub}` : ""}  (${(p.place_id || "").slice(0, 18)}...)`);
      });
      await sleep(400);
    }
  }
})();
