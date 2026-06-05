// Apply mapcodes to every place in shizuoka-2026-05-21.with-mapcodes.json via wanderlog_annotate_place.
// Strategy:
//   - Always reference the place as "1st <name>" so we hit the category section entry,
//     never a duplicate inside a day section.
//   - New note = existing_note + "\n🚗 MAPCODE: <mapcode>" (or just the mapcode if no existing).
//   - 2s sleep between calls to avoid ShareDB race conditions.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const inFile = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.with-mapcodes.json");
const places = JSON.parse(fs.readFileSync(inFile, "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- minimal stdio JSON-RPC MCP client ----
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
        if (msg.id && pending.has(msg.id)) {
          const { resolve } = pending.get(msg.id);
          pending.delete(msg.id);
          resolve(msg);
        }
      } catch {/* ignore non-JSON */}
    }
  });
  proc.stderr.on("data", (d) => process.stderr.write(`[mcp-stderr] ${d}`));
  proc.on("exit", (code) => console.error(`[mcp] exit ${code}`));

  function send(method, params) {
    const id = nextId++;
    const msg = { jsonrpc: "2.0", id, method, params };
    proc.stdin.write(JSON.stringify(msg) + "\n");
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout id=${id} ${method}`)); }
      }, 60000);
    });
  }

  function close() {
    try { proc.stdin.end(); } catch {}
    setTimeout(() => { try { proc.kill(); } catch {} }, 2000);
  }
  return { send, close };
}

function isFailureText(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return /not found|error|unauthor|authentication required|multiple places match|no place matching|forbidden|cannot/i.test(text)
    && !/updated /i.test(text); // Updated <X> means success
}

(async () => {
  console.error("[wl] starting wanderlog-mcp");
  const cli = makeClient("npx", ["-y", "wanderlog-mcp"], { WANDERLOG_COOKIE: COOKIE });
  await sleep(3000);
  await cli.send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "mapcode-apply", version: "1.0" },
  });
  // notifications/initialized
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(500);

  const results = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (!p.mapcode) {
      console.log(`[${String(i + 1).padStart(2, "0")}/40] SKIP (no mapcode): ${p.name}`);
      continue;
    }
    const ref = `1st ${p.name}`;
    const newNote = p.existing_note
      ? `${p.existing_note}\n🚗 MAPCODE: ${p.mapcode}`
      : `🚗 MAPCODE: ${p.mapcode}`;

    try {
      const resp = await cli.send("tools/call", {
        name: "wanderlog_annotate_place",
        arguments: { trip_key: TRIP_KEY, place: ref, note: newNote },
      });
      const text = resp.result?.content?.[0]?.text || resp.error?.message || JSON.stringify(resp);
      const failed = resp.result?.isError === true || isFailureText(text);
      const status = failed ? "FAIL" : "OK";
      console.log(`[${String(i + 1).padStart(2, "0")}/40] ${status} | ${p.section.padEnd(14)} | ${p.name.padEnd(38)} -> ${p.mapcode}${failed ? `  | resp: ${text.slice(0, 120)}` : ""}`);
      results.push({ ...p, applied: !failed, response: text });
    } catch (err) {
      console.log(`[${String(i + 1).padStart(2, "0")}/40] EXC  | ${p.name} -> ${err.message}`);
      results.push({ ...p, applied: false, response: err.message });
    }
    await sleep(2000);
  }

  const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.mapcode-apply-results.json");
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
  const ok = results.filter((r) => r.applied).length;
  console.log(`\n=== Done: ${ok}/${results.length} applied ===\nWrote ${outPath}`);

  cli.close();
  setTimeout(() => process.exit(ok === results.length ? 0 : 1), 1500);
})();
