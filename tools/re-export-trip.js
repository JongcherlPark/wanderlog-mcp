// Re-export the trip after mapcode changes are applied.
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClient(cmd, args, env) {
  const proc = spawn(cmd, args, { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...(env || {}) } });
  const pending = new Map();
  let nextId = 1;
  let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id && pending.has(msg.id)) { const { resolve } = pending.get(msg.id); pending.delete(msg.id); resolve(msg); }
      } catch {}
    }
  });
  proc.stderr.on("data", (d) => process.stderr.write(`[mcp] ${d}`));
  function send(method, params) {
    const id = nextId++;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)); } }, 60000);
    });
  }
  function close() { try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} }, 2000); }
  return { send, close };
}

(async () => {
  const cli = makeClient("npx", ["-y", "wanderlog-mcp"], { WANDERLOG_COOKIE: COOKIE });
  await sleep(3000);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "export", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(500);

  const resp = await cli.send("tools/call", { name: "wanderlog_get_trip", arguments: { trip_key: TRIP_KEY, response_format: "detailed" } });
  const text = resp.result?.content?.[0]?.text || "";
  const mdPath = path.join(os.homedir(), "wanderlog-trips", "shizuoka-2026-05-21.md");
  const jsonPath = path.join(os.homedir(), "wanderlog-trips", "shizuoka-2026-05-21.json");
  fs.writeFileSync(mdPath, text, "utf8");
  fs.writeFileSync(jsonPath, JSON.stringify({ trip_key: TRIP_KEY, fetched_at: new Date().toISOString(), raw_mcp_response: resp.result, text }, null, 2), "utf8");
  console.log(`Wrote ${mdPath} (${fs.statSync(mdPath).size} bytes)`);
  console.log(`Wrote ${jsonPath} (${fs.statSync(jsonPath).size} bytes)`);
  cli.close();
  setTimeout(() => process.exit(0), 1500);
})();
