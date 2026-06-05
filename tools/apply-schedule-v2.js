// apply-schedule v2:
//   - Only set start_time / end_time (no note to avoid prepend duplication)
//   - Skip Day 1 후지 (already anchor 18:00-20:00)
//   - Skip Day 4 entirely (user wants schedule unchanged for ropeway hold)
//   - Restore 쇼핑 Gotemba (lost earlier) via wanderlog_add_place
//   - Use day filter "on YYYY-MM-DD" form (verified working)

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const sched = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.schedule.json"), "utf8"));
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClient() {
  const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
  const pending = new Map(); let nextId = 1; let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString("utf8"); let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); } } catch {}
    }
  });
  proc.stderr.on("data", () => {});
  function send(method, params) {
    const id = nextId++;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return new Promise((res, rej) => { pending.set(id, { resolve: res, reject: rej }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("timeout")); } }, 60000); });
  }
  async function call(name, args) {
    const resp = await send("tools/call", { name, arguments: args });
    return resp.result?.content?.[0]?.text || JSON.stringify(resp.result || resp.error || {});
  }
  function close() { try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} }, 1500); }
  return { send, call, close };
}

function ok(text) {
  if (!text) return false;
  const t = text.toLowerCase();
  if (t.includes("not found")) return false;
  if (t.includes("multiple")) return false;
  if (t.includes("ambiguous")) return false;
  if (t.includes("invalid")) return false;
  if (t.includes("error")) return false;
  return /(updated|added|removed|set|annotated)/i.test(text);
}

const DAY_DATE = ["2026-05-21", "2026-05-22", "2026-05-23", "2026-05-24"];

async function annotateWithRetry(cli, name, dayIdx, start, end) {
  const date = DAY_DATE[dayIdx];
  const candidates = [
    `${name} on ${date}`,
    name,
    `1st ${name} on ${date}`,
    `2nd ${name} on ${date}`,
    `last ${name} on ${date}`,
  ];
  for (const ref of candidates) {
    const r = await cli.call("wanderlog_annotate_place", {
      trip_key: TRIP_KEY, place: ref, start_time: start, end_time: end,
    });
    if (ok(r)) return { ok: true, ref, response: r.slice(0, 180) };
    await sleep(900);
  }
  return { ok: false, response: "(all attempts failed)" };
}

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "schedule-applier-v2", version: "2" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  const results = { annotated: [], failed: [], gotemba_restore: null };

  // 1) Restore Shopping Gotemba (Places to visit, no day/time)
  console.log("== Restoring Gotemba Premium Outlets to Places to visit (쇼핑 손실분 복구) ==");
  const restore = await cli.call("wanderlog_add_place", {
    trip_key: TRIP_KEY,
    place: "Gotemba Premium Outlets",
    note: "🛍 쇼핑 카테고리 보충 — 이전 작업 중 잘못 제거되어 Places to visit로 복구. Day 4 일정에는 별도 entry 있음.",
  });
  console.log(`  ${restore.slice(0, 200).replace(/\n/g, " ")}`);
  results.gotemba_restore = restore.slice(0, 300);
  await sleep(2500);

  // Mapping of names to skip (Day 1 후지 already anchored)
  const SKIP = new Set(["후지"]);

  // 2) Day-by-day annotate
  for (let d = 0; d < sched.days.length; d++) {
    if (d === 3) {
      console.log(`\n== Day ${d + 1} (${DAY_DATE[d]}) - SKIP per user request (로프웨이 보류) ==`);
      continue;
    }
    const day = sched.days[d];
    console.log(`\n== Day ${day.day_num} (${day.date}) ==`);
    for (const it of day.items) {
      if (it.kind !== "place" && it.kind !== "anchor") continue;
      if (SKIP.has(it.name)) {
        console.log(`  ⏭  ${it.name} (skip - already anchored)`);
        continue;
      }
      // Overnight times like "00:10" are valid HH:mm.
      const r = await annotateWithRetry(cli, it.name, d, it.arrive, it.depart);
      if (r.ok) {
        console.log(`  ✅ ${it.arrive}-${it.depart}  ${it.name}  (ref: "${r.ref}")`);
        results.annotated.push({ day: day.day_num, name: it.name, arrive: it.arrive, depart: it.depart, ref: r.ref });
      } else {
        console.log(`  ❌ ${it.name} -> ${r.response.slice(0, 120)}`);
        results.failed.push({ day: day.day_num, name: it.name, arrive: it.arrive, depart: it.depart });
      }
      await sleep(2200);
    }
  }

  console.log(`\n========== SUMMARY ==========`);
  console.log(`ANNOTATED : ${results.annotated.length}`);
  console.log(`FAILED    : ${results.failed.length}`);
  console.log(`GOTEMBA RESTORE: ${results.gotemba_restore?.slice(0, 100)}`);
  fs.writeFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "schedule-apply-v2.json"), JSON.stringify(results, null, 2), "utf8");
  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
