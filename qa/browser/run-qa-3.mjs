import { startServer, launchBrowser } from "./ff-qa-lib.mjs";
import { EXTENDED_AGENT_CENTRIC_HTML } from "./extended-fixture.mjs";

const PROJECT = decodeURIComponent(new URL("../../", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const { server, base } = await startServer(PROJECT, { ext: EXTENDED_AGENT_CENTRIC_HTML });
const browser = await launchBrowser();
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; failures.push(name + (extra ? ": " + extra : "")); console.log("  FAIL", name, extra); }
}
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
async function fresh(urlSuffix = "") {
  await browser.navigate(`${base}/page/ext${urlSuffix}`);
  await browser.evaluate(`(async () => {
    window.__sentMessages = [];
    window.__storage = {};
    const PIXEL = ${JSON.stringify(PIXEL)};
    window.chrome = {
      runtime: {
        getURL: (p) => location.origin + "/" + p,
        sendMessage: (msg, cb) => {
          window.__sentMessages.push(msg);
          if (!cb) return;
          if (msg.type === "GET_REF_IMAGE") return setTimeout(() => cb({ ok: true, dataUrl: PIXEL }), 0);
          if (msg.type === "TRUSTED_TEXT") return setTimeout(() => cb({ ok: false, error: "no-bg" }), 0);
          setTimeout(() => cb({ ok: false, error: "no-bg" }), 0);
        },
        onMessage: { addListener: (fn) => { window.__msgListener = fn; } },
        lastError: null,
      },
      storage: { local: {
        get: async (key) => key ? { [key]: (window.__storage || {})[key] } : { ...(window.__storage || {}) },
        set: async (obj) => { window.__storage = { ...(window.__storage || {}), ...obj }; },
      } },
    };
    await import("/content/flow-agent.js");
  })()`);
}
const call = (expr) => browser.evaluate(expr);

