// For each extracted place, call japanmapcode.com/mapcode to get the Denso numeric mapcode.
// Saves shizuoka-2026-05-21.with-mapcodes.json
const fs = require("fs");
const path = require("path");
const os = require("os");

const inPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.places-for-mapcode.json");
const places = JSON.parse(fs.readFileSync(inPath, "utf8"));

function fetchMapcode(lat, lng) {
  return new Promise((resolve, reject) => {
    const body = `lat=${lat}&lng=${lng}`;
    const req = require("https").request(
      {
        method: "POST",
        hostname: "japanmapcode.com",
        path: "/mapcode",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Origin: "https://japanmapcode.com",
          Referer: "https://japanmapcode.com/en",
          Accept: "application/json",
        },
        timeout: 15000,
      },
      (res) => {
        let data = "";
        res.on("data", (d) => { data += d; });
        res.on("end", () => {
          try {
            const j = JSON.parse(data);
            if (j.success && j.mapcode) resolve(j.mapcode);
            else reject(new Error(`No mapcode in response: ${data.slice(0, 200)}`));
          } catch (e) {
            reject(new Error(`Parse failed (${res.statusCode}): ${data.slice(0, 200)}`));
          }
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const results = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    try {
      const mc = await fetchMapcode(p.lat, p.lng);
      results.push({ ...p, mapcode: mc, mapcode_error: null });
      console.log(`[${String(i + 1).padStart(2, "0")}/40] ${p.section.padEnd(14)} | ${p.name.padEnd(40)} -> ${mc}`);
    } catch (err) {
      results.push({ ...p, mapcode: null, mapcode_error: err.message });
      console.log(`[${String(i + 1).padStart(2, "0")}/40] ${p.section.padEnd(14)} | ${p.name.padEnd(40)} -> ERROR: ${err.message}`);
    }
    // Polite rate limit
    await sleep(500);
  }

  const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.with-mapcodes.json");
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
  const ok = results.filter((r) => r.mapcode).length;
  const fail = results.length - ok;
  console.log(`\n=== Done ===\nOK: ${ok} / Fail: ${fail}`);
  console.log(`Wrote ${outPath}`);
})();
