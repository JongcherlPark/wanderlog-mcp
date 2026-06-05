// Generalized wanderlog-mcp push: reads a plan JSON and creates a new trip with
// hotels, places, notes, day headings, and checklists — rate-limited to avoid
// the ShareDB race conditions that drop entries during fast bursts.
//
// Usage:
//   node push-trip.js <plan.json>
//
// Plan JSON schema (all sections optional except `trip`):
// {
//   "trip": {
//     "title": "Trip title",
//     "destination": "Shizuoka",
//     "start_date": "2026-05-21",
//     "end_date":   "2026-05-25",
//     "privacy": "private" | "friends" | "public"
//   },
//   "day_headings": [ { "day": "2026-05-21", "heading": "Day 1 — Arrival" } ],
//   "hotels": [
//     { "hotel": "Nippondaira Hotel", "check_in": "2026-05-21", "check_out": "2026-05-22" }
//   ],
//   "intro_notes": { "2026-05-21": "Flights / car / reservation context" },
//   "outro_notes": { "2026-05-21": "Excluded items, optional add-ons" },
//   "days": {
//     "2026-05-21": [
//       { "place": "Kunōzan Tōshōgū", "start_time": "12:30", "end_time": "14:00", "note": "1159 stairs" }
//     ]
//   },
//   "checklists": [
//     { "title": "Packing list", "items": ["passport", "umbrella"], "day": null }
//   ]
// }

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const planPath = process.argv[2];
if (!planPath) { console.error("Usage: node push-trip.js <plan.json>"); process.exit(1); }
const PLAN = JSON.parse(fs.readFileSync(planPath, "utf8"));

const cookie = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  ?.mcpServers?.wanderlog?.env?.WANDERLOG_COOKIE;
if (!cookie) { console.error("WANDERLOG_COOKIE missing in ~/.cursor/mcp.json"); process.exit(1); }

const env = { ...process.env, WANDERLOG_COOKIE: cookie };
const child = spawn("npx", ["-y", "wanderlog-mcp"], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: true });

let buf = "";
const responses = new Map();
child.stdout.on("data", d => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try { const m = JSON.parse(line); if (m.id != null) responses.set(m.id, m); } catch {}
  }
});
let stderrBuf = "";
child.stderr.on("data", d => { stderrBuf += d.toString(); });

