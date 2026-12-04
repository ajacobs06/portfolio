// Shared by the demo tests: a static server using the real demo headers, and headless Chrome over CDP.
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { html: "text/html", js: "application/javascript", css: "text/css", txt: "text/plain", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2" };

export async function serve(siteDir) {
  const conf = readFileSync(path.join(ROOT, "nginx/game-headers.conf"), "utf8");
  const headers = Object.fromEntries([...conf.matchAll(/^add_header (\S+) "(.*)" always;/gm)].map((m) => [m[1], m[2]]));
  const server = http.createServer((req, res) => {
    let file = decodeURIComponent(req.url.split("?")[0]);
    if (file.endsWith("/")) file += "index.html";
    try {
      const body = readFileSync(path.join(siteDir, path.normalize(file)));
      res.writeHead(200, { ...headers, "Content-Type": TYPES[file.split(".").pop()] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export async function launch() {
  const profile = mkdtempSync(path.join(os.tmpdir(), "chrome-"));
  const port = 9400 + Math.floor(Math.random() * 400);
  const chrome = spawn(process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === "page"); } catch {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map(), logs = [], requests = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) return pending.get(m.id)?.(m);
    if (m.method === "Log.entryAdded" && ["error", "warning"].includes(m.params.entry.level)) logs.push(`${m.params.entry.text} ${m.params.entry.url || ""}`);
    if (m.method === "Runtime.exceptionThrown") logs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) logs.push(m.params.args.map((x) => x.value ?? x.description).join(" "));
    if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.url);
  };
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => {
    const m = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (m.result?.exceptionDetails) throw new Error(`${m.result.exceptionDetails.exception?.description} in ${expression.slice(0, 120)}`);
    return m.result?.result?.value;
  };
  const until = async (expression, ms = 10000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { try { if (await js(expression)) return true; } catch {} }
    return false;
  };
  for (const m of ["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"]) await send(m);
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  const close = () => { ws.close(); chrome.kill(); try { rmSync(profile, { recursive: true, force: true }); } catch {} };
  return { send, js, until, logs, requests, close };
}
