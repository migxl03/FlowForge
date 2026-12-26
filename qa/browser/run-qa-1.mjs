import { startServer, launchBrowser } from "./ff-qa-lib.mjs";
import { REFERENCE_AGENT_CENTRIC_HTML } from "./base-fixture.mjs";

const PROJECT = decodeURIComponent(new URL("../../", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const pages = { ref: REFERENCE_AGENT_CENTRIC_HTML };
const { server, base } = await startServer(PROJECT, pages);
const browser = await launchBrowser();
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; failures.push(name + (extra ? ": " + extra : "")); console.log("  FAIL", name, extra); }
}
async function fresh() {
  await browser.navigate(`${base}/page/ref`);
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
    window.__ff = await import("/content/flow-agent.js");
  })()`);
}

try {
  console.log("Scenario: reference direct command & migrated settings");
  await fresh();
  let r = await browser.evaluate(`window.__flowAgent.composerKindNow()`);
  check("initial composer classified direct_command", r === "direct_command", String(r));
  check("initial isDirectSurfaceNow true", await browser.evaluate(`window.__flowAgent.isDirectSurfaceNow()`) === true);

  r = await browser.evaluate(`window.__flowAgent.prepareDirectFor("image")`);
  check("prepareDirectFor image ok", r?.ok === true && r?.direct === true, JSON.stringify(r));
  check("chip active image", await browser.evaluate(`window.__activeCommand`) === "image");
  check("trigger visible after image chip", await browser.evaluate(`!document.getElementById("settings-trigger").hasAttribute("hidden")`) === true);
  check("nav rail never clicked", await browser.evaluate(`window.__navRailClicked`) === false);
  r = await browser.evaluate(`window.__flowAgent.prepareDirectFor("image")`);
  check("prepareDirectFor idempotent", r?.ok === true && r?.stage === "ya-activo", JSON.stringify(r));

  r = await browser.evaluate(`window.__flowAgent.prepareDirectFor("videocam")`);
  check("switch chip image -> videocam", r?.ok === true && (await browser.evaluate(`window.__activeCommand`)) === "videocam", JSON.stringify(r));
  r = await browser.evaluate(`window.__flowAgent.prepareDirectFor("motion_blur")`);
  check("switch chip videocam -> motion_blur", r?.ok === true && (await browser.evaluate(`window.__activeCommand`)) === "motion_blur", JSON.stringify(r));
  check("motion_blur exposes empty-chip and hides prompt-add",
    await browser.evaluate(`document.querySelectorAll("#frame-chips button.empty-chip").length === 1 && getComputedStyle(document.getElementById("prompt-add")).display === "none"`));

  // Reset to initial direct state (no chip).
  await fresh();
  r = await browser.evaluate(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16", model: "Nano Banana 2.1" })`);
  check("migrated image settings ok", r?.ok === true && r?.surface === "migrated", JSON.stringify(r));
  let state = await browser.evaluate(`({
    cmd: window.__activeCommand,
    checked916: [...document.querySelectorAll('[role=radio]')].length === 0,
    overlays: document.querySelectorAll('.cdk-overlay-pane').length,
    chip: document.querySelector('flow-direct-command-chip')?.innerText || "",
    triggerVisible: !document.getElementById('settings-trigger').hasAttribute('hidden'),
  })`);
  check("image settings left image chip and closed settings", state.cmd === "image" && state.overlays === 0 && /image/.test(state.chip) && state.triggerVisible, JSON.stringify(state));
  check("settings close sent only allowlisted keys", (await browser.evaluate(`window.__sentMessages.filter(m => m.type === 'TRUSTED_KEY' && m.key !== '/' && m.key !== 'Escape').length`)) === 0);

  // Video from fresh state (starts without chip)
  await fresh();
  r = await browser.evaluate(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.2 Flash", subMode: "ingredients" })`);
  check("migrated video settings ok without duration/resolution", r?.ok === true && r?.surface === "migrated", JSON.stringify(r));
  state = await browser.evaluate(`({ cmd: window.__activeCommand, overlays: document.querySelectorAll('.cdk-overlay-pane').length })`);
  check("video settings left videocam chip and closed pane", state.cmd === "videocam" && state.overlays === 0, JSON.stringify(state));

  // Video with duration on fixture lacking slider must fail cleanly.
  await fresh();
  r = await browser.evaluate(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.2 Flash", duration: "8 s", subMode: "ingredients" })`);
  check("video duration missing slider fails duracion-no-aplicada:8 s", r?.ok === false && r?.error === "duracion-no-aplicada:8 s", JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  state = await browser.evaluate(`({ cmd: window.__activeCommand, overlays: document.querySelectorAll('.cdk-overlay-pane').length, blockingText: document.querySelector('.cdk-overlay-pane')?.innerText || "" })`);
  check("failed duration closes settings pane and keeps correct chip", state.cmd === "videocam" && state.overlays === 0, JSON.stringify(state));

  // Frames subMode maps to /animate (motion_blur) and empty-chip.
  await fresh();
  r = await browser.evaluate(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "9:16", model: "Omni 1.2 Flash", subMode: "frames" })`);
  check("migrated frames settings ok via motion_blur", r?.ok === true && r?.surface === "migrated", JSON.stringify(r));
  state = await browser.evaluate(`({ cmd: window.__activeCommand, overlays: document.querySelectorAll('.cdk-overlay-pane').length, emptyChip: !!document.querySelector('#frame-chips button.empty-chip') })`);
  check("frames chip is motion_blur + empty-chip, no overlays", state.cmd === "motion_blur" && state.emptyChip && state.overlays === 0, JSON.stringify(state));

  // Aspect already matching + count already checked: should succeed with no unnecessary clicks.
  await fresh();
  r = await browser.evaluate(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "16:9", model: "Nano Banana 2.1" })`);
  check("migrated image defaults ok", r?.ok === true, JSON.stringify(r));

  // Model missing selector? Add model omitted => skip model, aspect only.
  await fresh();
  r = await browser.evaluate(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16" })`);
  check("image settings without model ok", r?.ok === true, JSON.stringify(r));
} catch (e) {
  fail++; failures.push("exception: " + e.stack); console.error("EXCEPTION", e);
} finally {
  await browser.close();
  server.close();
}
console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log("FAILURES:\n" + failures.join("\n"));
process.exitCode = fail ? 1 : 0;

