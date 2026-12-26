import { startServer, launchBrowser } from "./ff-qa-lib.mjs";
import { EXTENDED_AGENT_CENTRIC_HTML } from "./extended-fixture.mjs";

const PROJECT = decodeURIComponent(new URL("../../", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const pages = { ext: EXTENDED_AGENT_CENTRIC_HTML };
const { server, base } = await startServer(PROJECT, pages);
const browser = await launchBrowser();
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; failures.push(name + (extra ? ": " + extra : "")); console.log("  FAIL", name, extra); }
}
async function fresh() {
  await browser.navigate(`${base}/page/ext`);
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
  console.log("Scenario: extended migrated settings");
  await fresh();
  let r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16", model: "Nano Banana Pro" })`);
  check("image model menu + aspect dropdown ok", r?.ok === true && r?.surface === "migrated", JSON.stringify(r));
  let st = await call(`({
    model: window.__state.settings.image.model,
    aspect: window.__state.settings.image.aspect,
    count: window.__state.settings.image.count,
    overlays: document.querySelectorAll(".cdk-overlay-pane").length,
    gen: window.__generateClicks,
    chip: window.__activeCommand,
  })`);
  check("image model/aspect persisted, pane closed, zero Generate clicks",
    st.model === "Nano Banana Pro" && st.aspect === "9:16" && st.overlays === 0 && st.gen === 0 && st.chip === "image", JSON.stringify(st));

  await fresh();
  await call(`(() => {
    const s = window.__state.settings.image;
    s.model = "Nano Banana 2 Lite"; s.aspect = "4:3"; s.count = "x2";
  })()`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "4:3", model: "Nano Banana 2.1" })`);
  check("image model menu + count x1 click ok", r?.ok === true, JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  st = await call(`({ model: window.__state.settings.image.model, count: window.__state.settings.image.count, overlays: document.querySelectorAll(".cdk-overlay-pane").length })`);
  check("image count changed to x1 and model selected", st.model === "Nano Banana 2.1" && st.count === "x1" && st.overlays === 0, JSON.stringify(st));

  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.1 Flash", resolution: "720p", duration: "10 s", subMode: "ingredients" })`);
  check("video full migrated settings (aspect, slider, resolution, count) ok", r?.ok === true && r?.surface === "migrated", JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes, diag: r?.diag?.motivo }));
  st = await call(`({
    aspect: window.__state.settings.video.aspect,
    sec: window.__state.settings.video.durationSec,
    res: window.__state.settings.video.resolution,
    count: window.__state.settings.video.count,
    label: document.querySelector(".duration-slider-value")?.textContent || null,
    overlays: document.querySelectorAll(".cdk-overlay-pane").length,
    gen: window.__generateClicks,
    chip: window.__activeCommand,
  })`);
  check("video selected 9:16 / 10 s / 720p / x1 and closed", st.aspect === "9:16" && st.sec === 10 && st.res === "720p" && st.count === "x1" && st.overlays === 0 && st.gen === 0 && st.chip === "videocam", JSON.stringify(st));

  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.2 Flash", duration: "12 s", subMode: "ingredients" })`);
  check("video model menu + 12 s slider ok", r?.ok === true, JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  st = await call(`({ model: window.__state.settings.video.model, sec: window.__state.settings.video.durationSec, aspect: window.__state.settings.video.aspect, overlays: document.querySelectorAll(".cdk-overlay-pane").length })`);
  check("video model changed to Omni 1.2, duration 12 s, 9:16, closed", st.model === "Omni 1.2 Flash" && st.sec === 12 && st.aspect === "9:16" && st.overlays === 0, JSON.stringify(st));

  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.2 Flash", subMode: "frames" })`);
  check("frames migrated settings via /animate ok", r?.ok === true, JSON.stringify({ ok: r?.ok, error: r?.error }));
  st = await call(`({ chip: window.__activeCommand, empties: document.querySelectorAll("#frame-chips button.empty-chip").length, model: window.__state.settings.video.model, overlays: document.querySelectorAll(".cdk-overlay-pane").length })`);
  check("frames left motion_blur + two empty chips, model Omni 1.2", st.chip === "motion_blur" && st.empties === 2 && st.model === "Omni 1.2 Flash" && st.overlays === 0, JSON.stringify(st));

  console.log("Scenario: composed failure paths");
  // Model unavailable
  await fresh();
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "16:9", model: "Nano Banana 99" })`);
  check("model unavailable error", r?.ok === false && r?.error === "modelo-no-disponible:Nano Banana 99", JSON.stringify({ e: r?.error }));
  check("model unavailable closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Model ambiguous (duplicate menu entry)
  await fresh();
  await call(`(() => { window.__state.modelOptions.image = ["Nano Banana Pro", "Nano Banana Pro"]; window.__state.settings.image.model = "Nano Banana 2.1"; })()`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ model: "Nano Banana Pro" })`);
  check("model ambiguous error", r?.ok === false && r?.error === "modelo-ambiguo:Nano Banana Pro", JSON.stringify({ e: r?.error }));
  check("model ambiguous closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Hidden model picker
  await fresh();
  await call(`window.__state.hideModelPicker = true`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ model: "Nano Banana 2.1" })`);
  check("hidden model picker refused without reading it", r?.ok === false && r?.error === "modelo-campo-oculto", JSON.stringify({ e: r?.error }));
  check("hidden model picker closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Menu opens, choice does not stick
  await fresh();
  await call(`(() => { window.__state.failModelApply = true; window.__state.settings.image.model = "Nano Banana 2.1"; })()`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ model: "Nano Banana Pro" })`);
  check("model apply not verified -> modelo-no-aplicado", r?.ok === false && r?.error === "modelo-no-aplicado", JSON.stringify({ e: r?.error }));
  check("model apply failure closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Aspect missing
  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "4:3", model: "Omni 1.1 Flash", subMode: "ingredients" })`);
  check("aspect missing in video menu -> ratio-no-encontrado:4:3", r?.ok === false && r?.error === "ratio-no-encontrado:4:3", JSON.stringify({ e: r?.error }));
  check("aspect missing closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Aspect apply does not stick
  await fresh();
  await call(`window.__state.failAspectApply = true`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16", model: "Nano Banana 2.1" })`);
  check("aspect apply not verified -> ratio-no-aplicado", r?.ok === false && r?.error === "ratio-no-aplicado", JSON.stringify({ e: r?.error }));
  check("aspect apply failure closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Duration above slider max
  await fresh();
  await call(`window.__state.settings.video.maxSec = 10`);
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "16:9", model: "Omni 1.2 Flash", duration: "12 s", subMode: "ingredients" })`);
  check("duration beyond slider max -> duracion-no-aplicada:12 s", r?.ok === false && r?.error === "duracion-no-aplicada:12 s", JSON.stringify({ e: r?.error }));
  check("duration failure closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Resolution missing
  await fresh();
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "16:9", model: "Omni 1.1 Flash", resolution: "480p", duration: "8 s", subMode: "ingredients" })`);
  check("resolution unavailable -> resolucion-no-aplicada", r?.ok === false && r?.error === "resolucion-no-aplicada", JSON.stringify({ e: r?.error }));
  check("resolution failure closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Count x1 missing
  await fresh();
  await call(`(() => { window.__state.countOptions = ["x2", "x3"]; window.__state.settings.image.count = "x2"; })()`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "16:9", model: "Nano Banana 2.1" })`);
  check("count x1 missing -> x1-no-encontrado", r?.ok === false && r?.error === "x1-no-encontrado", JSON.stringify({ e: r?.error }));
  check("count failure closes pane", (await call(`document.querySelectorAll(".cdk-overlay-pane").length`)) === 0);

  // Strict close failure (Escape disabled, pane refuses to close)
  await fresh();
  await call(`window.__state.failClose = true`);
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "16:9", model: "Nano Banana 2.1" })`);
  check("settings not closed -> ajustes-no-cerrados", r?.ok === false && r?.error === "ajustes-no-cerrados", JSON.stringify({ e: r?.error }));
  check("settings-not-closed does not pretend success", (await call(`window.__generateClicks`)) === 0);

  // Direct command activation failure (option click never mounts chip)
  await fresh();
  await call(`window.selectCmd = () => {}`);
  r = await call(`window.__flowAgent.prepareDirectFor("image")`);
  check("direct command activation fail -> comando-directo-fallo:image:chip", r?.ok === false && /^comando-directo-fallo:image:/.test(r?.error || ""), JSON.stringify(r));
  st = await call(`({ overlays: document.querySelectorAll(".cdk-overlay-pane").length, chip: !!document.querySelector("flow-direct-command-chip") })`);
  check("direct command fail cleans menu and leaves no chip", st.overlays === 0 && !st.chip, JSON.stringify(st));
} catch (e) {
  fail++; failures.push("exception: " + e.stack); console.error("EXCEPTION", e);
} finally {
  await browser.close();
  server.close();
}
console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log("FAILURES:\n" + failures.join("\n"));
process.exitCode = fail ? 1 : 0;
