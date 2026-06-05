// v2: use the correct parameter name `place_ref` for remove operations,
// and use the documented day filter form ("on May 21").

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
    buf += d.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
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

function ok(text) {
  if (!text) return false;
  const t = text.toLowerCase();
  if (t.includes("not found")) return false;
  if (t.includes("multiple")) return false;
  if (t.includes("invalid")) return false;
  if (t.includes("error")) return false;
  return /(removed|updated|added|deleted|annotated)/i.test(text);
}

async function tryRemove(cli, candidates) {
  for (const q of candidates) {
    const r = await cli.call("wanderlog_remove_place", { trip_key: TRIP_KEY, place_ref: q });
    console.log(`    remove place_ref="${q}" -> ${r.slice(0, 160).replace(/\n/g, " ")}`);
    if (ok(r)) return { success: true, query: q, response: r.slice(0, 240) };
    await sleep(1200);
  }
  return { success: false };
}

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "patcher", version: "2" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  const results = [];

  console.log("== 1) Remove Day 1 Shizuoka Isetan ==");
  results.push({ task: "remove Day1 Isetan", ...(await tryRemove(cli, [
    "Shizuoka Isetan on May 21",
    "Shizuoka Isetan on day 1",
    "1st Shizuoka Isetan",
    "Shizuoka Isetan thursday",
  ])) });
  await sleep(2200);

  console.log("\n== 2) Remove Day 1 Gotemba Premium Outlets ==");
  results.push({ task: "remove Day1 Gotemba", ...(await tryRemove(cli, [
    "Gotemba Premium Outlets on May 21",
    "Gotemba Premium Outlets on day 1",
    "1st Gotemba Premium Outlets",
  ])) });
  await sleep(2200);

  console.log("\n== 3) Remove Day 3 Hakone Sightseeing Cruise ==");
  results.push({ task: "remove Day3 Cruise", ...(await tryRemove(cli, [
    "Hakone Sightseeing Cruise Motohakone-ko Pier",
    "Hakone Sightseeing Cruise",
    "Hakone Cruise",
  ])) });
  await sleep(2200);

  fs.writeFileSync(
    path.join(os.homedir(), ".cursor", "wanderlog-setup", "itinerary-changes-v2-results.json"),
    JSON.stringify({ trip_key: TRIP_KEY, results }, null, 2), "utf8"
  );
  console.log("\n== Summary ==");
  for (const r of results) console.log(`  ${r.success ? "OK" : "FAIL"} - ${r.task} (via "${r.query || "?"}")`);

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
