// Probe gurume MCP: tools/list + area_suggestions structure + search with different params
const { initClient } = require("../wanderlog-setup/gurume-client");

(async () => {
  const cli = await initClient();

  console.log("== tools/list ==");
  const tools = await cli.send("tools/list", {});
  for (const t of tools.result?.tools || []) {
    console.log(`\n[TOOL] ${t.name}`);
    console.log(`  desc: ${(t.description || "").slice(0, 200)}`);
    console.log(`  schema: ${JSON.stringify(t.inputSchema || {}, null, 2).slice(0, 600)}`);
  }

  console.log("\n== area_suggestions for 熱海 (full first item) ==");
  const r1 = await cli.call("tabelog_get_area_suggestions", { query: "熱海市" });
  console.log(JSON.stringify(r1.items?.[0] || r1, null, 2).slice(0, 1500));
  console.log("\n  all names:");
  (r1.items || []).forEach((it, i) => console.log(`    [${i}] ${it.datatype || "?"} | ${it.name} | url=${it.url || ""} | code=${it.code || it.id || ""}`));

  console.log("\n== search variations ==");
  const variations = [
    { area: "熱海市" },
    { area: "熱海" },
    { area: "熱海駅" },
    { area: "熱海市(静岡県)" },
    { keyword: "", area: "熱海市", sort: "ranking", limit: 5 },
  ];
  for (const v of variations) {
    try {
      const r = await cli.call("tabelog_search_restaurants", { sort: "ranking", limit: 5, ...v });
      const items = r.items || [];
      console.log(`\n  variation ${JSON.stringify(v)}:`);
      console.log(`    count=${items.length}  top=${items[0]?.name || ""} ★${items[0]?.rating || ""} url=${items[0]?.url || ""}`);
      items.slice(0, 5).forEach((it) => console.log(`      - ${it.name} ★${it.rating} | ${it.area || ""} | ${it.url}`));
    } catch (e) {
      console.log(`  variation ${JSON.stringify(v)} ERR ${e.message}`);
    }
  }

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
