import { startServer, launchBrowser } from "./ff-qa-lib.mjs";
import { AGENT_HTML } from "./agent-fixture.mjs";

const PROJECT = decodeURIComponent(new URL("../../", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const { server, base } = await startServer(PROJECT, { agent: AGENT_HTML });
const browser = await launchBrowser();
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; failures.push(name + (extra ? ": " + extra : "")); console.log("  FAIL", name, extra); }
}

async function fresh(variant, sabotage = null) {
  await browser.navigate(`${base}/page/agent`);
  await browser.evaluate(`(async () => {
    window.__sentMessages = [];
    window.__storage = {};
    window.chrome = {
      runtime: {
        getURL: (p) => location.origin + "/" + p,
        sendMessage: (msg, cb) => {
          window.__sentMessages.push(msg);
          if (cb) setTimeout(() => cb({ ok: false, error: "no-bg" }), 0);
        },
        onMessage: { addListener: (fn) => { window.__msgListener = fn; } },
        lastError: null,
      },
      storage: { local: {
        get: async (key) => key ? { [key]: (window.__storage || {})[key] } : { ...(window.__storage || {}) },
        set: async (obj) => { window.__storage = { ...(window.__storage || {}), ...obj }; },
      } },
    };
    window.setup(${JSON.stringify(variant)});
    window.__state.sabotageAfterClose = ${JSON.stringify(sabotage)};
    await import("/content/flow-agent.js");
  })()`);
}
const call = (expr) => browser.evaluate(expr);
const state = () => call(`({
  panelOpen: window.__state.panelOpen, panelStuck: window.__state.panelStuck,
  chipKind: window.__state.chipKind, chipPressed: window.__state.chipPressed,
  closeClicks: window.__state.closeClicks, chipClicks: window.__state.chipClicks,
  decoyClicks: window.__state.decoyClicks, agentActionClicks: window.__state.agentActionClicks,
  settingsOpened: window.__state.settingsOpened, generateClicks: window.__state.generateClicks,
  promptText: window.__state.promptText, pastes: window.__state.pastes,
  imageModel: window.__state.imageModel, aspect: window.__state.aspect, count: window.__state.count,
  triggerHidden: document.getElementById("settings-trigger").hidden,
  triggerText: document.getElementById("settings-trigger").innerText,
  overlays: document.querySelectorAll(".cdk-overlay-pane").length,
  generateDisabled: document.getElementById("generate-btn").disabled,
  promptBoxDisplay: getComputedStyle(document.getElementById("prompt-box")).display,
  nav: window.__navRailClicked,
})`);
const sent = (type) => call(`window.__sentMessages.filter((m) => m.type === ${JSON.stringify(type)})`);
const genOnce = (opts) => call(`window.__flowAgent.generateOnce("Un gato astronauta", 30, ${JSON.stringify(opts)})
  .then(() => ({ ok: true })).catch((e) => ({ ok: false, error: e.message, paso: e.diag?.paso || null }))`);

