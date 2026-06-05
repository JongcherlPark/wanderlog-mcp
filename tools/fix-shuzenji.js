// 1) Restore Shuzenji Temple to "Places to visit"
// 2) Try removing the Day-3 day-section Shuzenji with more specific refs
// 3) If can't remove, annotate it with a schedule slot instead

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

function makeClient() {
  const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
  let buf = ""; const pending = new Map(); let nextId = 1;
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "shuzenji-fix", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  // 1) Restore Shuzenji Temple to Places to visit
  console.log("== Step 1: Restore Shuzenji Temple to Places to visit ==");
  const restore = await cli.call("wanderlog_add_place", {
    trip_key: TRIP_KEY,
    place: "Shuzenji Temple Izu Shizuoka 964",
    note: "(자동 복구됨 - 우리가 day-3 슈젠지를 제거하려다 실수로 Places to visit의 Shuzenji Temple을 제거함)",
  });
  console.log("  RESTORE:", restore.slice(0, 200));
  await sleep(2500);

  // 2) Try to identify both Shuzenji entries via search and remove the day-3 one
  console.log("\n== Step 2: Find duplicates and locate day-3 슈젠지 ==");
  const sr = await cli.call("wanderlog_search_places", { trip_key: TRIP_KEY, query: "수선사" });
  console.log("  search 수선사:", sr.slice(0, 400));
  const sr2 = await cli.call("wanderlog_search_places", { trip_key: TRIP_KEY, query: "슈젠지" });
  console.log("  search 슈젠지:", sr2.slice(0, 400));
  await sleep(2000);

  // 3) Annotate the day-3 슈젠지 with a schedule slot (since removal is risky)
  console.log("\n== Step 3: Annotate day-3 슈젠지 with schedule slot ==");
  // Recompute its time slot: between Hakone Yuryo (22:00) and Asebino in the original schedule
  // Travel Yuryo -> 슈젠지 ≈ 67m + 30 buffer = 97m -> arrive 23:37, stay 35m -> 00:12
  const refs = [
    "1st 슈젠지",
    "2nd 슈젠지",
    "the 슈젠지 in day 3",
    "Shuzenji in day 3",
    "Day 3 Shuzenji",
    "Shuzenji on the evening of day 3",
  ];
  let ok = false;
  for (const ref of refs) {
    const r = await cli.call("wanderlog_annotate_place", {
      trip_key: TRIP_KEY, place: ref,
      start_time: "23:37", end_time: "00:12",
      note: "⏰ 23:37-00:12 (Hakone Yuryo → 67분+30분여유 이동, 체류 35분)\n⚠️ 사찰 본전은 18:00 마감 (산책로/거리는 자유)\n",
    });
    const t = (r || "").toLowerCase();
    if (!t.includes("multiple") && !t.includes("ambiguous") && !t.includes("not found") && !t.includes("no place")) {
      console.log(`  ✅ Annotated via "${ref}": ${r.slice(0, 100)}`);
      ok = true;
      break;
    }
    console.log(`  ❌ "${ref}": ${r.slice(0, 80)}`);
    await sleep(1800);
  }
  if (!ok) console.log("  Could not annotate day-3 슈젠지.");

  // 4) Re-annotate Asebino to the LATER time slot (since 슈젠지 is now kept)
  console.log("\n== Step 4: Update Asebino schedule (since 슈젠지 stays in day 3) ==");
  // 슈젠지 ends 00:12. Travel 슈젠지 -> Asebino 14m + 30 = 44m -> Asebino 00:56-01:11
  const asebinoRefs = ["1st Asebino", "Asebino at end of day 3", "the hotel for night of day 3"];
  for (const ref of asebinoRefs) {
    const r = await cli.call("wanderlog_annotate_place", {
      trip_key: TRIP_KEY, place: ref,
      start_time: "00:56", end_time: "01:11",
      note: "⏰ 00:56-01:11 (슈젠지 → 14분+30분여유 이동)\n⚠️ 호텔 체크인은 보통 22:00까지. 새벽 도착이라 사전 연락 필요\n",
    });
    const t = (r || "").toLowerCase();
    if (!t.includes("multiple") && !t.includes("ambiguous") && !t.includes("not found") && !t.includes("no place")) {
      console.log(`  ✅ Asebino updated via "${ref}"`);
      break;
    }
    await sleep(1500);
  }

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
