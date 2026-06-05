const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8")).mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
const pending = new Map(); let nextId = 1; let buf = "";
proc.stdout.on("data", (d) => { buf += d.toString("utf8"); let nl; while ((nl = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!line) continue; try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); } } catch {} } });
proc.stderr.on("data", () => {});
function send(method, params) { const id = nextId++; proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); return new Promise((res, rej) => { pending.set(id, { resolve: res, reject: rej }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 30000); }); }
(async () => {
  await sleep(3500);
  await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  send("notifications/initialized", {}).catch(() => {});
  await sleep(700);
  const list = await send("tools/list", {});
  for (const t of list.result.tools) {
    if (/remove|annotate|add_place|search_places/.test(t.name)) {
      console.log(`\n=== ${t.name} ===`);
      console.log("desc:", (t.description || "").slice(0, 200));
      console.log("schema:", JSON.stringify(t.inputSchema, null, 2));
    }
  }
  try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} process.exit(0); }, 1000);
})().catch((e) => { console.error(e); process.exit(1); });
