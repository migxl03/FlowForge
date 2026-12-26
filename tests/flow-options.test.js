import test from "node:test";
import assert from "node:assert/strict";
import {
  ratioLabel,
  ratioMatches,
  normalizeModel,
  modelMatches,
  settingsLabelMatches,
  tileOutcome,
  clickTookEffect,
  isUnusualActivityText,
  showsUnusualActivity,
  isLowPriorityModel,
  usesDurationSlider,
  durationsFor,
  coerceDuration,
  isAllowedMediaUrl,
  isFlowTabUrl,
  projectIdFromUrl,
  videoUrlPlan,
  pageCannotReadMedia,
  isAgentChipOn,
  looksLikeAgentMode,
  modeShownInLabel,
  directCommandFor,
  isDirectSurface,
  classifyComposer,
  aspectLigature,
  aspectTokenMatches,
  modelMenuHits,
  parseCountOption,
  countOptionInfo,
  durationSeconds,
  durationOptionMatches,
  resolutionMatches,
  isValidDurationSlider,
  durationSliderPlan,
  pickAgentChip,
  pickAgentPanelClose,
} from "../shared/flow-options.js";

test("ratioLabel y ratioMatches leen el último token del toggle", () => {
  assert.equal(ratioLabel("crop_16_9\n16:9"), "16:9");
  assert.equal(ratioLabel("crop_9_16 · 9:16"), "9:16");
  assert.equal(ratioMatches("crop_16_9\n16:9", "16:9"), true);
  assert.equal(ratioMatches("crop_16_9\n16:9", "9:16"), false);
});

test("normalizeModel y modelMatches ignoran emoji y avisos", () => {
  assert.equal(normalizeModel("🍌 Nano Banana 2.1\narrow_drop_down"), "Nano Banana 2.1");
  assert.equal(modelMatches("🍌 Nano Banana Pro\nDejará de estar disponible", "Nano Banana Pro"), true);
  assert.equal(modelMatches("Nano Banana 2.1", "Nano Banana Pro"), false);
});

test("settingsLabelMatches exige modo imagen, ratio, modelo y x1", () => {
  const label = "🍌 Nano Banana 2.1\ncrop_9_16\nx1";
  assert.equal(settingsLabelMatches(label, { aspectRatio: "9:16", model: "Nano Banana 2.1" }), true);
  assert.equal(settingsLabelMatches(label, { aspectRatio: "16:9", model: "Nano Banana 2.1" }), false);
  assert.equal(settingsLabelMatches(label, { aspectRatio: "9:16", model: "Nano Banana Pro" }), false);
  assert.equal(settingsLabelMatches("🍌 Nano Banana 2.1\ncrop_9_16\nx2", { aspectRatio: "9:16" }), false);
  assert.equal(settingsLabelMatches("Video · 720p · 8 s", { aspectRatio: "9:16" }), false);
});

test("tileOutcome y clickTookEffect", () => {
  assert.equal(tileOutcome({ hasImg: false, loading: true }), "pending");
  assert.equal(tileOutcome({ hasImg: true, loading: false }), "done");
  assert.equal(tileOutcome({ hasImg: false, loading: false }), "failed");
  assert.equal(clickTookEffect({ newPending: true }), true);
  assert.equal(clickTookEffect({ newError: true }), true);
  assert.equal(clickTookEffect({ boxText: "  " }), true);
  assert.equal(clickTookEffect({ boxText: "texto" }), false);
});

test("detección de actividad inusual sin confundir el prompt", () => {
  assert.equal(isUnusualActivityText("Hemos detectado actividad inusual"), true);
  assert.equal(isUnusualActivityText("unusual activity detected"), true);
  assert.equal(isUnusualActivityText("todo bien"), false);
  assert.equal(showsUnusualActivity("tarjeta actividad inusual", "actividad inusual"), false);
  assert.equal(showsUnusualActivity("otra cosa actividad inusual", ""), true);
});

test("modelos y duración de vídeo", () => {
  assert.equal(isLowPriorityModel("Veo 3.1 - Lite [Lower Priority]"), true);
  assert.equal(isLowPriorityModel("Veo 3.1 - Fast"), false);
  assert.equal(usesDurationSlider("Omni 1.2 Flash"), true);
  assert.equal(usesDurationSlider("Omni 1.1 Flash"), false);
  assert.ok(durationsFor("Omni 1.1 Flash").includes("8 s"));
  assert.equal(coerceDuration("99 s", "Omni 1.1 Flash"), "10 s");
});

