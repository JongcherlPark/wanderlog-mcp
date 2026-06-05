// Fetch the raw Wanderlog trip plan including all place geos (lat/lng).
// Uses the same /api/tripPlans/{tripKey} endpoint that wanderlog-mcp uses internally.
//
// Usage: node fetch-trip-geos.js <trip_key> <output_basename>

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");

const tripKey = process.argv[2];
const outBase = process.argv[3] || `trip-${tripKey}`;
if (!tripKey) { console.error("Usage: node fetch-trip-geos.js <trip_key> [outBasename]"); process.exit(1); }

const cookie = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))?.mcpServers?.wanderlog?.env?.WANDERLOG_COOKIE;
if (!cookie) { console.error("WANDERLOG_COOKIE missing"); process.exit(1); }

function getJson(urlPath) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      method: "GET",
      hostname: "wanderlog.com",
      path: urlPath,
      headers: {
        Accept: "application/json, text/plain, */*",
        Cookie: `connect.sid=${cookie}`,
        Origin: "https://wanderlog.com",
        Referer: "https://wanderlog.com/",
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
      },
      timeout: 30000,
    }, (res) => {
      let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error(`status ${res.statusCode}: ${body.slice(0, 300)}`));
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error(`parse: ${e.message}; body=${body.slice(0, 300)}`)); }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.end();
  });
}

(async () => {
  try {
    console.log(`[fetch] GET /api/tripPlans/${tripKey}`);
    const env = await getJson(`/api/tripPlans/${encodeURIComponent(tripKey)}?clientSchemaVersion=2&registerView=true`);
    const tripPlan = env.tripPlan || {};
    const geos = env.resources?.geos ?? [];
    console.log(`[fetch] tripPlan keys: ${Object.keys(tripPlan).join(", ")}`);
    console.log(`[fetch] geos count: ${geos.length}`);

    // Print a sample geo to see structure
    if (geos.length > 0) {
      console.log("[fetch] sample geo:", JSON.stringify(geos[0], null, 2));
    }

    // Try to find places inside tripPlan and what coord fields they have
    const placesArr = tripPlan.places || tripPlan.placeBlocks || [];
    console.log(`[fetch] tripPlan.places.length = ${(tripPlan.places || []).length}`);
    if ((tripPlan.places || []).length > 0) {
      console.log("[fetch] sample tripPlan.places[0]:", JSON.stringify(tripPlan.places[0], null, 2).slice(0, 1200));
    }
    // Also check blocks (sections)
    const blocks = tripPlan.blocks || tripPlan.itinerary || [];
    if (Array.isArray(blocks) && blocks.length > 0) {
      console.log(`[fetch] tripPlan.blocks.length = ${blocks.length}`);
      console.log("[fetch] sample block[0] keys:", Object.keys(blocks[0]).join(", "));
    }

    const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", `${outBase}.geos.json`);
    fs.writeFileSync(outPath, JSON.stringify(env, null, 2), "utf8");
    console.log(`[fetch] wrote raw response to ${outPath} (${fs.statSync(outPath).size} bytes)`);
    process.exit(0);
  } catch (err) {
    console.error("ERR:", err.message);
    process.exit(2);
  }
})();
