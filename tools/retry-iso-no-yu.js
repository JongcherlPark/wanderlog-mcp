// Retry the one failed mapcode: Public Spa on the beach "Iso-no-yu" via substring match.
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const places = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.with-mapcodes.json"), "utf8"));
const target = places.find((p) => p.name.includes("Iso-no-yu"));
if (!target) { console.error("not found"); process.exit(1); }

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
  proc.stderr.on("data", (d) => process.stderr.write(`[mcp-stderr] ${d}`));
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
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "retry", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(500);

  const newNote = target.existing_note
    ? `${target.existing_note}\n🚗 MAPCODE: ${target.mapcode}`
    : `🚗 MAPCODE: ${target.mapcode}`;

  const candidates = [
    "1st Iso-no-yu",
    "Iso-no-yu",
    "1st Public Spa on the beach",
    "Public Spa on the beach",
  ];

  for (const ref of candidates) {
    console.log(`\n>>> trying: "${ref}"`);
    const resp = await cli.send("tools/call", {
      name: "wanderlog_annotate_place",
      arguments: { trip_key: TRIP_KEY, place: ref, note: newNote },
    });
    const t = resp.result?.content?.[0]?.text || JSON.stringify(resp);
    console.log("  ->", t.slice(0, 250));
    if (/^Updated /i.test(t)) {
      console.log("\nSUCCESS with ref:", ref);
      break;
    }
    await sleep(2000);
  }

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})();
