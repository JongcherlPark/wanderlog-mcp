// Phase 2: apply user-requested itinerary changes
//   - Remove Day 1 Shizuoka Isetan (it now lives in Day 2 09:00 already)
//   - Remove Day 1 Gotemba Premium Outlets (leftover - still in itinerary)
//   - Remove Day 3 Hakone Sightseeing Cruise Motohakone-ko Pier
//   - Day 4 ropeway: annotate "보류" - keep schedule
//   - Retry the Iso-no-yu tabelog annotation that failed due to unicode quote

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClient() {
  const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
  const pending = new Map(); let nextId = 1; let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { const { resolve } = pending.get(m.id); pending.delete(m.id); resolve(m); } } catch {}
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
  if (t.includes("error")) return false;
  return /(removed|updated|added|deleted|annotated)/i.test(text);
}

async function tryRemove(cli, candidates) {
  for (const q of candidates) {
    const r = await cli.call("wanderlog_remove_place", { trip_key: TRIP_KEY, place: q });
    console.log(`    remove "${q}" -> ${r.slice(0, 150).replace(/\n/g, " ")}`);
    if (ok(r)) return { success: true, query: q, response: r };
    await sleep(1200);
  }
  return { success: false };
}

async function tryAnnotate(cli, candidates, args) {
  for (const q of candidates) {
    const r = await cli.call("wanderlog_annotate_place", { trip_key: TRIP_KEY, place: q, ...args });
    console.log(`    annotate "${q}" -> ${r.slice(0, 150).replace(/\n/g, " ")}`);
    if (ok(r)) return { success: true, query: q, response: r };
    await sleep(1200);
  }
  return { success: false };
}

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "itinerary-patcher", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  const results = [];

  // 1) Remove Day 1 Shizuoka Isetan (Day 2 has its own at 09:00 with "몬치치 오픈런" note)
  console.log("== 1) Remove Day 1 Shizuoka Isetan ==");
  results.push({ task: "remove Day1 Isetan", ...(await tryRemove(cli, [
    "Shizuoka Isetan in day 1",
    "Shizuoka Isetan on day 1",
    "Shizuoka Isetan thursday",
    "Shizuoka Isetan May 21",
    "1st Shizuoka Isetan",
  ])) });
  await sleep(2000);

  // 2) Remove Day 1 Gotemba Premium Outlets (Day 4 keeps its own at 10:33)
  console.log("\n== 2) Remove Day 1 Gotemba Premium Outlets ==");
  results.push({ task: "remove Day1 Gotemba", ...(await tryRemove(cli, [
    "Gotemba Premium Outlets in day 1",
    "Gotemba Premium Outlets on day 1",
    "Gotemba Premium Outlets thursday",
    "Gotemba Premium Outlets May 21",
    "1st Gotemba Premium Outlets",
  ])) });
  await sleep(2000);

  // 3) Remove Day 3 Hakone Sightseeing Cruise (only one - should match easily)
  console.log("\n== 3) Remove Day 3 Hakone Sightseeing Cruise ==");
  results.push({ task: "remove Day3 Cruise", ...(await tryRemove(cli, [
    "Hakone Sightseeing Cruise Motohakone-ko Pier",
    "Hakone Sightseeing Cruise",
    "Hakone Cruise",
  ])) });
  await sleep(2000);

  // 4) Day 4 ropeway: keep schedule, prepend 보류 note
  console.log("\n== 4) Annotate Day 4 ropeway as 보류 ==");
  const holdNote = "🟡 보류 — 마지막 운항 16:40 마감이라 현재 20:52-22:02 시간대로는 탑승 불가. Day 4 일정 재조정 필요 (이세탄 09:00 이후 일정 압축 검토).\n";
  results.push({ task: "annotate ropeway hold", ...(await tryAnnotate(cli, [
    "카와구치코 후지산 파노라마 로프웨이",
    "후지산 파노라마 로프웨이",
    "Mt Kachi Kachi Ropeway",
    "Fujikyu Kachi Kachi Mountain Ropeway",
  ], { note: holdNote })) });
  await sleep(2000);

  // 5) Retry Iso-no-yu (unicode quote issue)
  console.log("\n== 5) Retry Tabelog annotation for Iso-no-yu ==");
  const recs = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-recommendations.json"), "utf8"));
  const isoRec = recs.results.find((x) => x.destination.name.toLowerCase().includes("iso-no-yu"));
  if (isoRec) {
    const lines = [];
    if (isoRec.area_top1) {
      const t = isoRec.area_top1;
      lines.push(`🍣 ${isoRec.area.areaName} Top1: ${t.name} ★${t.rating}${t.review_count ? ` (${t.review_count}r)` : ""} — ${t.url}`);
    }
    if (isoRec.top3_within_1km.length > 0) {
      lines.push(`🥢 1km Top3 (Tabelog 평점):`);
      isoRec.top3_within_1km.forEach((t, i) => {
        lines.push(`  ${i + 1}) ${t.name} ★${t.rating}${t.review_count ? ` (${t.review_count}r)` : ""} [${t.distance_m}m] — ${t.url}`);
      });
    }
    const note = lines.join("\n") + "\n";
    results.push({ task: "annotate Iso-no-yu (retry)", ...(await tryAnnotate(cli, [
      "Iso-no-yu",
      "Public Spa Iso-no-yu",
      "Iso no yu",
      "Public Spa on the beach Iso-no-yu",
      "Public Spa on the beach",
    ], { note })) });
  } else {
    console.log("    no recommendations row for Iso-no-yu - skip");
  }

  // Save results
  fs.writeFileSync(
    path.join(os.homedir(), ".cursor", "wanderlog-setup", "itinerary-changes-results.json"),
    JSON.stringify({ trip_key: TRIP_KEY, results }, null, 2),
    "utf8"
  );
  console.log("\n\n== Summary ==");
  for (const r of results) console.log(`  ${r.success ? "OK" : "FAIL"} - ${r.task} (via "${r.query || "?"}")`);

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
