// Audit: fetch the actual trip from wanderlog and check whether previous work
// (tabelog/parking/mapcode notes) was applied. Also locate 파르코 PARCO.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

function makeClient() {
  const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
  let buf = ""; const pending = new Map(); let nextId = 1;
  proc.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { const { resolve } = pending.get(m.id); pending.delete(m.id); resolve(m); } } catch {}
    }
  });
  proc.stderr.on("data", () => {});
  function send(method, params) {
    const id = nextId++;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return new Promise((res, rej) => { pending.set(id, { resolve: res, reject: rej }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 60000); });
  }
  async function call(name, args) {
    const resp = await send("tools/call", { name, arguments: args });
    return resp.result?.content?.[0]?.text || JSON.stringify(resp.result || resp.error || {});
  }
  function close() { try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} }, 1500); }
  return { send, call, close };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "auditor", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  // Detailed trip dump
  console.log("== wanderlog_get_trip (detailed) ==");
  const t = await cli.call("wanderlog_get_trip", { trip_key: TRIP_KEY, response_format: "detailed" });
  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "current-trip-dump.txt"), t, "utf8");
  console.log(`  wrote dump  (${t.length} chars)`);

  // Audit: look for our previous-work signatures in the dump
  const TABELOG_SIG = ["🍣", "🥢 1km", "Tabelog Top1"];
  const PARKING_SIG = ["🅿", "주차장 0m"];
  const MAPCODE_SIG = ["🚗 MC", "MC:"];

  const sigs = [
    { name: "Tabelog recommendation",   patterns: TABELOG_SIG },
    { name: "Parking enrichment",       patterns: PARKING_SIG },
    { name: "Mapcode enrichment",       patterns: MAPCODE_SIG },
  ];
  for (const s of sigs) {
    const hits = s.patterns.reduce((sum, p) => sum + (t.split(p).length - 1), 0);
    console.log(`  ${s.name.padEnd(28)} -> ${hits} occurrences across signatures: ${s.patterns.join(", ")}`);
  }

  // Search for 파르코 / PARCO
  console.log("\n== Search 'PARCO' in trip ==");
  const psr = await cli.call("wanderlog_search_places", { trip_key: TRIP_KEY, query: "PARCO" });
  console.log(psr.slice(0, 600));
  await sleep(1500);
  console.log("\n== Search '파르코' in trip ==");
  const psr2 = await cli.call("wanderlog_search_places", { trip_key: TRIP_KEY, query: "파르코" });
  console.log(psr2.slice(0, 600));
  await sleep(1500);

  // Also: find what is currently in Day 1 (since user wants to remove Isetan + parco)
  console.log("\n== wanderlog_get_trip (day 1, detailed) ==");
  const d1 = await cli.call("wanderlog_get_trip", { trip_key: TRIP_KEY, day: "day 1", response_format: "detailed" });
  console.log(d1.slice(0, 2500));

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
