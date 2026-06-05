// Probe each gurume endpoint to see which ones survive Tabelog's anti-bot.
const { spawn } = require("child_process");

// Use patched wrapper instead of vanilla gurume so curl_cffi bypasses Tabelog's TLS fingerprinting
const proc = spawn(
  "uv",
  ["run", "--with", "gurume", "--with", "curl_cffi",
    "python", "C:\\Users\\User\\.cursor\\gurume-setup\\gurume_patched.py", "mcp"],
  { shell: true, stdio: ["pipe", "pipe", "pipe"], env: process.env }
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
      if (msg.id && pending.has(msg.id)) { const { resolve } = pending.get(msg.id); pending.delete(msg.id); resolve(msg); }
    } catch {}
  }
});
proc.stderr.on("data", (d) => { /* suppress noisy validation warnings */ });
function send(method, params) {
  const id = nextId++;
  proc.stdin.write(JSON.stringify({ jsonrpc:"2.0", id, method, params }) + "\n");
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error("timeout " + method)); } }, 90000);
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function pretty(resp) {
  const t = resp.result?.content?.[0]?.text || JSON.stringify(resp.result || resp.error).slice(0, 1500);
  try { const o = JSON.parse(t); return JSON.stringify(o, null, 2).slice(0, 1200); } catch { return t.slice(0, 1200); }
}

(async () => {
  await sleep(4000);
  await send("initialize", { protocolVersion:"2024-11-05", capabilities:{}, clientInfo:{name:"probe",version:"1.0"} });
  send("notifications/initialized", {}).catch(()=>{});
  await sleep(500);

  const probes = [
    ["area_suggestions / 静岡", "tabelog_get_area_suggestions", { query: "静岡" }],
    ["area_suggestions / Atami", "tabelog_get_area_suggestions", { query: "熱海" }],
    ["keyword_suggestions / 寿司", "tabelog_get_keyword_suggestions", { query: "寿司" }],
    ["search / Ginza sushi (UA bypass)", "tabelog_search_restaurants", { area: "銀座", keyword: "寿司", limit: 3 }],
    ["search / Atami area", "tabelog_search_restaurants", { area: "熱海", limit: 3 }],
    ["details / known shizuoka restaurant", "tabelog_get_restaurant_details", { restaurant_url: "https://tabelog.com/shizuoka/A2204/A220401/22000128/", fetch_reviews: false, fetch_menu: false, fetch_courses: false }],
  ];

  for (const [label, name, args] of probes) {
    try {
      const r = await send("tools/call", { name, arguments: args });
      const text = r.result?.content?.[0]?.text || "";
      let status = "?";
      let snippet = text;
      try { const o = JSON.parse(text); status = o.status || (o.error ? "error" : "ok"); snippet = JSON.stringify(o).slice(0, 250); } catch {}
      console.log(`[${status.toUpperCase().padEnd(7)}] ${label.padEnd(38)} | ${snippet}`);
    } catch (e) {
      console.log(`[EXC    ] ${label.padEnd(38)} | ${e.message}`);
    }
    await sleep(1200);
  }

  try { proc.stdin.end(); } catch {}
  setTimeout(()=>{ try { proc.kill(); } catch {} process.exit(0); }, 1000);
})().catch(e => { console.error(e); try { proc.kill(); } catch {}; process.exit(1); });