try {
  console.log("Scenario: agent-centric + popover upload (ensureAssets)");
  await fresh();
  let r = await call(`(async () => {
    const refs = await import("/content/flow-refs.js");
    const { SELECTORS } = await import("/content/selectors.js");
    const $ = (s) => document.querySelector(s);
    const $$ = (s) => [...document.querySelectorAll(s)];
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const waitFor = (pred, ms, step = 150) => new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        let v; try { v = pred(); } catch (e) { return reject(e); }
        if (v) return resolve(v);
        if (Date.now() - t0 >= ms) return reject(new Error("timeout"));
        setTimeout(tick, step);
      };
      tick();
    });
    const failWith = (code, paso) => Object.assign(new Error(code), { diag: { paso } });
    const deps = { $, $$, sleep, waitFor, failWith, SELECTORS };
    const ref = { tag: "@foto", imageKey: "k1", hash: "h1", name: "ref-upload.png", source: "library" };
    const t0 = Date.now();
    await refs.ensureAssets([ref], deps);
    const first = Date.now() - t0;
    const t1 = Date.now();
    await refs.ensureAssets([ref], deps);
    const second = Date.now() - t1;
    return {
      first, second,
      uploaded: window.__state.uploadedFiles.slice(),
      pickerPicks: window.__state.pickedAsset || null,
      nav: window.__navRailClicked,
      overlays: document.querySelectorAll(".cdk-overlay-pane").length,
      store: window.__storage.faFlowAssets || null,
    };
  })()`);
  check("popover upload stores asset and second run is cached", r?.store?.["sin-proyecto"]?.h1?.name === "ref-upload.png" && r?.second < 300, JSON.stringify({ first: r?.first, second: r?.second, store: r?.store }));
  check("hidden file input received the reference file (input+change)", JSON.stringify(r?.uploaded) === JSON.stringify(["ref-upload.png"]), JSON.stringify(r?.uploaded));
  check("popover closed and nav rail untouched", r?.overlays === 0 && r?.nav === false, JSON.stringify({ overlays: r?.overlays, nav: r?.nav }));
  let msgs = await call(`window.__sentMessages.filter(m => m.type === "TRUSTED_KEY" || m.type === "TRUSTED_CLICK").map(m => m.type + ":" + (m.key || "click"))`);
  check("upload/close uses no trusted clicks and only Escape keys", msgs.every((m) => m === "TRUSTED_KEY:Escape" || m === "TRUSTED_KEY:?"), JSON.stringify(msgs));

  console.log("Scenario: clearPromptBox on agent-centric editor");
  r = await call(`(async () => {
    const refs = await import("/content/flow-refs.js");
    const { SELECTORS } = await import("/content/selectors.js");
    const $ = (s) => document.querySelector(s);
    const $$ = (s) => [...document.querySelectorAll(s)];
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const waitFor = (pred, ms, step = 150) => new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => { const v = pred(); if (v) return resolve(v); if (Date.now() - t0 >= ms) return reject(new Error("timeout")); setTimeout(tick, step); };
      tick();
    });
    const pm = $(".ProseMirror");
    pm.textContent = "texto de prueba que debe irse";
    const ok = await refs.clearPromptBox(pm, { $, $$, sleep, waitFor, SELECTORS });
    return { ok, text: pm.innerText, trimmed: pm.innerText.trim(), overlays: document.querySelectorAll(".cdk-overlay-pane").length };
  })()`);
  check("clearPromptBox empties the contenteditable", r?.ok === true && r?.trimmed === "", JSON.stringify(r));

  console.log("Scenario: /animate frame slots + picker (prepareFrame)");
  await fresh();
  r = await call(`(async () => {
    const frames = await import("/content/flow-frames.js");
    const { SELECTORS } = await import("/content/selectors.js");
    const $ = (s) => document.querySelector(s);
    const $$ = (s) => [...document.querySelectorAll(s)];
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const waitFor = (pred, ms, step = 150) => new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        let v; try { v = pred(); } catch (e) { return reject(e); }
        if (v) return resolve(v);
        if (Date.now() - t0 >= ms) return reject(new Error("timeout"));
        setTimeout(tick, step);
      };
      tick();
    });
    const failWith = (code, paso) => Object.assign(new Error(code), { diag: { paso } });
    window.selectCmd("motion_blur");
    window.__storage.faFlowAssets = { "sin-proyecto": {
      hStart: { name: "frame-start.png", uploadedAt: Date.now() },
      hEnd: { name: "frame-end.png", uploadedAt: Date.now() },
    } };
    const deps = {
      $, $$, sleep, waitFor, failWith, SELECTORS,
      insertPrompt: async (pm, text) => { pm.textContent = text; },
      isVideoLabel: () => true,
    };
    const start = { tag: "@ini", imageKey: "ks", hash: "hStart", name: "frame-start.png", source: "frames" };
    const end = { tag: "@fin", imageKey: "ke", hash: "hEnd", name: "frame-end.png", source: "frames" };
    const ids = await frames.prepareFrame($(".ProseMirror"), "Un perro corre por la playa", start, deps, end);
    return {
      ids,
      picks: window.__state.framePicks.slice(),
      bound: document.querySelectorAll("button.chip-container").length,
      empty: document.querySelectorAll("#frame-chips button.empty-chip").length,
      prompt: document.querySelector(".ProseMirror").innerText,
      text: document.querySelector(".ProseMirror").textContent,
      overlays: document.querySelectorAll(".cdk-overlay-pane").length,
    };
  })()`);
  check("prepareFrame bound start and end frame via picker", r?.ids?.length === 2 && r?.bound === 2 && r?.empty === 0 && r?.overlays === 0, JSON.stringify(r));
  check("frame picks used DOM slot order (Start then End)", r?.picks?.length === 2 && r?.picks[0].slot === 0 && r?.picks[0].name === "frame-start.png" && r?.picks[1].slot === 1 && r?.picks[1].name === "frame-end.png", JSON.stringify(r?.picks));
  check("frame ids match asset uuids and prompt stays", r?.ids?.[0] === "11111111-1111-1111-1111-111111111111" && r?.ids?.[1] === "22222222-2222-2222-2222-222222222222" && /Un perro corre/.test(r?.prompt || r?.text || ""), JSON.stringify({ ids: r?.ids, prompt: r?.prompt }));
} catch (e) {
  fail++; failures.push("exception: " + e.stack); console.error("EXCEPTION", e);
} finally {
  await browser.close();
  server.close();
}
console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log("FAILURES:\n" + failures.join("\n"));
process.exitCode = fail ? 1 : 0;
