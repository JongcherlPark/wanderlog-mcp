const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8")).mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
const pending = new Map(); let nextId = 1; let buf = "";
proc.stdout.on("data", (d) => { buf += d.toString("utf8"); let nl; while ((nl = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!line) continue; try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); } } catch {} } });
proc.stderr.on("data", () => {});
function send(method, params) { const id = nextId++; proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); return new Promise((res, rej) => { pending.set(id, { resolve: res, reject: rej }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 30000); }); }
async function call(name, args) { const r = await send("tools/call", { name, arguments: args }); return r.result?.content?.[0]?.text || JSON.stringify(r.result || r.error); }
(async () => {
  await sleep(3500);
  await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "a", version: "1" } });
  send("notifications/initialized", {}).catch(() => {});
  await sleep(700);
  const t = await call("wanderlog_get_trip", { trip_key: TRIP_KEY, response_format: "detailed" });
  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "final-trip-dump.txt"), t, "utf8");
  console.log(`wrote ${t.length} chars`);
  console.log("\n=== Tabelog/Parking/Mapcode signal counts ===");
  console.log(`🍣 (tabelog area top1): ${(t.match(/🍣/g) || []).length}`);
  console.log(`🥢 (tabelog 1km top3): ${(t.match(/🥢/g) || []).length}`);
  console.log(`🅿 (parking): ${(t.match(/🅿/g) || []).length}`);
  console.log(`🚗 MC (mapcode): ${(t.match(/🚗 MC|MC:/g) || []).length}`);
  console.log(`🟡 보류 (Day4 ropeway hold): ${(t.match(/🟡 보류/g) || []).length}`);
  try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} process.exit(0); }, 1000);
})().catch((e) => { console.error(e); process.exit(1); });
