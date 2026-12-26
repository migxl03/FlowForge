// Zero-dependency browser QA harness: local HTTP server + headless Chrome over CDP.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

export function findBrowser() {
  return CHROME_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

export async function startServer(projectRoot, pages) {
  const rootDir = path.resolve(projectRoot);
  const mime = { ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json" };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname.startsWith("/page/")) {
      const key = decodeURIComponent(url.pathname.slice("/page/".length));
      const html = pages[key];
      if (html == null) { res.writeHead(404); res.end("no page"); return; }
      res.writeHead(200, { "content-type": mime[".html"], "cache-control": "no-store" });
      res.end(html);
      return;
    }
    if (url.pathname === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    if (url.pathname === "/content/page-hook.js") {
      res.writeHead(200, { "content-type": mime[".js"] }); res.end("/* stub */"); return;
    }
    const safe = decodeURIComponent(url.pathname).replace(/^([/\\])+/, "");
    const full = path.resolve(rootDir, safe);
    if (!full.startsWith(rootDir) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404); res.end("not found"); return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { "content-type": mime[ext] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(full).pipe(res);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      }
    });
    ws.addEventListener("close", () => {
      for (const { reject } of this.pending.values()) reject(new Error("CDP closed"));
      this.pending.clear();
    });
  }
  send(method, params = {}, sessionId = undefined) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
}

export async function launchBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error("No Chrome/Edge browser found");
  const port = 9400 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ff-qa-chrome-"));
  const args = [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows", "--remote-allow-origins=*", "about:blank",
  ];
  const proc = spawn(exe, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stderr = "";
  proc.stderr.on("data", (d) => { stderr += String(d); if (stderr.length > 20000) stderr = stderr.slice(-10000); });
  const deadline = Date.now() + 15000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { const j = await r.json(); wsUrl = j.webSocketDebuggerUrl; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!wsUrl) { try { proc.kill(); } catch {} throw new Error("Chrome did not start: " + stderr); }
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("WebSocket error connecting to Chrome")), { once: true });
  });
  const cdp = new CDP(ws);
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

  async function evaluate(expression) {
    const res = await cdp.send("Runtime.evaluate", {
      expression, awaitPromise: true, returnByValue: true, userGesture: true,
    }, sessionId);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      const msg = d.exception?.description || d.exception?.value || d.text || "evaluation error";
      throw new Error(`Page eval failed: ${msg}`);
    }
    return res.result?.value;
  }

  async function navigate(url) {
    await cdp.send("Page.navigate", { url }, sessionId);
    const deadline = Date.now() + 10000;
    for (;;) {
      try {
        const ready = await evaluate(`document.readyState === "complete" && location.href !== "about:blank"`);
        if (ready) break;
      } catch {}
      if (Date.now() > deadline) throw new Error("navigation timeout " + url);
      await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, 80));
  }

  async function close() {
    try { ws.close(); } catch {}
    try { proc.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  }

  return { cdp, sessionId, evaluate, navigate, close };
}