try {
  console.log("Scenario: agent panel close (right_panel_close) + chip toggle + full generateOnce pre-click");
  await fresh("panel_chip");
  check("initial composer agent_panel", (await call(`window.__flowAgent.composerKindNow()`)) === "agent_panel");
  let r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16", model: "Nano Banana Pro" })`);
  check("direct settings call while agent panel open -> modo-agente-activo", r?.ok === false && r?.error === "modo-agente-activo", JSON.stringify(r));
  let st = await state();
  check("blocked direct settings call touches nothing", st.closeClicks === 0 && st.settingsOpened === 0 && st.overlays === 0, JSON.stringify(st));

  r = await genOnce({ mode: "image", aspectRatio: "9:16", model: "Nano Banana Pro" });
  check("generateOnce recovers agent mode, applies settings, inserts prompt, reaches trusted click", r?.ok === false && /^clic-generar-fallo:/.test(r?.error || ""), JSON.stringify(r));
  st = await state();
  check("panel closed once, chip unpressed, decoy attachment close never clicked",
    st.panelOpen === false && st.closeClicks === 1 && st.decoyClicks === 0 && st.chipClicks === 1 && st.chipPressed === false, JSON.stringify(st));
  check("migrated settings applied: Nano Banana Pro / 9:16 / x1 and pane closed",
    st.imageModel === "Nano Banana Pro" && st.aspect === "9:16" && st.count === "x1" && st.overlays === 0 && st.settingsOpened === 1, JSON.stringify(st));
  check("agent composer restored visible with trigger visible",
    st.promptBoxDisplay !== "none" && st.triggerHidden === false && /Nano Banana Pro/.test(st.triggerText), JSON.stringify(st));
  check("prompt pasted into composer and Generate enabled; no DOM Generate click",
    st.promptText === "Un gato astronauta" && st.pastes === 1 && st.generateDisabled === false && st.generateClicks === 0, JSON.stringify(st));
  let clicks = await sent("TRUSTED_CLICK");
  check("exactly one trusted click request (the Generate button), nav untouched",
    clicks.length === 1 && st.nav === false, JSON.stringify({ clicks, nav: st.nav }));
  let keys = await sent("TRUSTED_KEY");
  check("trusted keys allowlist only Escape", keys.every((m) => m.key === "Escape") && keys.length >= 1, JSON.stringify(keys));

  console.log("Scenario: agent panel close (close) + flow-agent-mode-switch (decoy agent-action-button ignored)");
  await fresh("panel_switch");
  check("initial composer agent_panel (switch fixture)", (await call(`window.__flowAgent.composerKindNow()`)) === "agent_panel");
  r = await call(`window.__flowAgent.ensureAgentModeOff()`);
  check("ensureAgentModeOff closes panel and turns switch off", r === true, String(r));
  st = await state();
  check("switch variant: close/decoy/chip clicks correct, decoy agent-action-button untouched",
    st.closeClicks === 1 && st.decoyClicks === 0 && st.chipClicks === 1 && st.agentActionClicks === 0 && st.chipKind === "switch" && st.chipPressed === false && st.panelOpen === false, JSON.stringify(st));
  check("after switch off composer classifies classic with trigger visible", (await call(`window.__flowAgent.composerKindNow()`)) === "classic" && st.triggerHidden === false, JSON.stringify({ triggerHidden: st.triggerHidden }));
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "4:3", model: "Nano Banana Pro" })`);
  check("migrated settings without direct chip ok (mode radios path)", r?.ok === true && r?.surface === "migrated", JSON.stringify({ ok: r?.ok, error: r?.error, notes: r?.notes }));
  st = await state();
  check("switch-variant settings applied and closed with zero Generate clicks",
    st.aspect === "4:3" && st.imageModel === "Nano Banana Pro" && st.overlays === 0 && st.generateClicks === 0, JSON.stringify(st));

  console.log("Scenario: ambiguous panel close buttons (two) never guesses");
  await fresh("panel_two_closes");
  r = await call(`window.__flowAgent.ensureAgentModeOff()`);
  st = await state();
  check("two close buttons -> false and zero clicks", r === false && st.closeClicks === 0 && st.decoyClicks === 0 && st.panelOpen === true, JSON.stringify({ r, st }));
  r = await genOnce({ mode: "image", aspectRatio: "16:9", model: "Nano Banana Pro" });
  st = await state();
  check("generateOnce reports modo-agente-activo without spending", r?.error === "modo-agente-activo" && st.settingsOpened === 0 && st.generateClicks === 0 && st.promptText === "" && (await sent("TRUSTED_CLICK")).length === 0, JSON.stringify({ r, clicks: (await sent("TRUSTED_CLICK")).length }));
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "9:16", model: "Nano Banana Pro" })`);
  st = await state();
  check("ensureGenerationSettings with open panel -> modo-agente-activo, zero overlays", r?.ok === false && r?.error === "modo-agente-activo" && st.overlays === 0 && st.settingsOpened === 0, JSON.stringify(r));

  console.log("Scenario: stuck panel and stuck switch");
  await fresh("panel_stuck");
  r = await genOnce({ mode: "image", aspectRatio: "16:9", model: "Nano Banana Pro" });
  st = await state();
  check("stuck panel: generateOnce -> modo-agente-activo, no settings/generate", r?.error === "modo-agente-activo" && st.panelOpen === true && st.closeClicks === 1 && st.settingsOpened === 0 && st.generateClicks === 0 && st.promptText === "", JSON.stringify(r));
  check("stuck panel: one trusted click fallback attempted, none succeeded", (await sent("TRUSTED_CLICK")).length === 1, JSON.stringify(await sent("TRUSTED_CLICK")));

  await fresh("switch_stuck");
  r = await genOnce({ mode: "image", aspectRatio: "16:9", model: "Nano Banana Pro" });
  st = await state();
  check("stuck switch: generateOnce -> modo-agente-activo, chip stays pressed", r?.error === "modo-agente-activo" && st.chipPressed === true && st.chipClicks === 1 && st.settingsOpened === 0 && st.generateClicks === 0 && st.promptText === "", JSON.stringify(r));
  check("stuck switch: one trusted click fallback attempted", (await sent("TRUSTED_CLICK")).length === 1, JSON.stringify(await sent("TRUSTED_CLICK")));

  console.log("Scenario: agent_only and unknown composers fail closed");
  await fresh("agent_only");
  check("agent_only classified", (await call(`window.__flowAgent.composerKindNow()`)) === "agent_only");
  r = await call(`window.__flowAgent.ensureGenerationSettings({ aspectRatio: "16:9", model: "Nano Banana Pro" })`);
  check("agent_only settings -> interfaz-flow-desconocida, no clicks", r?.ok === false && r?.error === "interfaz-flow-desconocida", JSON.stringify(r));
  r = await genOnce({ mode: "image", aspectRatio: "16:9", model: "Nano Banana Pro" });
  st = await state();
  check("agent_only generateOnce -> interfaz-flow-desconocida, no settings/generate/trusted clicks",
    r?.error === "interfaz-flow-desconocida" && st.settingsOpened === 0 && st.generateClicks === 0 && (await sent("TRUSTED_CLICK")).length === 0 && st.promptText === "", JSON.stringify({ r, trusted: (await sent("TRUSTED_CLICK")).length }));

  await fresh("unknown");
  check("unknown classified", (await call(`window.__flowAgent.composerKindNow()`)) === "unknown");
  r = await genOnce({ mode: "image", aspectRatio: "16:9", model: "Nano Banana Pro" });
  st = await state();
  check("unknown generateOnce -> interfaz-flow-desconocida, no settings/generate/trusted clicks",
    r?.error === "interfaz-flow-desconocida" && st.settingsOpened === 0 && st.generateClicks === 0 && (await sent("TRUSTED_CLICK")).length === 0, JSON.stringify(r));
  r = await call(`window.__flowAgent.ensureVideoSettings({ aspectRatio: "16:9", model: "Omni 1.2 Flash", subMode: "ingredients" })`);
  check("unknown settings -> interfaz-flow-desconocida", r?.ok === false && r?.error === "interfaz-flow-desconocida", JSON.stringify(r));

  console.log("Scenario: generateOnce final verification after settings closes");
  await fresh("panel_chip", "label");
  r = await genOnce({ mode: "image", aspectRatio: "9:16", model: "Nano Banana Pro" });
  st = await state();
  check("trigger label flips to Video after settings -> modo-imagen-no-aplicado at etiqueta",
    r?.error === "modo-imagen-no-aplicado" && r?.paso === "etiqueta", JSON.stringify(r));
  check("label mismatch: no prompt pasted, no trusted click, pane closed",
    st.promptText === "" && st.generateDisabled === true && (await sent("TRUSTED_CLICK")).length === 0 && st.overlays === 0, JSON.stringify(st));

  await fresh("panel_chip", "agentMode");
  r = await genOnce({ mode: "image", aspectRatio: "9:16", model: "Nano Banana Pro" });
  st = await state();
  check("agent mode returns right after settings -> modo-agente-activo at verificacion-agente",
    r?.error === "modo-agente-activo" && r?.paso === "verificacion-agente", JSON.stringify(r));
  check("post-settings agent mode: chip pressed and trigger hidden, no prompt/trusted click",
    st.chipPressed === true && st.triggerHidden === true && st.promptText === "" && (await sent("TRUSTED_CLICK")).length === 0, JSON.stringify(st));

  await fresh("panel_chip", "hideTrigger");
  r = await genOnce({ mode: "image", aspectRatio: "9:16", model: "Nano Banana Pro" });
  st = await state();
  check("trigger disappears after settings -> interfaz-flow-desconocida at verificacion-compositor",
    r?.error === "interfaz-flow-desconocida" && r?.paso === "verificacion-compositor", JSON.stringify(r));
  check("hidden trigger after settings: no prompt/trusted click, zero generate clicks",
    st.triggerHidden === true && st.promptText === "" && (await sent("TRUSTED_CLICK")).length === 0 && st.generateClicks === 0, JSON.stringify(st));
} catch (e) {
  fail++; failures.push("exception: " + e.stack); console.error("EXCEPTION", e);
} finally {
  await browser.close();
  server.close();
}
console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log("FAILURES:\n" + failures.join("\n"));
process.exitCode = fail ? 1 : 0;
