// Build inputs for tabelog/parking/mapcode pipelines from the 21 day-section
// enrichment targets (non-food + non-hotel day places).

const fs = require("fs");
const path = require("path");
const os = require("os");

const targets = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "enrichment-targets.json"), "utf8"));

// Kanji city detection
function pickCity(addr, types) {
  if (!addr) return null;
  const wardMatch = addr.match(/([A-Za-zŌōĀāŪūĒē]+)\s+Ward,\s+([A-Za-zŌōĀāŪūĒē]+),/);
  if (wardMatch) return `${wardMatch[2]} ${wardMatch[1]}`;
  const cityMatch = addr.match(/,\s+([A-Za-zŌōĀāŪūĒēĪīŌōŪū\-]+),\s+(Shizuoka|Yamanashi|Kanagawa)\s+\d{3}-\d{4}/);
  if (cityMatch) return cityMatch[1];
  const distMatch = addr.match(/([A-Za-zŌōĀāŪūĒē]+),\s+([A-Za-zŌōĀāŪūĒē]+)\s+District/);
  if (distMatch) return `${distMatch[2]}-gun ${distMatch[1]}`;
  const kanji = addr.match(/([\u4e00-\u9fff]+(?:市|町|村|区))/);
  if (kanji) return kanji[1];
  return null;
}

const destinations = targets.enrichment.map((t) => ({
  name: t.name,
  lat: t.lat,
  lng: t.lng,
  addr: t.addr,
  city: pickCity(t.addr, t.types),
  placeId: t.placeId,
  section: "day-enrichment",
  types: t.types,
}));

// Manual city overrides for tricky cases
const MANUAL_CITY = {
  "후지산 꿈의 대교": "富士市",
  "Fujisanhongusengentaishahonden": "富士宮市",
  "Yokozeki": "富士宮市",
  "Shiraito Falls": "富士宮市",
  "쿠보야마 주판점": "静岡市清水区",
  "Toys Cabin": "静岡市葵区",
  "Surugaya Flagship Store Surugaya Bldg.": "静岡市葵区",
  "시즈오카 하비스퀘어": "静岡市駿河区",
  "Shizuoka Isetan": "静岡市葵区",
  "기노미야 신사": "熱海市",
  "아타미성": "熱海市",
  "Jogasaki Coast": "伊東市",
  "Mt. Omuro": "伊東市",
  "Hakone Shrine": "箱根町",
  "Owakudani": "箱根町",
  "Hakone-Yumoto Station": "箱根町",
  "슈젠지": "伊豆市",
  "Gotemba Premium Outlets": "御殿場市",
  "아라쿠라야마 센겐공원 전망대": "富士吉田",
  "카와구치코 후지산 파노라마 로프웨이": "富士河口湖町",
  "오이시 공원": "富士河口湖町",
};
for (const d of destinations) {
  if (MANUAL_CITY[d.name]) d.city = MANUAL_CITY[d.name];
}

console.log(`Built ${destinations.length} destinations`);
for (const d of destinations) {
  console.log(`  ${d.name.padEnd(42)} (${(d.city || "?").padEnd(8)})  ${d.lat?.toFixed(3)},${d.lng?.toFixed(3)}`);
}

// tabelog-destinations.json  (write to new file so we don't clobber the existing 27)
fs.writeFileSync(
  path.join(os.homedir(), ".cursor", "wanderlog-setup", "day-section.tabelog-destinations.json"),
  JSON.stringify({ destinations, excluded_dining: [] }, null, 2), "utf8"
);

// places-for-mapcode.json
const placesForMc = destinations.map((d) => ({ name: d.name, lat: d.lat, lng: d.lng, section: "day-enrichment" }));
fs.writeFileSync(
  path.join(os.homedir(), ".cursor", "wanderlog-setup", "day-section.places-for-mapcode.json"),
  JSON.stringify(placesForMc, null, 2), "utf8"
);

console.log("wrote day-section.tabelog-destinations.json + day-section.places-for-mapcode.json");
