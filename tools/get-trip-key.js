const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
let buf = ""; const pending = new Map(); let nextId = 1;
proc.stdout.on("data", (d) => {
  buf += d.toString("utf8");
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    try { const msg = JSON.parse(line); if (msg.id && pending.has(msg.id)) { const { resolve } = pending.get(msg.id); pending.delete(msg.id); resolve(msg); } } catch {}
  }
});
proc.stderr.on("data", () => {});
function send(method, params) {
  const id = nextId++;
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return new Promise((res, rej) => { pending.set(id, { resolve: res, reject: rej }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 30000); });
}
(async () => {
  await new Promise((r) => setTimeout(r, 3500));
  await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "key-finder", version: "1.0" } });
  send("notifications/initialized", {}).catch(() => {});
  await new Promise((r) => setTimeout(r, 500));
  const r = await send("tools/call", { name: "wanderlog_list_trips", arguments: { response_format: "detailed" } });
  console.log(r.result?.content?.[0]?.text || JSON.stringify(r));
  proc.stdin.end();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error(e); process.exit(1); });
