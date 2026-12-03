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
