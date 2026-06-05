// Fetch mapcodes for the 21 day-section enrichment targets.
const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");

const inPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "day-section.places-for-mapcode.json");
const places = JSON.parse(fs.readFileSync(inPath, "utf8"));

function fetchMapcode(lat, lng) {
  return new Promise((resolve, reject) => {
    const body = `lat=${lat}&lng=${lng}`;
    const req = https.request({
      method: "POST", hostname: "japanmapcode.com", path: "/mapcode",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Content-Length": Buffer.byteLength(body),
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Origin: "https://japanmapcode.com", Referer: "https://japanmapcode.com/en", Accept: "application/json",
      }, timeout: 15000,
    }, (res) => {
      let data = "";
      res.on("data", (d) => { data += d; });
      res.on("end", () => {
        try {
          const j = JSON.parse(data);
          if (j.success && j.mapcode) resolve(j.mapcode); else reject(new Error("no mapcode"));
        } catch { reject(new Error("parse")); }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.write(body); req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const out = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    try {
      const mc = await fetchMapcode(p.lat, p.lng);
      console.log(`[${i + 1}/${places.length}] ${p.name.padEnd(40)} -> ${mc}`);
      out.push({ ...p, mapcode: mc });
    } catch (e) {
      console.log(`[${i + 1}/${places.length}] ${p.name.padEnd(40)} -> ERR ${e.message}`);
      out.push({ ...p, mapcode: null });
    }
    await sleep(400);
  }
  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "day-section.mapcodes.json"),
    JSON.stringify(out, null, 2), "utf8");
  console.log("wrote day-section.mapcodes.json");
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
