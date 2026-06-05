// Retry the 5 failures + day-3 슈젠지 remove with more aggressive natural-language refs.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const FAILED = [
  // (day, name, arrive, depart, alt-refs to try in order)
  {
    day: 1, name: "Shizuoka Isetan", arrive: "21:29", depart: "22:14",
    alts: ["the Isetan in day 1", "Shizuoka Isetan store", "Isetan department store", "the department store in day 1", "Isetan in Shizuoka day 1", "1st Isetan", "2nd Isetan"],
  },
  {
    day: 2, name: "NIPPON RESORT 無為自然-ATAMI-", arrive: "17:34", depart: "17:49",
    alts: ["the hotel at end of day 2", "the Atami hotel on day 2", "NIPPON RESORT day 2 evening", "NIPPON RESORT", "1st NIPPON RESORT", "2nd NIPPON RESORT", "the hotel for night of day 2"],
  },
  {
    day: 3, name: "Asebino", arrive: "23:47", depart: "00:02",
    alts: ["the hotel at end of day 3", "the Yugashima hotel on day 3", "Asebino in day 3 evening", "Asebino day 3", "1st Asebino", "2nd Asebino", "the hotel for night of day 3"],
  },
  {
    day: 4, name: "Gotemba Premium Outlets", arrive: "10:33", depart: "13:33",
    alts: ["the Gotemba Premium Outlets first stop on day 4", "Gotemba Premium Outlets day 4 morning", "the outlets on day 4", "1st Gotemba Premium Outlets day 4", "2nd Gotemba Premium Outlets"],
  },
  {
    day: 4, name: "Green Lake", arrive: "23:55", depart: "00:10",
    alts: ["the hotel at end of day 4", "the Kawaguchiko hotel", "Green Lake on day 4 evening", "Green Lake day 4", "1st Green Lake", "2nd Green Lake", "the hotel for night of day 4"],
  },
];

const HOURS_WARN = {
  "Shizuoka Isetan": "백화점 보통 20:00 마감",
};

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
      try { const msg = JSON.parse(line); if (msg.id && pending.has(msg.id)) { const { resolve } = pending.get(msg.id); pending.delete(msg.id); resolve(msg); } } catch {}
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
    const txt = resp.result?.content?.[0]?.text || JSON.stringify(resp.result || resp.error || {});
    return { text: txt, error: resp.error };
  }
  function close() { try { proc.stdin.end(); } catch {} setTimeout(() => { try { proc.kill(); } catch {} }, 1500); }
  return { send, call, close };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "retry-failures", version: "1.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  // First: locate the day-3 슈젠지 / Shuzenji
  console.log("== Search slot for day-3 Shuzenji ==");
  const sr = await cli.call("wanderlog_search_places", { trip_key: TRIP_KEY, query: "Shuzenji" });
  console.log(sr.text.slice(0, 600));
  await sleep(1500);

  // Try remove with broader name
  const removeRefs = ["Shuzenji in day 3", "Shuzenji Temple in day 3", "Day 3 Shuzenji Temple", "the Shuzenji Temple on day 3", "1st Shuzenji Temple", "2nd Shuzenji Temple"];
  let removed = false;
  for (const ref of removeRefs) {
    const r = await cli.call("wanderlog_remove_place", { trip_key: TRIP_KEY, place_ref: ref });
    const t = (r.text || "").toLowerCase();
    if (!t.includes("multiple") && !t.includes("ambiguous") && !t.includes("not found") && !t.includes("no place")) {
      console.log(`  ✅ REMOVED day 3 Shuzenji via "${ref}": ${(r.text || "").slice(0, 100)}`);
      removed = true;
      break;
    }
    console.log(`  ❌ "${ref}" -> ${(r.text || "").slice(0, 80)}`);
    await sleep(1500);
  }
  if (!removed) console.log("  Could not remove day-3 Shuzenji — will leave it.");

  console.log("\n== Retry annotations ==");
  for (const f of FAILED) {
    const warn = HOURS_WARN[f.name];
    const note = `⏰ ${f.arrive}-${f.depart}${warn ? `\n⚠️ ${warn}` : ""}\n`;
    let ok = false;
    for (const ref of f.alts) {
      const r = await cli.call("wanderlog_annotate_place", {
        trip_key: TRIP_KEY, place: ref,
        start_time: f.arrive, end_time: f.depart, note,
      });
      const t = (r.text || "").toLowerCase();
      if (!t.includes("multiple") && !t.includes("ambiguous") && !t.includes("not found") && !t.includes("no place")) {
        console.log(`  ✅ Day ${f.day}: ${f.name}  (ref: "${ref}")`);
        ok = true;
        break;
      }
      await sleep(1500);
    }
    if (!ok) console.log(`  ❌ Day ${f.day}: ${f.name}  — all variants ambiguous/not-found`);
    await sleep(2200);
  }

  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
