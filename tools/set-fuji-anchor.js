// Set 후지 (Japanese Cuisine Fuji) to 18:00-20:00 anchor on Day 1
// + final audit dump

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClient() {
  const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
  const pending = new Map(); let nextId = 1; let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString("utf8"); let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); } } catch {}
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

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "fuji-anchor", version: "1" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  console.log("== Set 후지 (Japanese Cuisine FUJI) to 18:00-20:00 on Day 1 ==");
  // 후지 might match multiple; use Day filter just to be safe.
  const candidates = [
    { place: "후지 on May 21", note: undefined },
    { place: "Japanese Cuisine FUJI", note: undefined },
    { place: "Japanese Cuisine FUJI on May 21", note: undefined },
    { place: "후지", note: undefined },
  ];
  let success = false;
  for (const c of candidates) {
    const r = await cli.call("wanderlog_annotate_place", {
      trip_key: TRIP_KEY, place: c.place, start_time: "18:00", end_time: "20:00"
    });
    console.log(`  annotate "${c.place}" -> ${r.slice(0, 200).replace(/\n/g, " ")}`);
    if (/Updated/.test(r) && !/error/i.test(r)) { success = true; break; }
    await sleep(1200);
  }
  console.log(success ? "  -> OK" : "  -> FAIL");

  await sleep(2500);

  console.log("\n== Final trip dump ==");
  const t = await cli.call("wanderlog_get_trip", { trip_key: TRIP_KEY, response_format: "detailed" });
  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "trip-after-changes.txt"), t, "utf8");
  console.log(`  wrote dump (${t.length} chars)`);

  // Audit signals
  const TABELOG_HITS = (t.match(/🍣/g) || []).length;
  const KM_TOP3_HITS = (t.match(/🥢/g) || []).length;
  console.log(`  Tabelog 🍣 occurrences: ${TABELOG_HITS}`);
  console.log(`  1km Top3 🥢 occurrences: ${KM_TOP3_HITS}`);

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
