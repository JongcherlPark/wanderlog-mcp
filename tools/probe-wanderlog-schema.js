// Probe wanderlog-mcp tools/list to find time-related fields on annotate_place
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const proc = spawn("npx", ["-y", "wanderlog-mcp"], {
  shell: true, stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, WANDERLOG_COOKIE: COOKIE },
});
let buf = ""; const pending = new Map(); let nextId = 1;
proc.stdout.on("data", (d) => {
  buf += d.toString("utf8");
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id && pending.has(msg.id)) {
        const { resolve } = pending.get(msg.id);
        pending.delete(msg.id);
        resolve(msg);
      }
    } catch {}
  }
});
proc.stderr.on("data", () => {});
function send(method, params) {
  const id = nextId++;
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return new Promise((res, rej) => {
    pending.set(id, { resolve: res, reject: rej });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 30000);
  });
}

(async () => {
  await new Promise((r) => setTimeout(r, 3500));
  await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "schema-probe", version: "1.0" } });
  send("notifications/initialized", {}).catch(() => {});
  await new Promise((r) => setTimeout(r, 600));

  const resp = await send("tools/list", {});
  for (const t of resp.result?.tools || []) {
    console.log(`\n[TOOL] ${t.name}`);
    console.log(`  desc: ${(t.description || "").slice(0, 250)}`);
    if (t.inputSchema?.properties) {
      console.log("  fields:");
      for (const [k, v] of Object.entries(t.inputSchema.properties)) {
        console.log(`    - ${k}: ${v.type || v.anyOf?.map((x) => x.type).join("|") || "?"}  (${(v.description || "").slice(0, 80)})`);
      }
    }
  }
  proc.stdin.end();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error(e); process.exit(1); });
