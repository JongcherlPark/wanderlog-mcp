// Improved Wanderlog cookie extractor:
// 1. Opens a fresh Chrome with remote debugging on wanderlog.com/signin.
// 2. Polls for the connect.sid cookie.
// 3. After capturing a candidate, validates it against the Wanderlog API
//    (POST /api/sharedb/getTrips or similar). Only accepts when authenticated.
// 4. Keeps waiting if the cookie corresponds to an anonymous (logged-out) session.

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const https = require("https");
const CDP = require("chrome-remote-interface");

const CHROME_EXE = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const DEBUG_PORT = 9224;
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

// Try a simple authenticated request against wanderlog.com to detect login state.
// We don't know an exact API endpoint that doesn't return HTML for anonymous, so
// we hit `/me` which redirects to /signin if anonymous (302 to /signin) and to
// /home if authenticated. This is a heuristic; it's been observed to differentiate.
function validateCookie(sid) {
  return new Promise((resolve) => {
    const req = https.request({
      method: "GET",
      hostname: "wanderlog.com",
      path: "/me",
      headers: {
        Cookie: `connect.sid=${sid}`,
        "User-Agent": "Mozilla/5.0 cookie-validator",
        Accept: "text/html",
      },
      timeout: 10000,
    }, (res) => {
      let body = "";
      res.on("data", (d) => { body += d; if (body.length > 16384) body = body.slice(0, 16384); });
      res.on("end", () => {
        const loc = res.headers.location || "";
        // Anonymous → redirected to /signin. Authenticated → /home or 200 with user data.
        const isAuth = !/\/signin/i.test(loc) && res.statusCode !== 401;
        resolve({ statusCode: res.statusCode, location: loc, isAuth, bodyLen: body.length });
      });
    });
    req.on("error", () => resolve({ statusCode: 0, isAuth: false, error: true }));
    req.on("timeout", () => { req.destroy(); resolve({ statusCode: 0, isAuth: false, error: "timeout" }); });
    req.end();
  });
}

async function main() {
  const profileDir = path.join(os.tmpdir(), `wanderlog-chrome-${Date.now()}`);
  fs.mkdirSync(profileDir, { recursive: true });
  console.error(`[info] Temp profile: ${profileDir}`);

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
  console.error("[info] Debugger ready.");
  console.error("[info] >>> PLEASE LOG IN to wanderlog.com in the Chrome window. <<<");
  console.error("[info] Will keep polling and validating cookie. Will accept only AUTHENTICATED sessions.");

  const client = await CDP({ port: DEBUG_PORT });
  const { Network } = client;
  await Network.enable();

  const deadline = Date.now() + TIMEOUT_MS;
  let lastTriedSid = null;
  let foundAuthSid = null;
  while (Date.now() < deadline) {
    const { cookies } = await Network.getCookies({ urls: ["https://wanderlog.com", "https://app.wanderlog.com"] });
    const sid = cookies.find((c) => c.name === "connect.sid" && c.value && c.value.startsWith("s%3A"));
    if (sid && sid.value !== lastTriedSid) {
      lastTriedSid = sid.value;
      const v = await validateCookie(sid.value);
      console.error(`[probe] /me → status=${v.statusCode} loc=${v.location || "-"} auth=${v.isAuth}`);
      if (v.isAuth) {
        foundAuthSid = sid;
        break;
      }
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  await client.close();

  if (!foundAuthSid) {
    console.error("[error] Timed out without an AUTHENTICATED cookie.");
    process.exit(2);
  }

  console.error(`[ok] AUTHENTICATED connect.sid captured. length=${foundAuthSid.value.length}`);
  process.stdout.write(foundAuthSid.value + "\n");
}

main().catch((err) => { console.error("[fatal]", err); process.exit(1); });
