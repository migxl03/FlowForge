import { startServer, launchBrowser } from "./ff-qa-lib.mjs";
import { CLASSIC_HTML } from "./classic-fixture.mjs";

const PROJECT = decodeURIComponent(new URL("../../", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const { server, base } = await startServer(PROJECT, { classic: CLASSIC_HTML });
const browser = await launchBrowser();
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; failures.push(name + (extra ? ": " + extra : "")); console.log("  FAIL", name, extra); }
}
async function fresh() {
  await browser.navigate(`${base}/page/classic`);
  await browser.evaluate(`(async () => {
    window.__sentMessages = [];
    window.__storage = {};
    window.chrome = {
      runtime: {
        getURL: (p) => location.origin + "/" + p,
        sendMessage: (msg, cb) => { window.__sentMessages.push(msg); if (cb) setTimeout(() => cb({ ok: false, error: "no-bg" }), 0); },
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
  console.log("Scenario: classic composer image");
  await fresh();
  check("initial composer classified classic", (await call(`window.__flowAgent.composerKindNow()`)) === "classic");
  check("isDirectSurfaceNow false on classic", (await call(`window.__flowAgent.isDirectSurfaceNow()`)) === false);
  let r = await call(`window.__flowAgent.prepareDirectFor("image")`);
  check("prepareDirectFor classic is read-only no-op", r?.ok === true && r?.direct === false && r?.stage === "clasico", JSON.stringify(r));
  check("classic path creates no direct chip", (await call(`!document.querySelector("flow-direct-command-chip")`)) === true);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16", model: "Nano Banana Pro" })`);
  check("classic image settings ok", r?.ok === true && r?.surface === "legacy", JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  let st = await call(`({
    model: window.__state.imageModel, aspect: window.__state.aspect, count: window.__state.count,
    overlays: document.querySelectorAll(".cdk-overlay-pane").length, gen: window.__generateClicks,
    trigger: document.getElementById("settings-trigger").innerText,
    chip: !!document.querySelector("flow-direct-command-chip"),
  })`);
  check("classic image applied 9:16 + Nano Banana Pro and closed", st.model === "Nano Banana Pro" && st.aspect === "9:16" && st.count === "x1" && st.overlays === 0 && st.gen === 0 && !st.chip, JSON.stringify(st));

  console.log("Scenario: classic composer video with mode switch closing overlay");
  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.1 Flash", resolution: "720p", duration: "8 s", subMode: "ingredients" })`);
  check("classic video settings ok (reopen after mode switch)", r?.ok === true && r?.surface === "legacy", JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  st = await call(`({
    mode: window.__state.mode, model: window.__state.videoModel, aspect: window.__state.aspect, sub: window.__state.subMode,
    res: window.__state.resolution, dur: window.__state.duration, count: window.__state.count,
    overlays: document.querySelectorAll(".cdk-overlay-pane").length, gen: window.__generateClicks,
    trigger: document.getElementById("settings-trigger").innerText,
  })`);
  check("classic video applied all requested settings and closed", st.mode === "video" && st.model === "Omni 1.1 Flash" && st.aspect === "9:16" && st.sub === "ingredients" && st.res === "720p" && st.dur === "8 s" && st.count === "x1" && st.overlays === 0 && st.gen === 0, JSON.stringify(st));

  console.log("Scenario: classic failures");
  await fresh();
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "21:9", model: "Nano Banana 2.1" })`);
  check("classic missing aspect -> ratio-no-encontrado:21:9", r?.ok === false && r?.error === "ratio-no-encontrado:21:9", JSON.stringify({ e: r?.error }));
  check("classic missing aspect closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "16:9", model: "Omni 1.1 Flash", resolution: "480p", duration: "8 s", subMode: "ingredients" })`);
  check("classic missing resolution -> resolucion-no-aplicada", r?.ok === false && r?.error === "resolucion-no-aplicada", JSON.stringify({ e: r?.error }));
  check("classic missing resolution closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  await fresh();
  await call(`window.__state.closeOnModeSwitch = true; window.__state.modelOptions.image = ["Nano Banana 2 Lite", "Nano Banana 2.1"];`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "16:9", model: "Nano Banana Pro" })`);
  check("classic model unavailable -> modelo-no-disponible:Nano Banana Pro", r?.ok === false && r?.error === "modelo-no-disponible:Nano Banana Pro", JSON.stringify({ e: r?.error }));
  check("classic model unavailable closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  console.log("Scenario: classic without mode toggles relies on trigger label");
  await fresh();
  await call(`window.__state.hideModeToggles = true; window.__state.mode = "video"; window.updateTrigger();`);
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.1 Flash", resolution: "720p", duration: "8 s", subMode: "ingredients" })`);
  check("classic mode-by-label video works and notes missing mode selector", r?.ok === true && (r?.notes || []).includes("modo-sin-selector"), JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  st = await call(`({ aspect: window.__state.aspect, res: window.__state.resolution, dur: window.__state.duration, overlays: document.querySelectorAll(".cdk-overlay-pane").length, gen: window.__generateClicks })`);
  check("classic mode-by-label applied 9:16 / 720p / 8 s and closed", st.aspect === "9:16" && st.res === "720p" && st.dur === "8 s" && st.overlays === 0 && st.gen === 0, JSON.stringify(st));

  await fresh();
  await call(`window.__state.hideModeToggles = true; window.__state.mode = "video"; window.updateTrigger();`);
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.2 Flash", duration: "8 s", subMode: "ingredients" })`);
  check("classic Omni 1.2 without slider refuses duration safely", r?.ok === false && r?.error === "duracion-no-aplicada:8 s", JSON.stringify({ ok: r?.ok, error: r?.error }));
  check("classic Omni 1.2 duration refusal closes pane without generating", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0 && (await call(`window.__generateClicks`)) === 0);
} catch (e) {
  fail++; failures.push("exception: " + e.stack); console.error("EXCEPTION", e);
} finally {
  await browser.close();
  server.close();
}
console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log("FAILURES:\n" + failures.join("\n"));
process.exitCode = fail ? 1 : 0;
