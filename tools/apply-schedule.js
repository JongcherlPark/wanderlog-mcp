// Apply the computed schedule to Wanderlog:
//   1. Remove the 2 redundant places (Day 1 Gotemba, Day 3 슈젠지)
//   2. annotate_place(start_time, end_time) for every day-section block
// Handles ambiguous-match ("Multiple places match") by retrying with
// 1st/2nd ordinal + "day N" hints.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";

const sched = JSON.parse(fs.readFileSync(
  path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.schedule.json"),
  "utf8"
));

const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

function makeClient() {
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
        if (msg.id && pending.has(msg.id)) { const { resolve } = pending.get(msg.id); pending.delete(msg.id); resolve(msg); }
      } catch {}
    }
  });
  proc.stderr.on("data", () => {});
  function send(method, params) {
    const id = nextId++;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return new Promise((res, rej) => {
      pending.set(id, { resolve: res, reject: rej });
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 60000);
    });
  }
  async function call(name, args) {
    const resp = await send("tools/call", { name, arguments: args });
    const txt = resp.result?.content?.[0]?.text || JSON.stringify(resp.result || resp.error || {});
    return { text: txt, error: resp.error };
  }
  function close() { try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} }, 1500); }
  return { send, call, close };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function annotateWithRetry(cli, baseName, args) {
  // Strategy: try the exact name, then add "in day N", then prefixed ordinals.
  const dayHint = args._day_hint ? ` in day ${args._day_hint}` : "";
  const candidates = [
    baseName,
    baseName + dayHint,
    `1st ${baseName}${dayHint}`,
    `2nd ${baseName}${dayHint}`,
    `last ${baseName}${dayHint}`,
  ];
  const payload = { ...args };
  delete payload._day_hint;
  for (const ref of candidates) {
    const r = await cli.call("wanderlog_annotate_place", { ...payload, place: ref });
    const t = (r.text || "").toLowerCase();
    if (t.includes("multiple places match") || t.includes("multiple matches") || t.includes("ambiguous")) {
      continue;
    }
    if (t.includes("no place") || t.includes("not found")) {
      continue;
    }
    return { ok: true, ref, text: r.text };
  }
  return { ok: false, text: "(all ambiguous or not found)" };
}

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "schedule-applier", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  const results = { removed: [], annotated: [], failed: [] };

  // ---- Step 1: Remove (Day 1 Gotemba, Day 3 슈젠지) ----
  const REMOVE = [
    { day: 1, refs: ["Day 1 Gotemba Premium Outlets", "Gotemba Premium Outlets in day 1", "1st Gotemba Premium Outlets"] },
    { day: 3, refs: ["Day 3 슈젠지", "슈젠지 in day 3", "Shuzenji in day 3"] },
  ];
  for (const r of REMOVE) {
    let ok = false; let lastTxt = "";
    for (const ref of r.refs) {
      const resp = await cli.call("wanderlog_remove_place", { trip_key: TRIP_KEY, place_ref: ref });
      lastTxt = resp.text;
      const t = (resp.text || "").toLowerCase();
      if (!t.includes("multiple") && !t.includes("ambiguous") && !t.includes("not found") && !t.includes("no place")) {
        ok = true;
        console.log(`✅ REMOVED day ${r.day}: "${ref}" -> ${(resp.text || "").slice(0, 80)}`);
        results.removed.push({ day: r.day, ref, text: resp.text });
        break;
      }
      await sleep(1500);
    }
    if (!ok) {
      console.log(`❌ FAIL to remove day ${r.day}: ${lastTxt.slice(0, 200)}`);
      results.removed.push({ day: r.day, failed: true, text: lastTxt });
    }
    await sleep(2500);
  }

  // ---- Step 2: Annotate every day-section place with start/end ----
  for (const day of sched.days) {
    console.log(`\n--- Day ${day.day_num} ---`);
    for (const it of day.items) {
      if (it.kind === "removed" || it.kind === "prelude" || it.kind === "checkout") continue;

      const note_extra = it.travel_from_prev_min
        ? `⏱ 이전→여기 이동 ${it.travel_from_prev_min}분 (+여유 ${it.travel_buffer_min}분, ${it.travel_km}km) · 체류 ${it.stay_min}분${it.hours_warning ? ` · ⚠️ ${it.hours_warning}` : ""}`
        : `체류 ${it.stay_min}분${it.hours_warning ? ` · ⚠️ ${it.hours_warning}` : ""}`;

      const args = {
        trip_key: TRIP_KEY,
        start_time: it.arrive.split("+")[0],
        end_time: it.depart.split("+")[0],
        note: note_extra + "\n",   // prepended (Pitfall #15)
        _day_hint: day.day_num,
      };

      const r = await annotateWithRetry(cli, it.name, args);
      if (r.ok) {
        console.log(`  ✅ ${it.arrive}-${it.depart}  ${it.name}  (ref: "${r.ref}")`);
        results.annotated.push({ day: day.day_num, name: it.name, arrive: it.arrive, depart: it.depart, ref: r.ref });
      } else {
        console.log(`  ❌ ${it.name} -> ${r.text.slice(0, 100)}`);
        results.failed.push({ day: day.day_num, name: it.name, arrive: it.arrive, depart: it.depart, text: r.text });
      }
      await sleep(2300); // ShareDB race guard
    }
  }

  // Summary
  console.log(`\n========== SUMMARY ==========`);
  console.log(`REMOVED   : ${results.removed.filter((r) => !r.failed).length} / ${results.removed.length}`);
  console.log(`ANNOTATED : ${results.annotated.length}`);
  console.log(`FAILED    : ${results.failed.length}`);
  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.schedule-apply.json"), JSON.stringify(results, null, 2), "utf8");
  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
