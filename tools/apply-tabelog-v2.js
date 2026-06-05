// Re-apply Tabelog recommendations to the *correct* trip with strict response
// validation. Each response is logged in raw form so we can audit success.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const TRIP_KEY = "kfzzyodvcbxfoonk";

const data = JSON.parse(fs.readFileSync(
  path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-recommendations.json"),
  "utf8"
));
const COOKIE = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".cursor", "mcp.json"), "utf8"))
  .mcpServers.wanderlog.env.WANDERLOG_COOKIE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClient() {
  const proc = spawn("npx", ["-y", "wanderlog-mcp"], { shell: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, WANDERLOG_COOKIE: COOKIE } });
  const pending = new Map();
  let nextId = 1; let buf = "";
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

function isSuccess(text) {
  // wanderlog returns natural-language English on success, e.g.
  // "Added note ... to <place>" or "Updated <place> ...".
  if (!text) return false;
  const t = text.toLowerCase();
  if (t.includes("not found")) return false;
  if (t.includes("multiple places match")) return false;
  if (t.includes("error")) return false;
  if (t.includes("failed")) return false;
  if (t.includes("cannot")) return false;
  // Accept anything that mentions add/update/annotate plus a place name token
  return /(updated|annotated|added|set|now reads)/i.test(text);
}

function shortUrl(u) {
  const m = u && u.match(/tabelog\.com\/([a-z]+)\/A\d+\/A\d+\/(\d+)/);
  return m ? `tabelog.com/${m[1]}/.../${m[2]}` : (u || "");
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
  await cli.send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "tabelog-applier-v2", version: "2.0" } });
  cli.send("notifications/initialized", {}).catch(() => {});
  await sleep(700);

  // Smoke test the trip key
  const probe = await cli.call("wanderlog_search_places", { trip_key: TRIP_KEY, query: "Nippondaira" });
  console.log("== probe ==");
  console.log(probe.slice(0, 240));
  if (probe.toLowerCase().includes("not found")) {
    console.error("TRIP key invalid - aborting");
    cli.close();
    process.exit(2);
  }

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

    // First attempt: plain name
    let r = await cli.call("wanderlog_annotate_place", { trip_key: TRIP_KEY, place, note });
    let success = isSuccess(r);
    let attempt = "plain";

    // If multiple matches, try 1st <name>
    if (!success && /multiple/i.test(r)) {
      await sleep(900);
      r = await cli.call("wanderlog_annotate_place", { trip_key: TRIP_KEY, place: `1st ${place}`, note });
      success = isSuccess(r);
      attempt = "1st";
    }

    if (success) {
      ok++;
      console.log(`  [${i + 1}/${data.results.length}] OK(${attempt}) ${place} <- ${r.slice(0, 80).replace(/\n/g, " ")}`);
      out.push({ place, status: "ok", attempt, response: r.slice(0, 240) });
    } else {
      fail++;
      console.log(`  [${i + 1}/${data.results.length}] FAIL ${place} <- ${r.slice(0, 200).replace(/\n/g, " ")}`);
      out.push({ place, status: "fail", attempt, response: r.slice(0, 400) });
    }
    await sleep(2200);
  }

  console.log(`\nSUMMARY  OK=${ok}  FAIL=${fail}  SKIP=${skipped}`);
  fs.writeFileSync(
    path.join(os.homedir(), ".cursor", "wanderlog-setup", "shizuoka-2026-05-21.tabelog-apply-v2-results.json"),
    JSON.stringify({ trip_key: TRIP_KEY, ok, fail, skipped, out }, null, 2),
    "utf8"
  );
  cli.close();
  setTimeout(() => process.exit(0), 1500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