test("URLs de medios: solo https de Google o data: de imagen/vídeo", () => {
  assert.equal(isAllowedMediaUrl("data:image/png;base64,AAAA"), true);
  assert.equal(isAllowedMediaUrl("data:video/mp4;base64,AAAA"), true);
  assert.equal(isAllowedMediaUrl("data:text/html,<script>"), false);
  assert.equal(isAllowedMediaUrl("https://flow-content.google/video/x"), true);
  assert.equal(isAllowedMediaUrl("https://foo.googleusercontent.com/x"), true);
  assert.equal(isAllowedMediaUrl("https://evil.example/x"), false);
  assert.equal(isAllowedMediaUrl("http://flow.google.com/x"), false);
  assert.equal(isAllowedMediaUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedMediaUrl(null), false);
});

test("isFlowTabUrl solo acepta la pestaña exacta de Flow", () => {
  assert.equal(isFlowTabUrl("https://flow.google.com/project/abc"), true);
  assert.equal(isFlowTabUrl("https://flow.google.com.evil.example/"), false);
  assert.equal(isFlowTabUrl("http://flow.google.com/"), false);
  assert.equal(isFlowTabUrl("no-es-url"), false);
});

test("projectId, plan de vídeo y lectura de /asb/", () => {
  assert.equal(projectIdFromUrl("https://flow.google.com/project/abc123?x=1"), "abc123");
  assert.equal(projectIdFromUrl("https://flow.google.com/"), null);
  assert.deepEqual(videoUrlPlan({ mobile: true }), ["abrir"]);
  assert.deepEqual(videoUrlPlan({ mobile: false }), ["hover", "abrir"]);
  assert.equal(pageCannotReadMedia("https://flow.google.com/asb/x"), true);
  assert.equal(pageCannotReadMedia("https://flow-content.google/video/x"), false);
  assert.equal(pageCannotReadMedia("no-es-url"), false);
});

test("detección de modo Agente", () => {
  assert.equal(isAgentChipOn({ pressed: "true" }), true);
  assert.equal(isAgentChipOn({ cls: "agent-mode-chip chip-checked" }), true);
  assert.equal(isAgentChipOn({}), false);
  assert.equal(isAgentChipOn(null), false);
  assert.equal(looksLikeAgentMode({ hasModeToggle: false, settingsLabel: "" }), true);
  assert.equal(looksLikeAgentMode({ hasModeToggle: true, settingsLabel: "" }), false);
  assert.equal(looksLikeAgentMode({ hasModeToggle: false, settingsLabel: "Agente" }), false);
  assert.equal(modeShownInLabel("Vídeo · 720p", { video: true }), true);
  assert.equal(modeShownInLabel("🍌 Nano Banana", { video: false }), true);
  assert.equal(modeShownInLabel("🍌 Nano Banana", { video: true }), false);
});

test("comandos directos y clasificación de compositores (0.8.26)", () => {
  assert.equal(directCommandFor("image"), "image");
  assert.equal(directCommandFor("video", { subMode: "ingredients" }), "videocam");
  assert.equal(directCommandFor("video", { subMode: "frames" }), "motion_blur");
  assert.equal(isDirectSurface({ directChip: true }), true);
  assert.equal(isDirectSurface({ agentCentric: true, gear: true, triggerAttached: true, togglePresent: false }), true);
  assert.equal(isDirectSurface({ agentCentric: true, gear: true, triggerAttached: true, togglePresent: true }), false);
  assert.equal(isDirectSurface({ agentCentric: true, gear: true, triggerAttached: false }), false);
  assert.equal(isDirectSurface({ agentCentric: false, gear: true, triggerAttached: true }), false);
  assert.equal(isDirectSurface({ directChip: true, togglePresent: true }), true);
  assert.equal(classifyComposer({ panelVisible: true, togglePressed: true, triggerVisible: true }), "agent_panel");
  assert.equal(classifyComposer({ togglePressed: true, triggerVisible: true }), "agent_mode");
  assert.equal(classifyComposer({ triggerAttached: true, togglePresent: false, directCommandAnchor: true }), "direct_command");
  assert.equal(classifyComposer({ triggerAttached: true, triggerVisible: true, togglePresent: true }), "classic");
  assert.equal(classifyComposer({ triggerAttached: true, triggerVisible: false, togglePresent: false, agentOnlyAnchor: true }), "agent_only");
  assert.equal(classifyComposer({ triggerAttached: true, triggerVisible: false, togglePresent: true, directCommandAnchor: true }), "unknown");
  assert.equal(classifyComposer({}), "unknown");
});

