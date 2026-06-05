// Export a single Wanderlog trip via the wanderlog-mcp server.
// Usage: node export-trip.js <trip_key> <output_basename>
// Reads WANDERLOG_COOKIE from the user's Cursor MCP config.

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const [, , tripKey, outBaseArg] = process.argv;
if (!tripKey) { console.error("Usage: node export-trip.js <trip_key> [output_basename]"); process.exit(1); }

const mcpConfigPath = path.join(os.homedir(), ".cursor", "mcp.json");
const mcpConfig = JSON.parse(fs.readFileSync(mcpConfigPath, "utf8"));
const cookie = mcpConfig?.mcpServers?.wanderlog?.env?.WANDERLOG_COOKIE;
if (!cookie) { console.error("WANDERLOG_COOKIE not found in mcp.json"); process.exit(1); }

const env = { ...process.env, WANDERLOG_COOKIE: cookie };
const child = spawn("npx", ["-y", "wanderlog-mcp"], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: true });

let stdoutBuf = "";
let stderrBuf = "";
const responses = new Map();
child.stdout.on("data", (d) => {
  stdoutBuf += d.toString();
  let idx;
  while ((idx = stdoutBuf.indexOf("\n")) !== -1) {
    const line = stdoutBuf.slice(0, idx).trim();
    stdoutBuf = stdoutBuf.slice(idx + 1);
    if (!line) continue;
    try { const msg = JSON.parse(line); if (msg.id != null) responses.set(msg.id, msg); } catch {}
  }
});
child.stderr.on("data", (d) => { stderrBuf += d.toString(); });

let nextId = 1;
const send = (method, params) => {
  const msg = JSON.stringify({ jsonrpc: "2.0", id: nextId, method, params });
  child.stdin.write(msg + "\n");
  return nextId++;
};
const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");

async function wait(id, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (responses.has(id)) return responses.get(id);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timeout waiting for id=${id}\nstderr:\n${stderrBuf}`);
}

(async () => {
  try {
    const initId = send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "export", version: "1.0" } });
    await wait(initId, 30000);
    notify("notifications/initialized", {});

    const callId = send("tools/call", { name: "wanderlog_get_trip", arguments: { trip_key: tripKey } });
    const resp = await wait(callId, 60000);

    const result = resp.result;
    if (!result) { console.error("No result. Full response:", JSON.stringify(resp).slice(0, 2000)); process.exit(2); }

    // result.content is an array of {type, text} blocks. Concatenate text blocks.
    const textBlocks = (result.content || []).filter((b) => b.type === "text").map((b) => b.text);
    const fullText = textBlocks.join("\n\n");

    const outBase = outBaseArg || `trip-${tripKey}`;
    const outDir = "C:\\Users\\User\\wanderlog-trips";
    fs.mkdirSync(outDir, { recursive: true });

    const jsonPath = path.join(outDir, `${outBase}.json`);
    const mdPath = path.join(outDir, `${outBase}.md`);

    fs.writeFileSync(jsonPath, JSON.stringify({
      trip_key: tripKey,
      fetched_at: new Date().toISOString(),
      raw_mcp_response: result,
      text: fullText,
    }, null, 2), "utf8");

    fs.writeFileSync(mdPath, fullText, "utf8");

    console.log(`OK: wrote\n  ${jsonPath} (${fs.statSync(jsonPath).size} bytes)\n  ${mdPath} (${fs.statSync(mdPath).size} bytes)`);
    child.kill();
    process.exit(0);
  } catch (err) {
    console.error("EXPORT_ERROR:", err.message);
    console.error("--- stderr ---\n" + stderrBuf.slice(0, 4000));
    child.kill();
    process.exit(2);
  }
})();
