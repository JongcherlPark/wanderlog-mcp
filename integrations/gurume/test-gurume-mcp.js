// Smoke-test the gurume MCP server: initialize, list tools, list cuisines.
// Verifies that uvx can fetch + boot the gurume package and respond to JSON-RPC.

const { spawn } = require("child_process");

const proc = spawn("uvx", ["gurume", "mcp"], {
  shell: true,
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env },
});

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
      } else {
        process.stderr.write(`[notify] ${JSON.stringify(msg).slice(0, 200)}\n`);
      }
    } catch (e) {
      process.stderr.write(`[non-json stdout] ${line.slice(0, 200)}\n`);
    }
  }
});
proc.stderr.on("data", (d) => process.stderr.write(`[mcp-stderr] ${d}`));
proc.on("error", (e) => {
  console.error(`[spawn error] ${e.message}`);
  process.exit(1);
});
proc.on("exit", (code) => {
  console.error(`[mcp exit] code=${code}`);
});

function send(method, params) {
  const id = nextId++;
  const msg = { jsonrpc: "2.0", id, method, params };
  proc.stdin.write(JSON.stringify(msg) + "\n");
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`timeout ${method}`));
      }
    }, 120000);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log("[1] booting (first run may take 30-60s to download package)...");
  await sleep(8000);
  console.log("[2] initialize");
  const init = await send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "1.0" },
  });
  console.log("   result keys:", Object.keys(init.result || {}).join(", "));
  console.log("   server:", JSON.stringify(init.result?.serverInfo || init.result?.server || {}));
  send("notifications/initialized", {}).catch(() => {});
  await sleep(500);

  console.log("[3] tools/list");
  const tools = await send("tools/list", {});
  const list = tools.result?.tools || [];
  console.log(`   ${list.length} tools:`);
  for (const t of list) console.log(`     - ${t.name.padEnd(38)} :: ${(t.description || "").slice(0, 80)}`);

  console.log("[4] tools/call tabelog_list_cuisines");
  const cuis = await send("tools/call", { name: "tabelog_list_cuisines", arguments: {} });
  const text = cuis.result?.content?.[0]?.text || JSON.stringify(cuis.result).slice(0, 500);
  console.log("   raw response (first 600 chars):");
  console.log("   " + text.slice(0, 600).replace(/\n/g, "\n   "));

  console.log("[5] tools/call tabelog_search_restaurants (smoke search: 静岡市 寿司)");
  const search = await send("tools/call", {
    name: "tabelog_search_restaurants",
    arguments: { area: "静岡市", keyword: "寿司", limit: 5 },
  });
  const stext = search.result?.content?.[0]?.text || JSON.stringify(search.result).slice(0, 1500);
  console.log("   raw response (first 1500 chars):");
  console.log("   " + stext.slice(0, 1500).replace(/\n/g, "\n   "));

  console.log("\n[done] closing");
  try { proc.stdin.end(); } catch {}
  setTimeout(() => { try { proc.kill(); } catch {} process.exit(0); }, 1500);
})().catch((e) => {
  console.error("[error]", e.message);
  try { proc.kill(); } catch {}
  process.exit(1);
});
