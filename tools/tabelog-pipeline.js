// End-to-end pipeline:
//   1. Load 27 destinations + 23 excluded dining
//   2. For each unique "city", call gurume tabelog_get_area_suggestions to pick a canonical area
//   3. For each canonical area, call tabelog_search_restaurants(sort=ranking, limit=60)
//   4. Get each candidate restaurant's lat/lng (gurume detail OR wanderlog Google passthrough)
//   5. For each destination:
//        - top 3 within 1km (highest rating)
//        - top 1 within the area regardless of distance
//   6. Apply dedup against the 23 excluded names
//
// Output: shizuoka-2026-05-21.tabelog-recommendations.json

const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");
const { initClient } = require("./gurume-client");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const inPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-destinations.json");
const { destinations, excluded_dining } = JSON.parse(fs.readFileSync(inPath, "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ---- Wanderlog Google Places passthrough for geocoding candidate restaurants ----
function wlGet(pth) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      method: "GET", hostname: "wanderlog.com", path: pth,
      headers: {
        Accept: "application/json, text/plain, */*",
        Cookie: `connect.sid=${COOKIE}`,
        Origin: "https://wanderlog.com",
        Referer: "https://wanderlog.com/",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/127",
      },
      timeout: 30000,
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

async function googlePlacesGeocode(name, latHint, lngHint) {
  // Query autocomplete around the destination's coords to bias to local results
  const request = {
    input: name,
    sessiontoken: crypto.randomUUID(),
    location: { latitude: latHint, longitude: lngHint },
    radius: 5000,
    language: "ja",
  };
  const qs = `request=${encodeURIComponent(JSON.stringify(request))}`;
  const res = await wlGet(`/api/placesAPI/autocomplete/v2?${qs}`);
  if (res.status !== 200) return null;
  try {
    const env = JSON.parse(res.body);
    const preds = env.data || [];
    const first = preds.find((p) => p.place_id && p.structured_formatting?.main_text);
    if (!first) return null;
    // Fetch details for coords
    const dRes = await wlGet(`/api/placesAPI/getPlaceDetails/v2?placeId=${encodeURIComponent(first.place_id)}&language=ja`);
    if (dRes.status !== 200) return null;
    const det = JSON.parse(dRes.body).data;
    const loc = det?.geometry?.location;
    if (!loc) return null;
    return { lat: loc.lat, lng: loc.lng, name: det.name, address: det.formatted_address, placeId: first.place_id };
  } catch (e) {
    return null;
  }
}

// ---- Main ----
(async () => {
  // Cities grouping
  const cityGroups = new Map();
  for (const d of destinations) {
    const c = d.city || "(no-city)";
    if (!cityGroups.has(c)) cityGroups.set(c, []);
    cityGroups.get(c).push(d);
  }
  console.log(`[plan] ${destinations.length} destinations in ${cityGroups.size} city groups`);

  const cli = await initClient();

  // Map every "city" (as extracted from Wanderlog address) to the kanji area name
  // that the patched gurume area_mapping understands (e.g. "熱海市" -> shizuoka/A2205/A220502).
  const cityToKanji = {
    Izu: "伊豆市", Numazu: "沼津市", Atami: "熱海市", Itō: "伊東市", Ito: "伊東市",
    Gotemba: "御殿場市", Fujinomiya: "富士宮市", Shimoda: "下田市",
    "Shizuoka Shimizu": "静岡市清水区", "Shizuoka Suruga": "静岡市駿河区",
    "Sunto-gun Shizuoka": "清水町", "Sunto-gun Shimizu": "清水町",
    "Kamo-gun Nishiizu": "西伊豆町", "Kamo-gun Kawazu": "河津町",
    "Kamo-gun Matsuzaki": "松崎町", "Kamo-gun Higashiizu": "東伊豆町",
    "Kamo-gun Shizuoka": "東伊豆町",
    "Ashigarashimo-gun Hakone": "箱根町",
    "Minamitsuru-gun Fujikawaguchiko": "富士河口湖町",
  };

  // Per-destination manual overrides for places whose address parsed to (no-city)
  const destOverride = {
    "Izu Panorama Park": "伊豆の国市",
    "城ヶ崎海岸": "伊東市",
  };
  for (const d of destinations) {
    if (destOverride[d.name]) d.city = destOverride[d.name];
  }

  // Re-group after overrides
  cityGroups.clear();
  for (const d of destinations) {
    const c = d.city || "(no-city)";
    if (!cityGroups.has(c)) cityGroups.set(c, []);
    cityGroups.get(c).push(d);
  }

  const areaResolved = new Map(); // city -> { areaName }
  // CJK letters include hiragana / katakana / kanji — needed for names like "伊豆の国市"
  const CJK = "\\u3040-\\u309F\\u30A0-\\u30FF\\u4e00-\\u9fff";
  const cjkCityRe = new RegExp(`[${CJK}]+(市|町|村|区)`);
  for (const [city, dests] of cityGroups) {
    let kanji = cityToKanji[city];
    if (!kanji && cjkCityRe.test(city)) {
      kanji = city.match(cjkCityRe)[0];
    }
    if (!kanji) {
      const adr = dests[0].addr || "";
      const m = adr.match(cjkCityRe);
      kanji = m ? m[0] : "静岡市";
    }
    areaResolved.set(city, { areaName: kanji });
    console.log(`[area] ${city.padEnd(34)} -> "${kanji}"  (${dests.length} dests)`);
  }

  // Search restaurants per unique resolved area (page 1 + 2 + 3 = up to 60 items)
  const searchCache = new Map(); // areaName -> [restaurants...]
  for (const [city, { areaName }] of areaResolved) {
    if (searchCache.has(areaName)) continue;
    const all = [];
    for (const page of [1, 2, 3]) {
      try {
        const r = await cli.call("tabelog_search_restaurants", { area: areaName, sort: "ranking", limit: 20, page });
        const items = r.items || [];
        all.push(...items);
        if (items.length < 20) break;
      } catch (e) {
        console.log(`[search] ${areaName} page=${page} ERR ${e.message}`);
        break;
      }
      await sleep(600);
    }
    searchCache.set(areaName, all);
    console.log(`[search] ${areaName.padEnd(28)} -> ${all.length} hits  (top: ${all[0]?.name || "(none)"} ${all[0]?.rating || ""})`);
  }

  // Build excluded set: by name lowered/normalized
  const norm = (s) => (s || "").toLowerCase().replace(/[\s'"`’“”·.,()\-_]+/g, "");
  const excludedNames = new Set(excluded_dining.map((d) => norm(d.name)));

  // For each unique area's search results, geocode each candidate (top 30) for distance computations
  // To save calls we skip geocoding if we already have the same name from another area
  const geocodeCache = new Map(); // tabelog_url -> {lat, lng}

  for (const [areaName, items] of searchCache) {
    for (let i = 0; i < Math.min(items.length, 60); i++) {
      const it = items[i];
      if (geocodeCache.has(it.url)) continue;
      // Use a destination in this area as lat/lng hint
      const cityWithThisArea = [...areaResolved.entries()].find(([_, v]) => v.areaName === areaName);
      const dest = cityWithThisArea ? cityGroups.get(cityWithThisArea[0])[0] : { lat: 35.0, lng: 138.5 };
      const geo = await googlePlacesGeocode(it.name, dest.lat, dest.lng);
      if (geo) geocodeCache.set(it.url, geo);
      await sleep(150);
    }
    console.log(`[geocode] ${areaName.padEnd(28)} -> ${[...geocodeCache.values()].length} cumulative geocoded`);
  }

  // Now compute per-destination top 3 within 1km + area top 1
  const results = [];
  for (const dest of destinations) {
    const cityInfo = areaResolved.get(dest.city || "(no-city)");
    const areaName = cityInfo?.areaName;
    const items = searchCache.get(areaName) || [];

    // Filter out excluded names
    const filtered = items.filter((it) => !excludedNames.has(norm(it.name)));

    // 1km top 3
    const within1km = [];
    for (const it of filtered) {
      const geo = geocodeCache.get(it.url);
      if (!geo) continue;
      const dist = Math.round(haversine(dest.lat, dest.lng, geo.lat, geo.lng));
      if (dist <= 1000) within1km.push({ ...it, distance_m: dist, geo });
    }
    within1km.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    const top3_within = within1km.slice(0, 3);

    // Area top 1 (regardless of distance) — first in filtered list
    const areaTop1 = filtered[0] || null;

    results.push({
      destination: { name: dest.name, lat: dest.lat, lng: dest.lng, city: dest.city, section: dest.section, addr: dest.addr },
      area: { city: dest.city, areaName },
      top3_within_1km: top3_within.map((r) => ({
        name: r.name, rating: r.rating, review_count: r.review_count,
        url: r.url, area_label: r.area, genres: r.genres,
        distance_m: r.distance_m,
      })),
      area_top1: areaTop1 ? {
        name: areaTop1.name, rating: areaTop1.rating, review_count: areaTop1.review_count,
        url: areaTop1.url, area_label: areaTop1.area, genres: areaTop1.genres,
      } : null,
    });
  }

  const out = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-recommendations.json");
  fs.writeFileSync(out, JSON.stringify({ results, area_search_counts: [...searchCache.entries()].map(([k, v]) => [k, v.length]), geocode_count: geocodeCache.size }, null, 2), "utf8");

  // Console summary
  console.log("\n========== RESULTS ==========\n");
  for (const r of results) {
    console.log(`\n📍 ${r.destination.section} | ${r.destination.name}  (city=${r.area.city}, area=${r.area.areaName})`);
    console.log(`  Area top 1: ${r.area_top1 ? `${r.area_top1.name} ★${r.area_top1.rating} (${r.area_top1.review_count}r) - ${r.area_top1.url}` : "(none found)"}`);
    if (r.top3_within_1km.length === 0) {
      console.log(`  1km top 3: (none within 1km)`);
    } else {
      r.top3_within_1km.forEach((t, i) => {
        console.log(`  1km #${i + 1}: ${t.name} ★${t.rating} (${t.review_count}r) [${t.distance_m}m] - ${t.url}`);
      });
    }
  }

  console.log(`\nWrote ${out}`);
  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
