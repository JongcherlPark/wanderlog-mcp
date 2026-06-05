// Direct ShareDB op to clean ⏱/⏰ noise + add enrichment to day-section places.
//
// Args:
//   --dry-run               : do not submit, just print what would change
//   --only "<place-name>"   : only operate on a single place
//
// Behavior:
//   - Strip ⏱ ... lines and ⏰ HH:mm-HH:mm ... lines from every day-section
//     place's text (food/hotel included).
//   - For non-food + non-hotel day places (21 targets), prepend a full
//     enrichment block: 🍣 Tabelog Top1 / 🥢 1km Top3 / 🅿 parking list / 🚗 MAPCODE.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "..");
const MCP_DIST = pathToFileURL(join(REPO_ROOT, "dist")).href + "/";
const { ShareDBPool } = await import(`${MCP_DIST}transport/sharedb.js`);
const { loadConfig } = await import(`${MCP_DIST}config.js`);

const DATA_DIR = process.env.WANDERLOG_DATA_DIR || join(__dirname, "data");
const TRIP_KEY = process.env.WANDERLOG_TRIP_KEY || "kfzzyodvcbxfoonk";

const ARGS = process.argv.slice(2);
const DRY = ARGS.includes("--dry-run");
const onlyIdx = ARGS.indexOf("--only");
const ONLY_NAME = onlyIdx >= 0 ? ARGS[onlyIdx + 1] : null;

// ---------------- Load enrichment data ----------------
function loadJson(p) { return JSON.parse(readFileSync(p, "utf8")); }

const baseDir = DATA_DIR;
const tabelogData = loadJson(join(baseDir, "day-section.tabelog-recommendations.json")).results;
const parkingData = loadJson(join(baseDir, "day-section.parking.json"));
const mapcodeData = loadJson(join(baseDir, "day-section.mapcodes.json"));
const targets = loadJson(join(baseDir, "enrichment-targets.json"));

const enrichByName = new Map();
for (const r of tabelogData) {
  enrichByName.set(r.destination.name, { tabelog: r });
}
for (const p of parkingData) {
  const e = enrichByName.get(p.name) || {};
  e.parking = p.parkings || [];
  enrichByName.set(p.name, e);
}
for (const m of mapcodeData) {
  const e = enrichByName.get(m.name) || {};
  e.mapcode = m.mapcode;
  enrichByName.set(m.name, e);
}

// ---------------- Build new note ----------------
function buildEnrichmentBlock(name) {
  const e = enrichByName.get(name);
  if (!e) return "";
  const L = [];
  const tb = e.tabelog;
  if (tb?.area_top1) {
    const t = tb.area_top1;
    L.push(`🍣 ${tb.area.areaName} Top1: ${t.name} ★${t.rating}${t.review_count ? ` (${t.review_count}r)` : ""} — ${t.url}`);
  }
  if (tb?.top3_within_1km?.length) {
    L.push(`🥢 1km Top3 (Tabelog 평점):`);
    tb.top3_within_1km.forEach((t, i) => {
      L.push(`  ${i + 1}) ${t.name} ★${t.rating}${t.review_count ? ` (${t.review_count}r)` : ""} [${t.distance_m}m] — ${t.url}`);
    });
  }
  if (e.parking?.length) {
    L.push(`🅿 주차장 (1.5km, 거리순):`);
    e.parking.slice(0, 5).forEach((p, i) => {
      L.push(`  ${i + 1}) ${p.name} (${p.distance_m}m, MC:${p.mapcode || "?"})`);
    });
  } else if (e.parking) {
    L.push(`🅿 1.5km 내 등록 주차장 없음 — 현장 안내 따르기`);
  }
  if (e.mapcode) L.push(`🚗 MAPCODE: ${e.mapcode}`);
  return L.length ? L.join("\n") + "\n" : "";
}

// ---------------- Clean text ----------------
function cleanText(t) {
  if (!t) return "";
  let s = t;
  // Remove ⏱ lines (auto-generated transit info)
  s = s.replace(/⏱ [^\n]*\n?/g, "");
  // Remove ⏰ HH:mm-HH:mm lines (auto-generated time markers)
  s = s.replace(/⏰ \d{2}:\d{2}[-–]\d{2}:\d{2}[^\n]*\n?/g, "");
  // Collapse 3+ blank lines
  s = s.replace(/\n{3,}/g, "\n\n");
  // Trim leading blank lines
  s = s.replace(/^\n+/, "");
  return s;
}

