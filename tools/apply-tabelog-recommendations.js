// Apply Tabelog recommendations (area top 1 + 1km top 3) to Wanderlog notes
// for all 27 destinations. Uses the wanderlog MCP via child_process JSON-RPC.
//
// PITFALL #15: wanderlog_annotate_place PREPENDS the new note text in front of
// the existing note. We send only the new fragment; the existing parking /
// mapcode info stays in place below it.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const data = JSON.parse(fs.readFileSync(
  path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-recommendations.json"),
  "utf8"
));

const TRIP_KEY = "8wYy0PIrG3"; // shizuoka 2026-05-21
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wanderlog MCP client
function makeClient() {
  const proc = spawn(
    "npx",
    ["-y", "wanderlog-mcp"],
    {
      shell: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, WANDERLOG_COOKIE: JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8")).mcpServers.wanderlog.env.WANDERLOG_COOKIE },
    }
  );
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
      } catch {}
    }
  });
  proc.stderr.on("data", (d) => { /* mute */ });

  function send(method, params) {
    const id = nextId++;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`timeout ${method}`));
        }
      }, 60000);
    });
  }

  async function call(name, args) {
    const resp = await send("tools/call", { name, arguments: args });
    const text = resp.result?.content?.[0]?.text || JSON.stringify(resp.result || resp.error);
    try { return JSON.parse(text); } catch { return { _raw: text }; }
  }

  function close() { try { proc.stdin.end(); } catch {}; setTimeout(() => { try { proc.kill(); } catch {} }, 1500); }
  return { send, call, close };
}

function shortUrl(u) {
  // /shizuoka/A2205/A220502/22043953/ -> tabelog.com/.../22043953
  const m = u.match(/tabelog\.com\/([a-z]+)\/A\d+\/A\d+\/(\d+)/);
  return m ? `tabelog.com/${m[1]}/.../${m[2]}` : u;
}

function buildLongNote(rec) {
  const lines = [];
  if (rec.area_top1) {
    const t = rec.area_top1;
    lines.push(`🍣 ${rec.area.areaName} Top1: ${t.name} ★${t.rating}${t.review_count ? ` (${t.review_count}r)` : ""} — ${t.url}`);
  }
  if (rec.top3_within_1km.length > 0) {
    lines.push(`🥢 1km Top3 (Tabelog 평점):`);
    rec.top3_within_1km.forEach((t, i) => {
      lines.push(`  ${i + 1}) ${t.name} ★${t.rating}${t.review_count ? ` (${t.review_count}r)` : ""} [${t.distance_m}m] — ${t.url}`);
    });
  }
  return lines.join("\n") + "\n";
}

(async () => {
  const cli = makeClient();
  await sleep(3500);
  await cli.send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "tabelog-applier", version: "1.0" },
  });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  const out = [];
  let ok = 0, fail = 0, skipped = 0;
  for (let i = 0; i < data.results.length; i++) {
    const rec = data.results[i];
    const place = rec.destination.name;
    if (!rec.area_top1 && rec.top3_within_1km.length === 0) {
      skipped++;
      console.log(`  [${i + 1}/${data.results.length}] SKIP (no data) ${place}`);
      continue;
    }
    const note = buildLongNote(rec);
    try {
      const r = await cli.call("wanderlog_annotate_place", {
        trip_key: TRIP_KEY, place, note,
      });
      if (r._raw?.match(/Multiple places match/) || r.error) {
        // Try ordinal hint based on section position
        const r2 = await cli.call("wanderlog_annotate_place", {
          trip_key: TRIP_KEY, place: `1st ${place}`, note,
        });
        if (r2._raw?.match(/Multiple|cannot|error/i)) {
          fail++;
          console.log(`  [${i + 1}/${data.results.length}] FAIL ${place} -> ${JSON.stringify(r2).slice(0, 100)}`);
          out.push({ place, status: "fail", error: JSON.stringify(r2).slice(0, 200) });
        } else {
          ok++;
          console.log(`  [${i + 1}/${data.results.length}] OK (ordinal) ${place}`);
          out.push({ place, status: "ok-ordinal" });
        }
      } else {
        ok++;
        console.log(`  [${i + 1}/${data.results.length}] OK ${place}`);
        out.push({ place, status: "ok", note: note.slice(0, 120) });
      }
    } catch (e) {
      fail++;
      console.log(`  [${i + 1}/${data.results.length}] ERR ${place} ${e.message}`);
      out.push({ place, status: "err", error: e.message });
    }
    // ShareDB race condition guard
    await sleep(2200);
  }

  console.log(`\nSUMMARY  OK=${ok}  FAIL=${fail}  SKIP=${skipped}`);
  fs.writeFileSync(
    path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-apply-results.json"),
    JSON.stringify({ ok, fail, skipped, out }, null, 2),
    "utf8"
  );
  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
