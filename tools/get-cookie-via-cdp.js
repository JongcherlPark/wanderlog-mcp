// Launch a fresh Chrome with --remote-debugging-port + temp profile,
// wait for the user to log in to wanderlog.com,
// then grab the connect.sid cookie via the Chrome DevTools Protocol.

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const CDP = require("chrome-remote-interface");

const CHROME_EXE = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const DEBUG_PORT = 9223;
const START_URL = "https://wanderlog.com/signin";
const TIMEOUT_MS = 10 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;

function waitForDebugger(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(`http://127.0.0.1:${DEBUG_PORT}/json/version`, (res) => {
        if (res.statusCode === 200) { res.resume(); return resolve(); }
        res.resume();
        if (Date.now() > deadline) return reject(new Error("Timed out waiting for Chrome debugger"));
        setTimeout(attempt, 300);
      });
      req.on("error", () => {
        if (Date.now() > deadline) return reject(new Error("Timed out waiting for Chrome debugger"));
        setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

async function main() {
  const profileDir = path.join(os.tmpdir(), `wanderlog-chrome-${Date.now()}`);
  fs.mkdirSync(profileDir, { recursive: true });
  console.error(`[info] Temp profile dir: ${profileDir}`);

  const args = [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-features=ChromeWhatsNewUI",
    "--new-window",
    START_URL,
  ];
  const child = spawn(CHROME_EXE, args, { detached: true, stdio: "ignore" });
  child.unref();
  console.error(`[info] Spawned Chrome pid=${child.pid} on port ${DEBUG_PORT}`);

  await waitForDebugger(15000);
  console.error(`[info] Debugger ready. Waiting for connect.sid cookie (up to ${Math.round(TIMEOUT_MS/60000)} min)...`);
  console.error(`[info] >>> PLEASE LOG IN to wanderlog.com in the Chrome window that just opened. <<<`);

  const client = await CDP({ port: DEBUG_PORT });
  const { Network } = client;
  await Network.enable();

  const deadline = Date.now() + TIMEOUT_MS;
  let found = null;
  while (Date.now() < deadline) {
    const { cookies } = await Network.getCookies({ urls: ["https://wanderlog.com", "https://app.wanderlog.com"] });
    const sid = cookies.find((c) => c.name === "connect.sid" && c.value && c.value.startsWith("s%3A"));
    if (sid) { found = sid; break; }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  await client.close();

  if (!found) {
    console.error("[error] Timed out without finding a valid connect.sid cookie.");
    process.exit(2);
  }

  console.error(`[ok] connect.sid captured. length=${found.value.length}`);
  process.stdout.write(found.value + "\n");
}

main().catch((err) => { console.error("[fatal]", err); process.exit(1); });