let nid = 1;
const send = (m, p) => { const id = nid++; child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method: m, params: p }) + "\n"); return id; };
const notify = (m, p) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: m, params: p }) + "\n");
async function wait(id, ms = 60000) {
  const start = Date.now();
  while (Date.now() - start < ms) { if (responses.has(id)) return responses.get(id); await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`timeout id=${id}\nstderr:\n${stderrBuf.slice(0, 1500)}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function callRaw(name, args) {
  const id = send("tools/call", { name, arguments: args });
  const r = await wait(id);
  if (r.error) return { ok: false, text: JSON.stringify(r.error) };
  const text = (r.result?.content || []).map(b => b.text).join("\n");
  const isError = !!r.result?.isError;
  const looksFailed = isError || /place not found|submit op timeout|^error:/im.test(text);
  return { ok: !looksFailed, text };
}

const STEP_SLEEP_MS = parseInt(process.env.WANDERLOG_STEP_SLEEP_MS || "2000", 10);

(async () => {
  const initId = send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "push-trip", version: "1.0" } });
  await wait(initId);
  notify("notifications/initialized", {});

  const ok = [], fail = [];
  const record = (label, r) => {
    const head = r.text.split("\n")[0].slice(0, 130);
    if (r.ok) { ok.push(`${label} :: ${head}`); console.log(`  ✓ ${label}`); }
    else { fail.push(`${label} :: ${head}`); console.log(`  ✗ ${label} — ${head}`); }
  };

  console.log("[1] Creating trip…");
  if (!PLAN.trip) throw new Error("plan.trip is required");
  const create = await callRaw("wanderlog_create_trip", {
    destination: PLAN.trip.destination,
    start_date: PLAN.trip.start_date,
    end_date: PLAN.trip.end_date,
    title: PLAN.trip.title,
    privacy: PLAN.trip.privacy || "private"
  });
  if (!create.ok) { console.error("Create failed:", create.text); process.exit(1); }
  const keyMatch = create.text.match(/\b([a-z0-9]{16})\b/);
  if (!keyMatch) { console.error("Cannot extract trip_key:", create.text); process.exit(1); }
  const KEY = keyMatch[1];
  console.log("  → trip_key:", KEY);
  await sleep(STEP_SLEEP_MS);

  if (PLAN.day_headings?.length) {
    console.log("[2] Day headings…");
    for (const dh of PLAN.day_headings) {
      record(`rename ${dh.day}`, await callRaw("wanderlog_rename_day", { trip_key: KEY, day: dh.day, heading: dh.heading }));
      await sleep(STEP_SLEEP_MS);
    }
  }

  if (PLAN.hotels?.length) {
    console.log("[3] Hotels…");
    for (const h of PLAN.hotels) {
      record(`hotel ${h.hotel}`, await callRaw("wanderlog_add_hotel", { trip_key: KEY, hotel: h.hotel, check_in: h.check_in, check_out: h.check_out }));
      await sleep(STEP_SLEEP_MS);
    }
  }

  if (PLAN.intro_notes) {
    console.log("[4] Intro notes…");
    for (const [day, text] of Object.entries(PLAN.intro_notes)) {
      if (!text) continue;
      record(`intro-note ${day}`, await callRaw("wanderlog_add_note", { trip_key: KEY, day, text }));
      await sleep(STEP_SLEEP_MS);
    }
  }

  if (PLAN.days) {
    console.log("[5] Day places…");
    for (const [day, places] of Object.entries(PLAN.days)) {
      for (const p of places) {
        const args = { trip_key: KEY, place: p.place, day };
        if (p.start_time) args.start_time = p.start_time;
        if (p.end_time) args.end_time = p.end_time;
        if (p.note) args.note = p.note;
        record(`place ${day} ${p.place}`, await callRaw("wanderlog_add_place", args));
        await sleep(STEP_SLEEP_MS);
      }
    }
  }

  if (PLAN.outro_notes) {
    console.log("[6] Outro notes…");
    for (const [day, text] of Object.entries(PLAN.outro_notes)) {
      if (!text) continue;
      record(`outro-note ${day}`, await callRaw("wanderlog_add_note", { trip_key: KEY, day, text }));
      await sleep(STEP_SLEEP_MS);
    }
  }

  if (PLAN.checklists?.length) {
    console.log("[7] Checklists…");
    for (const c of PLAN.checklists) {
      const args = { trip_key: KEY, items: c.items };
      if (c.title) args.title = c.title;
      if (c.day) args.day = c.day;
      record(`checklist ${c.title || "(untitled)"}`, await callRaw("wanderlog_add_checklist", args));
      await sleep(STEP_SLEEP_MS);
    }
  }

  let url = "(unknown)";
  try {
    const u = await callRaw("wanderlog_get_trip_url", { trip_key: KEY });
    if (u.ok) url = u.text.trim();
  } catch {}

  console.log("\n=== SUMMARY ===");
  console.log("trip_key:", KEY);
  console.log("url:", url);
  console.log("ok:", ok.length, " fail:", fail.length);
  if (fail.length) {
    console.log("\n--- FAILURES (retry with alternate place names / Japanese kanji) ---");
    for (const f of fail) console.log(" ", f);
  }
  child.kill();
  process.exit(fail.length > 0 ? 3 : 0);
})().catch(e => { console.error("FATAL:", e.message); console.error(stderrBuf.slice(0, 2000)); child.kill(); process.exit(1); });
