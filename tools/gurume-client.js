// Spawn the patched gurume MCP server and provide a simple async tool-call interface.
// Re-usable by other scripts in wanderlog-setup.

const { spawn } = require("child_process");

function makeClient() {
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
        if (msg.id && pending.has(msg.id)) {
          const { resolve } = pending.get(msg.id);
          pending.delete(msg.id);
          resolve(msg);
        }
      } catch {}
    }
  });
  proc.stderr.on("data", (d) => { /* suppress noisy stderr */ });
  proc.on("error", (e) => console.error(`[gurume spawn] ${e.message}`));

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
      }, 120000);
    });
  }

  async function call(name, args) {
    const resp = await send("tools/call", { name, arguments: args });
    const text = resp.result?.content?.[0]?.text || JSON.stringify(resp.result?.structuredContent || resp.result || resp.error);
    try {
      return JSON.parse(text);
    } catch {
      return { _raw: text };
    }
  }

  function close() {
    try { proc.stdin.end(); } catch {}
    setTimeout(() => { try { proc.kill(); } catch {} }, 1500);
  }

  return { send, call, close };
}

async function initClient() {
  const cli = makeClient();
  await new Promise((r) => setTimeout(r, 3500)); // boot lag
  await cli.send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "wanderlog-pipeline", version: "1.0" },
  });
  cli.send("notifications/initialized", {}).catch(() => {});
  await new Promise((r) => setTimeout(r, 500));
  return cli;
}

module.exports = { makeClient, initClient };