test("aspecto por ligadura y token entero", () => {
  assert.equal(aspectLigature("16:9"), "crop_16_9");
  assert.equal(aspectLigature("4:3"), "crop_landscape");
  assert.equal(aspectLigature("9:16", { video: true }), "crop_9_16");
  assert.equal(aspectLigature("1:1", { video: true }), null);
  assert.equal(aspectTokenMatches("16:9 Landscape", "16:9"), true);
  assert.equal(aspectTokenMatches("21:1", "1:1"), false);
  assert.equal(aspectTokenMatches("1:16", "1:1"), false);
  assert.equal(aspectTokenMatches("1:1 Cuadrado", "1:1"), true);
  assert.equal(aspectTokenMatches("Relación 9:16", "9:16"), true);
  assert.equal(aspectTokenMatches("19:16", "9:16"), false);
});

test("matcher de modelos: Lower Priority excluido y ambigüedad detectada", () => {
  const offered = ["🍌 Nano Banana 2 Lite", "🍌 Nano Banana 2.1", "🍌 Nano Banana Pro"];
  assert.deepEqual(modelMenuHits(offered, "Nano Banana 2.1"), [1]);
  assert.deepEqual(modelMenuHits(offered, "Nano Banana 2 Lite"), [0]);
  assert.deepEqual(modelMenuHits(offered, "Nano Banana Pro"), [2]);
  assert.ok(modelMatches("[Lower Priority]\nVeo 3.1 - Lite", "Veo 3.1 - Lite [Lower Priority]"));
  assert.equal(modelMatches("Veo 3.1 - Lite", "Veo 3.1 - Lite [Lower Priority]"), false);
  const videoOffered = ["Veo 3.1 - Lite [Lower Priority]", "Veo 3.1 - Lite", "Veo 3.1 - Fast"];
  assert.deepEqual(modelMenuHits(videoOffered, "Veo 3.1 - Lite"), [1]);
  assert.deepEqual(modelMenuHits(videoOffered, "Veo 3.1 - Lite [Lower Priority]"), [0]);
  assert.deepEqual(modelMenuHits(["Nano Banana Pro", "Nano Banana Pro Plus"], "Nano Banana Pro"), [0, 1]);
  assert.equal(modelMatches("Veo 3.1 - Lite", "Veo 3.1 - Lite"), true);
  assert.equal(settingsLabelMatches("🍌 Nano Banana 2.1\n9:16\nx1", { aspectRatio: "9:16", model: "Nano Banana 2.1" }), true);
  assert.equal(settingsLabelMatches("🍌 Nano Banana 2.1\n21:1\nx1", { aspectRatio: "1:1" }), false);
});

test("cantidad: x1 localizado y rechazo de duración/resolución/ratio", () => {
  for (const s of ["x1", "x 1", "1", "1 imagen", "imagen única", "1x", "1 vez", "1-mal", "2 imágenes"]) {
    assert.ok(parseCountOption(s) != null, `debe casar: ${s}`);
  }
  assert.equal(parseCountOption("x1"), 1);
  assert.equal(parseCountOption("imagen única"), 1);
  assert.equal(parseCountOption("1-mal"), 1);
  assert.equal(parseCountOption("2 imágenes"), 2);
  for (const s of ["8 s", "10s", "8 giây", "480p", "720p", "4K", "16:9", "1:1", "1.5", "x", ""]) {
    assert.equal(parseCountOption(s), null, `no debe casar: ${s}`);
  }
  const info = countOptionInfo(["x1", "x2", "8 s"], 1);
  assert.equal(info.hasOptions, true);
  assert.equal(info.hits.length, 1);
  assert.equal(info.options.length, 2);
  assert.equal(countOptionInfo(["8 s", "720p"]).hasOptions, false);
  assert.equal(countOptionInfo(["x2", "x3"]).hits.length, 0);
});

