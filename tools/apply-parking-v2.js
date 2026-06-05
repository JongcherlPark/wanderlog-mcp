// V2 parking update — only for HUGE improvement cases.
// Prepends a "🅿+ 더 가까운 주차장: ..." line so users can see refined options
// while preserving the existing v1 line for context.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const inFile = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.parking-v2.json");
const data = JSON.parse(fs.readFileSync(inFile, "utf8"));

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

function isFailureText(text) {
  if (!text) return false;
  return /not found|error|unauthor|authentication required|multiple places match|no place matching|forbidden|cannot/i.test(text)
    && !/updated /i.test(text);
}

function classify(rec) {
  const v1Min = (rec.current_candidates || []).length ? rec.current_candidates[0].distance_m : null;
  const newCands = (rec.v2?.merged_top || []).filter(c => c.source !== "gplaces_v1" && c.distance_m <= 1500);
  if (newCands.length === 0) return { category: "none", newCands: [] };
  const newMin = newCands[0].distance_m;
  if (v1Min === null || newMin < v1Min * 0.5 || newMin < 200) return { category: "huge", newCands };
  if (newMin < v1Min * 0.8 || newMin < 500) return { category: "big", newCands };
  return { category: "small", newCands };
}

// Override for the unicode-quote name; "1st Iso-no-yu" worked previously
function refFor(rec) {
  if (/Iso-no-yu/.test(rec.name)) return "1st Iso-no-yu";
  return `1st ${rec.name}`;
}

function buildV2Line(rec, newCands) {
  // Show up to 3 of the new closer candidates with mapcode
  const top3 = newCands.slice(0, 3);
  const parts = top3.map((c) => {
    const name = (c.name || "주차장").replace(/\(OSM\)/, "").trim();
    return `${name} (${c.distance_m}m, MC:${c.mapcode || "?"})`;
  });
  return `🅿+ 더 가까운 주차장: ${parts.join(" / ")}`;
}

(async () => {
  // Filter to HUGE-only cases (highest impact, lowest noise)
  const toApply = [];
  for (const rec of data) {
    const { category, newCands } = classify(rec);
    if (category !== "huge") continue;
    const line = buildV2Line(rec, newCands);
    toApply.push({ rec, line });
  }
  console.error(`[v2] applying to ${toApply.length} HUGE-improvement places`);

  console.error("[wl] starting wanderlog-mcp");
  const cli = makeClient("npx", ["-y", "wanderlog-mcp"], { WANDERLOG_COOKIE: COOKIE });
  await sleep(3000);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "parking-apply-v2", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(500);

  const results = [];
  for (let i = 0; i < toApply.length; i++) {
    const { rec, line } = toApply[i];
    const ref = refFor(rec);
    try {
      const resp = await cli.send("tools/call", {
        name: "wanderlog_annotate_place",
        arguments: { trip_key: TRIP_KEY, place: ref, note: line },
      });
      const text = resp.result?.content?.[0]?.text || resp.error?.message || JSON.stringify(resp);
      const failed = resp.result?.isError === true || isFailureText(text);
      console.log(`[${String(i + 1).padStart(2, "0")}/${toApply.length}] ${failed ? "FAIL" : "OK  "} | ${rec.section.padEnd(14)} | ${rec.name.slice(0, 34).padEnd(34)} | ${line.slice(0, 120)}${line.length > 120 ? "…" : ""}${failed ? `\n        resp: ${text.slice(0, 200)}` : ""}`);
      results.push({ name: rec.name, ref, line, applied: !failed, response: text });
    } catch (e) {
      console.log(`[${String(i + 1).padStart(2, "0")}/${toApply.length}] EXC  | ${rec.name} -> ${e.message}`);
      results.push({ name: rec.name, ref, line, applied: false, response: e.message });
    }
    await sleep(2000);
  }
  const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.parking-v2-apply-results.json");
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
  const ok = results.filter((r) => r.applied).length;
  console.log(`\n=== Done: ${ok}/${results.length} applied ===\n${outPath}`);
  cli.close();
  setTimeout(() => process.exit(ok === results.length ? 0 : 1), 1500);
})();