// ---------------- Food / hotel detection ----------------
const FOOD_TYPE = new Set([
  "restaurant", "food", "cafe", "coffee_shop", "meal_takeaway", "meal_delivery", "bakery",
  "japanese_restaurant", "fine_dining_restaurant", "kyoto_cuisine_restaurant",
  "seafood_restaurant", "ramen_restaurant", "japanese_izakaya_restaurant", "japanese_authentic_restaurant",
  "family_restaurant", "western_restaurant", "chinese_restaurant", "soba_noodle_shop", "yakiniku_restaurant",
  "food_court", "seafood_market", "japanese_sweets_restaurant",
]);
const HOTEL_TYPE = new Set(["hotel", "lodging", "resort_hotel", "japanese_inns", "ryokan"]);

function isFood(place) {
  const t = (place.types || []).map(x => x.toLowerCase());
  if (t.some(x => FOOD_TYPE.has(x))) return true;
  return /(restaurant|식당|cafe|coffee|bakery|izakaya|이자카야|찻집|커피)/i.test(place.name || "");
}
function isHotel(place) {
  const t = (place.types || []).map(x => x.toLowerCase());
  if (t.some(x => HOTEL_TYPE.has(x))) return true;
  return /(호텔|hotel|료칸|ryokan|resort|민박|온천여관)/i.test(place.name || "");
}

// ---------------- Main ----------------
const cfg = loadConfig({
  ...process.env,
  WANDERLOG_COOKIE: JSON.parse(readFileSync(join(homedir(), ".cursor", "mcp.json"), "utf8"))
    .mcpServers.wanderlog.env.WANDERLOG_COOKIE,
});

const pool = new ShareDBPool(cfg);
const client = pool.get(TRIP_KEY);

console.log(`[connect] subscribing to trip ${TRIP_KEY}...`);
await client.subscribe();
const trip = client.currentSnapshot;
console.log(`[connect] subscribed. trip="${trip.title}"  sections=${trip.itinerary.sections.length}  v=${client.version}`);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Build update list
const updates = [];
for (let sIdx = 0; sIdx < trip.itinerary.sections.length; sIdx++) {
  const s = trip.itinerary.sections[sIdx];
  if (s.heading) continue; // skip non-day sections
  for (let bIdx = 0; bIdx < (s.blocks || []).length; bIdx++) {
    const b = s.blocks[bIdx];
    if (b.type !== "place" || !b.place) continue;
    const name = b.place.name;
    if (ONLY_NAME && name !== ONLY_NAME) continue;

    const oldText = (b.text?.ops || []).map(o => typeof o.insert === "string" ? o.insert : "").join("");
    const cleaned = cleanText(oldText);
    const food = isFood(b.place);
    const hotel = isHotel(b.place);
    let newText;
    if (!food && !hotel) {
      const enrich = buildEnrichmentBlock(name);
      if (enrich) {
        newText = enrich + (cleaned ? "\n" + cleaned : "\n");
      } else {
        newText = cleaned;
      }
    } else {
      newText = cleaned;
    }
    // Wanderlog always keeps a trailing \n
    if (!newText.endsWith("\n")) newText += "\n";
    if (newText === oldText) {
      continue;
    }
    updates.push({
      sIdx, bIdx, name,
      kind: food ? "food" : hotel ? "hotel" : "enrich",
      oldText, newText,
    });
  }
}

console.log(`\n[plan] ${updates.length} blocks to update`);
for (const u of updates) {
  const oldPreview = u.oldText.replace(/\n/g, " ↵ ").slice(0, 60);
  const newPreview = u.newText.replace(/\n/g, " ↵ ").slice(0, 80);
  console.log(`  [${u.kind.padEnd(6)}] ${u.name.padEnd(40)} | OLD ${u.oldText.length}c "${oldPreview}" -> NEW ${u.newText.length}c "${newPreview}"`);
}

if (DRY) {
  console.log("\n[dry-run] no submits");
  client.close();
  process.exit(0);
}

// Submit one at a time, sequentially
let okCount = 0, errCount = 0;
for (const u of updates) {
  const ops = [];
  if (u.oldText.length > 0) ops.push({ delete: u.oldText.length });
  if (u.newText.length > 0) ops.push({ insert: u.newText });
  const op = {
    p: ["itinerary", "sections", u.sIdx, "blocks", u.bIdx, "text"],
    t: "rich-text",
    o: ops,
  };
  try {
    await client.submit([op]);
    okCount++;
    console.log(`  OK   ${u.name}`);
  } catch (e) {
    errCount++;
    console.log(`  ERR  ${u.name}  -> ${e.message}`);
  }
  await sleep(1500);
}

console.log(`\n[done] ${okCount} ok / ${errCount} err`);
client.close();
process.exit(0);
