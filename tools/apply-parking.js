// Apply parking-info line to every place's note via wanderlog_annotate_place.
// Prepends a new line:
//   - Hotels w/ self-parking amenity:  🅿 자체 주차장: Free parking
//   - Hotels w/o info:                 🅿 주차 정보 불명 — 호텔에 직접 확인
//   - Nearby (n>=1):                   🅿 인근: <name1> (<m>m, MC:<code>) / <name2> ... / <name3> ...
//   - Nearby 0건:                     🅿 인근 등록 주차장 없음 — 현장 안내 따르기

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const inFile = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.parking.json");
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

function buildParkingLine(rec) {
  if (rec.mode === "self") {
    if (rec.self_parking && rec.self_parking.length > 0) {
      return `🅿 자체 주차장: ${rec.self_parking.join(", ")}`;
    }
    return `🅿 주차 정보 불명 — 호텔에 직접 확인`;
  }
  if (rec.error) return `🅿 인근 검색 실패 (${rec.error.slice(0, 40)})`;
  const tops = (rec.nearby || []);
  if (tops.length === 0) return `🅿 인근 등록 주차장 없음 — 현장 안내 따르기`;
  return `🅿 인근: ${tops.map((c) => `${c.name} (${c.distance_m}m, MC:${c.mapcode || "?"})`).join(" / ")}`;
}

(async () => {
  console.error("[wl] starting wanderlog-mcp");
  const cli = makeClient("npx", ["-y", "wanderlog-mcp"], { WANDERLOG_COOKIE: COOKIE });
  await sleep(3000);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "parking-apply", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(500);

  const results = [];
  for (let i = 0; i < data.length; i++) {
    const rec = data[i];
    const ref = `1st ${rec.name}`;
    const line = buildParkingLine(rec);
    try {
      const resp = await cli.send("tools/call", {
        name: "wanderlog_annotate_place",
        arguments: { trip_key: TRIP_KEY, place: ref, note: line },
      });
      const text = resp.result?.content?.[0]?.text || resp.error?.message || JSON.stringify(resp);
      const failed = resp.result?.isError === true || isFailureText(text);
      console.log(`[${String(i + 1).padStart(2, "0")}/40] ${failed ? "FAIL" : "OK"} | ${rec.section.padEnd(14)} | ${rec.name.slice(0, 36).padEnd(36)} | ${line.slice(0, 100)}${line.length > 100 ? "…" : ""}${failed ? `\n        resp: ${text.slice(0, 200)}` : ""}`);
      results.push({ name: rec.name, ref, line, applied: !failed, response: text });
    } catch (e) {
      console.log(`[${String(i + 1).padStart(2, "0")}/40] EXC  | ${rec.name} -> ${e.message}`);
      results.push({ name: rec.name, ref, line, applied: false, response: e.message });
    }
    await sleep(2000);
  }
  const outPath = path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.parking-apply-results.json");
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
  const ok = results.filter((r) => r.applied).length;
  console.log(`\n=== Done: ${ok}/${results.length} applied ===\n${outPath}`);
  cli.close();
  setTimeout(() => process.exit(ok === results.length ? 0 : 1), 1500);
})();