test("duración y resolución por token entero", () => {
  assert.equal(durationSeconds("8 s"), 8);
  assert.equal(durationSeconds("info\n8s"), 8);
  assert.equal(durationSeconds("8 giây"), 8);
  assert.equal(durationSeconds("8 seg"), 8);
  assert.equal(durationSeconds("480p"), null);
  assert.equal(durationSeconds("4K"), null);
  assert.equal(durationSeconds("4x"), null);
  assert.equal(durationSeconds("16:9"), null);
  assert.equal(durationSeconds("1.5 s"), null);
  assert.equal(durationOptionMatches("8 giây", "8 s"), true);
  assert.equal(durationOptionMatches("4 s", "8 s"), false);
  assert.equal(resolutionMatches("720p", "720p"), true);
  assert.equal(resolutionMatches("720 P", "720p"), true);
  assert.equal(resolutionMatches("1360p", "360p"), false);
  assert.equal(resolutionMatches("360p", "360p"), true);
  assert.equal(resolutionMatches("x1", "720p"), false);
});

test("barra de duración Omni 1.2: escala válida, sin clamp y plan por índice", () => {
  assert.equal(isValidDurationSlider({ min: "0", max: "12", step: "1" }), true);
  assert.equal(isValidDurationSlider({ min: 0, max: 7, step: 1 }), true);
  assert.equal(isValidDurationSlider({ min: 0, max: 10, step: 1 }), false);
  assert.equal(isValidDurationSlider({ min: 1, max: 12, step: 1 }), false);
  assert.equal(isValidDurationSlider({ min: 0, max: 12, step: 2 }), false);
  assert.equal(isValidDurationSlider({}), false);
  assert.deepEqual(durationSliderPlan(8, { min: 0, max: 12, step: 1 }), { ok: true, index: 5, seconds: 8 });
  assert.equal(durationSliderPlan("12 s", { min: 0, max: 7, step: 1 }).ok, false);
  assert.equal(durationSliderPlan("12 s", { min: 0, max: 7, step: 1 }).reason, "duracion-no-ofrecida");
  assert.equal(durationSliderPlan(3, { min: 0, max: 12, step: 1 }).index, 0);
  assert.equal(durationSliderPlan(15, { min: 0, max: 12, step: 1 }).index, 12);
  assert.equal(durationSliderPlan(16, { min: 0, max: 12, step: 1 }).ok, false);
  assert.equal(durationSliderPlan(20, { min: 0, max: 12, step: 1 }).ok, false);
  assert.equal(durationSliderPlan(8, { min: 0, max: 12, step: 1, enabled: false }).ok, false);
});

test("agente: switch/chip sin confundir agent-action-button y cierre único", () => {
  const switchCand = { key: "sw", text: "Flow agent", cls: "switch", inSwitch: true };
  assert.equal(pickAgentChip([{ key: "a", text: "Ajustes", cls: "agent-action-button" }, switchCand]), switchCand);
  assert.equal(pickAgentChip([{ key: "a", text: "Ajustes", cls: "agent-action-button" }]), null);
  const chip = { key: "ch", text: "x", cls: "agent-mode-chip" };
  assert.equal(pickAgentChip([{ key: "a", text: "Agente", cls: "agent-action-button" }, chip]), chip);
  assert.equal(pickAgentChip([{ key: "t", text: "Flow agent", cls: "other" }]).key, "t");
  assert.equal(pickAgentChip([{ key: "t", text: "Agente", cls: "other" }]).key, "t");
  assert.equal(pickAgentChip([{ key: "t", text: "Agent", cls: "other" }]).key, "t");

  const close = { key: "c", label: "", icon: "right_panel_close", inPanel: true, inAgentPromptBox: false };
  assert.equal(pickAgentPanelClose([close]), close);
  assert.equal(pickAgentPanelClose([{ ...close, icon: "close" }]).icon, "close");
  assert.equal(pickAgentPanelClose([{ key: "c", label: "Cerrar", icon: "", inPanel: true }]).key, "c");
  assert.equal(pickAgentPanelClose([{ ...close, inAgentPromptBox: true }]), null);
  assert.equal(pickAgentPanelClose([close, { ...close, key: "c2", icon: "close" }]), null);
  assert.equal(pickAgentPanelClose([close, { ...close, key: "c2", icon: "info" }]), close);
});
