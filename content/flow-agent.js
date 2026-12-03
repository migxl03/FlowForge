// Content script: automatiza el DOM de Google Flow para generar UNA imagen.
// Recibe MSG.GENERATE del background y responde con el resultado.
// Basado en el mapeo real de flow.google.com (ver docs/.../flow-dom-map.md).

import { SELECTORS, MODE_ICONS } from "./selectors.js";
import { MSG } from "../shared/messages.js";
import {
  ratioMatches, modelMatches, settingsLabelMatches, tileOutcome, newErrorTileAppeared, clickTookEffect, toggleLabel, videoControlsFor,
  isNewMediaUrl, mediaIdFromUrl, escapeRe, showsUnusualActivity, hasNewUnusualWarning, isUnusualActivityText,
  isAllowedMediaUrl, isAgentChipOn, pickAgentChip, pickAgentPanelClose, looksLikeAgentMode, modeShownInLabel, newTileImageForPrompt, newestNewTileIndex, tileMediaId, imageSrcForId, newestResultTile, domResultAllowed, pickDuration, isLowPriorityModel, needsLowPriorityText, directVideoUrl, finishedTileSrc, asbFullSizeUrl, pointInViewport, pickRenderedCandidate, finishedVideoThumb, prependedVideoTile, videoTileSrc, videoUrlPlan, finalVideoUrl, minWaitSec,
  usesDurationSlider, coerceDuration, sliderValueFor, labelShowsDuration,
} from "../shared/flow-options.js";
import { REJECTED_BY_FLOW, VIDEO_NOT_DOWNLOADED, IMAGE_NOT_DOWNLOADED, MODEL_UNAVAILABLE, UNUSUAL_ACTIVITY, NOT_IN_PROJECT, AGENT_MODE_ON, NEEDS_LOWER_PRIORITY, modeMissingError, GENERATE_OFFSCREEN, STOPPED, FRAMES_MODE_FAILED, DURATION_NOT_APPLIED, generationErrorCode } from "../shared/queue-model.js";
import { TIMING_DEFAULTS } from "../shared/default-config.js";
import { ensureAssets, writePromptWithRefs, failIfRightsNotice } from "./flow-refs.js";
import { prepareFrame } from "./flow-frames.js";
import { storyMedia } from "./flow-story.js";
// Anti-detection: comportamiento humano para interacciones DOM (v2.0 - mejorado)
import { 
  humanDelay, humanThinkingDelay, generateBezierPath, addJitter, HUMAN_DEFAULTS,
  gaussianNoise
} from "../shared/anti-detection.js";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
// Stop del usuario: corta las esperas del prompt en curso (se reinicia con cada GENERATE).
let aborted = false;
const sleep = (ms) => new Promise((r, j) => setTimeout(() => (aborted ? j(new Error(STOPPED)) : r()), ms));

// Delay humano para acciones DOM - usa distribución log-normal mejorada
const humanSleep = (baseMs, variance = 0.3) => humanDelay(baseMs, variance);

// Delay de "lectura/pensamiento" - distribución gamma
const humanThink = (baseMs, shape = 2) => humanThinkingDelay(baseMs, shape);

/**
 * Genera movimiento de ratón humano en el DOM (sin CDP)
 * Simula movimiento natural hacia un elemento antes de interactuar
 */
async function humanMoveToElement(el, currentPos = { x: window.innerWidth / 2, y: window.innerHeight / 2 }) {
  if (!el) return currentPos;
  const rect = el.getBoundingClientRect();
  const target = {
    x: rect.x + rect.width / 2 + gaussianNoise(2),
    y: rect.y + rect.height / 2 + gaussianNoise(2)
  };
  
  // Generar path de Bézier
  const path = generateBezierPath(currentPos, target, 15);
  
  // Simular movimiento disparando eventos mousemove
  for (const point of path) {
    const event = new MouseEvent('mousemove', {
      clientX: point.x,
      clientY: point.y,
      bubbles: true,
      cancelable: true
    });
    document.dispatchEvent(event);
    // Micro-pausa variable
    await new Promise(r => setTimeout(r, 3 + Math.random() * 5));
  }
  
  return target;
}

/**
 * Click humano en elemento DOM: movimiento natural → pausa lectura → click → pausa post-click
 */
async function humanClickElement(el) {
  if (!el) return false;
  try {
    // Scroll into view suavemente si hace falta
    const rect = el.getBoundingClientRect();
    const inView = rect.top >= 0 && rect.left >= 0 &&
                   rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
    if (!inView) {
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      await humanSleep(300, 0.3);
    }
    
    // Movimiento natural hacia el elemento
    await humanMoveToElement(el);
    
    // Focus previo
    el.focus();
    
    // Pre-click pause: "lectura visual" antes de clickear (bimodal: rápido vs deliberado)
    const isDeliberate = Math.random() < 0.7;
    await humanThink(isDeliberate ? 150 : 60, isDeliberate ? 2 : 1.5);
    
    // Click nativo con micro-jitter en coordenadas
    const clickEvent = new MouseEvent('click', {
      clientX: rect.x + rect.width / 2 + gaussianNoise(1),
      clientY: rect.y + rect.height / 2 + gaussianNoise(1),
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1
    });
    el.dispatchEvent(clickEvent);
    
    // Post-click delay: "esperar feedback visual"
    await humanSleep(isDeliberate ? 120 : 60, 0.35);
    
    // 30% probabilidad de micro-movimiento post-click (verificación visual)
    if (Math.random() < 0.3) {
      const postEvent = new MouseEvent('mousemove', {
        clientX: rect.x + rect.width / 2 + gaussianNoise(3),
        clientY: rect.y + rect.height / 2 + gaussianNoise(3),
        bubbles: true
      });
      document.dispatchEvent(postEvent);
      await humanSleep(40, 0.3);
    }
    
    return true;
  } catch {
    return false;
  }
}

/**
 * Click en botón de overlay con delay extra (los overlays tardan en responder)
 * Más deliberado que click normal
 */
async function humanClickOverlay(el) {
  if (!el) return false;
  await humanMoveToElement(el);
  el.focus();
  // Overlay click: más pausa de "lectura" antes de clickear
  await humanThink(120, 2);
  el.click();
  await humanThink(180, 2);
  return true;
}

// --- Config viva (resiliencia) ---------------------------------------------------
// Empieza en los valores de siempre y se actualiza con la config que manda el background
// en cada GENERATE (ya validada desde la configuración local). Sin config = igual que antes.
const LIVE = { timings: { ...TIMING_DEFAULTS }, videoModelsWithOptions: undefined, imageModelMarker: "Nano Banana" };
function applyConfig(cfg) {
  if (!cfg) return;
  Object.assign(SELECTORS, cfg.selectors || {}); // mismo objeto que usa todo el content script
  Object.assign(LIVE.timings, cfg.timings || {});
  if (cfg.videoModelsWithOptions) LIVE.videoModelsWithOptions = cfg.videoModelsWithOptions;
  if (cfg.imageModelMarker) LIVE.imageModelMarker = cfg.imageModelMarker;
}
const markerRe = () => new RegExp(escapeRe(LIVE.imageModelMarker), "i");

// Pide al background un clic REAL (de confianza) en unas coordenadas del viewport.
function requestTrustedClick(x, y) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: MSG.TRUSTED_CLICK, x: Math.round(x), y: Math.round(y) },
      (resp) => resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp)
    );
  });
}

// Pide al background un "hover" REAL (mouseMoved de confianza) en unas coordenadas.
function requestTrustedHover(x, y) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: MSG.TRUSTED_HOVER, x: Math.round(x), y: Math.round(y) },
      (resp) => resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp)
    );
  });
}

// --- Escritura en el editor ProseMirror -------------------------------------
// Asignar .value o execCommand NO activa el botón Generar; Flow solo registra
// el texto ante escritura real. Un evento `paste` sintético sí lo activa.
// Versión humana: simula typing con delays variables + paste final
async function insertPrompt(pm, text) {
  pm.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(pm);
  sel.removeAllRanges();
  sel.addRange(range); // seleccionar todo para que el paste reemplace lo previo

  // Simular "escritura" humana: borrar selección con backspace, luego paste
  await humanThink(100, 2);

  // Paste en chunks para simular entrada por partes (más realista para textos largos)
  const chunks = text.match(/.{1,200}/g) || [text];
  for (let i = 0; i < chunks.length; i++) {
    const dt = new DataTransfer();
    dt.setData("text/plain", i === 0 ? chunks[i] : chunks[i]); // reemplaza o añade
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    pm.dispatchEvent(ev);
    
    // Delay variable entre chunks: más realista con distribución log-normal
    if (i < chunks.length - 1) {
      // Pausa más larga en límites de párrafo
      const chunk = chunks[i];
      const endsWithParagraph = /\n\s*$/.test(chunk);
      await humanThink(endsWithParagraph ? 200 : 140, endsWithParagraph ? 2.5 : 2);
    }
  }

  // Micro-pausa final para que Flow registre el input
  await humanThink(80, 2);
}

// --- Asegurar ajustes de generación (modo Imagen + formato + modelo) ---------
// Se abre el overlay de ajustes y se fija: modo Imagen, la relación de aspecto y
// el modelo pedidos. Solo se hace clic en lo que NO esté ya seleccionado (evita
// parpadeo). Si la etiqueta del botón de ajustes ya refleja imagen+ratio+modelo,
// no se abre el overlay. (Antes había una caché de la última firma aplicada: si el
// usuario pasaba a Vídeo a mano entre lotes, se saltaba los ajustes y generaba vídeo.)
// Cierra el overlay de ajustes. Flow a veces no pone .cdk-overlay-backdrop
// (visto 2026-09-28); entonces se cierra re-pulsando el botón de ajustes.
// Foto del estado de la interfaz para la telemetría cuando algo falla (la limpia sanitizeDiag
// en el background: solo iconos/etiquetas de los controles de Flow, nunca el prompt).
function uiSnapshot(paso) {
  const chip = findAgentChip();
  return {
    paso,
    etiqueta: $(SELECTORS.settingsButton)?.innerText ?? null,
    agente: chip ? isAgentChipOn(agentChipState(chip)) : undefined,
    chipAgente: chip
      ? { tag: chip.tagName, cls: String(chip.className), t: chip.innerText, p: chip.getAttribute("aria-pressed") ?? chip.getAttribute("aria-checked") ?? chip.getAttribute("aria-selected") }
      : undefined,
    toggles: $$(SELECTORS.overlayToggleButtons).map((b) => ({
      i: b.querySelector("mat-icon")?.textContent.trim() ?? "",
      t: b.innerText,
      c: b.getAttribute("aria-checked"),
    })),
    ancho: window.innerWidth,
    alto: window.innerHeight,
    // Dónde está el botón Generar y cuántas imágenes hay adjuntas en la caja (función 001).
    botonY: (() => { const r = $(SELECTORS.generateButton)?.getBoundingClientRect(); return r ? r.y + r.height / 2 : undefined; })(),
    adjuntos: $$("img[alt='Imagen del ingrediente']").filter((i) => !i.closest(SELECTORS.batchContainer)).length, // solo la caja, no las tarjetas
    cerca: nearPromptControls(),
  };
}

// Controles a la altura de la caja del prompt (fuera del menú y de las tarjetas): dónde puso Flow
// el selector de modo si no está en el menú. Sin los que llevan imagen (referencias del usuario).
function nearPromptControls() {
  const gen = $(SELECTORS.generateButton)?.getBoundingClientRect();
  if (!gen) return undefined;
  return $$("button, [role='tab'], [role='radio'], [role='switch'], mat-button-toggle, mat-chip-option")
    .filter((e) => {
      if (e.closest(".cdk-overlay-container") || e.closest(SELECTORS.batchContainer) || e.querySelector("img")) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.bottom > gen.top - 160 && r.top < gen.bottom + 40;
    })
    .slice(0, 20)
    .map((e) => ({
      i: e.querySelector("mat-icon")?.textContent.trim() ?? "",
      k: String(e.className).split(" ")[0] || e.tagName,
      t: (e.innerText || "").slice(0, 20),
      c: e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked") ?? e.getAttribute("aria-selected"),
    }));
}
const failWith = (code, paso) => Object.assign(new Error(code), { diag: uiSnapshot(paso) });

async function closeOverlay() {
  const backdrop = $(SELECTORS.overlayBackdrop);
  if (backdrop) await humanClickElement(backdrop);
  else if ($$(SELECTORS.overlayToggleButtons).length) await humanClickElement($(SELECTORS.settingsButton));
  await humanSleep(250, 0.3);
}

async function ensureGenerationSettings({ aspectRatio, model } = {}) {
  const settings = $(SELECTORS.settingsButton);
  if (!settings) return { ok: false, error: "no-settings-button", diag: uiSnapshot("sin-boton-ajustes") };
  if (settingsLabelMatches(settings.innerText, { aspectRatio, model }, LIVE.imageModelMarker)) return { ok: true, cached: true };

  await humanClickElement(settings);
  // Esperar a que el overlay renderice DE VERDAD (la 1ª apertura puede tardar
  // >400ms). Solo esperamos los toggles: el desplegable "Nano Banana" NO existe
  // en modo Vídeo (allí es "Omni …"), así que se espera en el paso 3, ya en Imagen.
  const ready = await waitFor(() => ($$(SELECTORS.overlayToggleButtons).length > 0 ? true : null), LIVE.timings.overlayReadyMs)
    .catch(() => null);
  if (!ready) {
    const diag = uiSnapshot("overlay");
    await closeOverlay();
    return { ok: false, error: "overlay-no-abrio", diag };
  }

  const notes = [];

  // 1) Modo Imagen (obligatorio: si no se consigue, NO se genera)
  const findImgToggle = () =>
    $$(SELECTORS.overlayToggleButtons).find((b) => b.querySelector("mat-icon")?.textContent.trim() === MODE_ICONS.image);
  const imgToggle = findImgToggle();
  if (imgToggle && imgToggle.getAttribute("aria-checked") !== "true") {
    await humanClickOverlay(imgToggle);
    // Desde 2026-10-20 Flow CIERRA el menú al pasar de Vídeo a Imagen (el modo sí cambia). Si se
    // cerró, se vuelve a abrir para comprobar el modo y seguir con formato/modelo/x1.
    const closedOrChecked = () =>
      !$$(SELECTORS.overlayToggleButtons).length || findImgToggle()?.getAttribute("aria-checked") === "true";
    await waitFor(() => (closedOrChecked() ? true : null), 3000, 150).catch(() => null);
    if (!$$(SELECTORS.overlayToggleButtons).length) {
      await humanSleep(300, 0.3);
      await humanClickElement(settings);
      await waitFor(() => (findImgToggle() ? true : null), LIVE.timings.overlayReadyMs).catch(() => null);
    }
  }
  // Flow sin selector de modo en el menú pero ya en Imagen (lo dice su etiqueta): se sigue.
  const modeByLabel = !findImgToggle() && modeShownInLabel(settings.innerText, { video: false, marker: LIVE.imageModelMarker });
  // modo-sin-selector no es error real: Flow a veces no muestra el toggle pero ya está en modo Imagen
  // if (modeByLabel) notes.push("modo-sin-selector"); // Silencioso: no es error
  if (!modeByLabel && findImgToggle()?.getAttribute("aria-checked") !== "true") {
    // Sin toggle de modo y botón de ajustes vacío: modo Agente si su botón existe; si no, un menú de
    // Flow que no conocemos (no mandar a apagar un Agente que no hay). Se pausa el lote con aviso.
    const agent = looksLikeAgentMode({ hasModeToggle: !!findImgToggle(), settingsLabel: settings.innerText });
    const diag = uiSnapshot(agent ? "agente-sin-boton" : imgToggle ? "toggle-sin-marcar" : "toggle-no-encontrado");
    await closeOverlay();
    return { ok: false, error: modeMissingError({ looksAgent: agent, chipFound: !!findAgentChip() }) || "modo-imagen-no-aplicado", diag };
  }

  // 2) Relación de aspecto (16:9, 4:3, 1:1, 3:4, 9:16)
  if (aspectRatio) {
    const rBtn = $$(SELECTORS.overlayToggleButtons).find((b) => ratioMatches(b.innerText, aspectRatio));
    if (!rBtn) notes.push("ratio-no-encontrado:" + aspectRatio);
    else if (rBtn.getAttribute("aria-checked") !== "true") {
      await humanClickOverlay(rBtn);
      await humanSleep(250, 0.3);
    }
  }

  // 3) Modelo (menú desplegable: Nano Banana 2 Lite / 2 / Pro)
  if (model) {
    // Re-esperar el trigger: si antes se cambió el ratio, el overlay se re-renderiza
    // y el botón de modelo puede recrearse.
    const trigger = await waitFor(
      () => $$(SELECTORS.overlayMenuTriggers).find((e) => markerRe().test(e.innerText || "")) || null,
      3000
    ).catch(() => null);
    if (!trigger) notes.push("modelo-trigger-no-encontrado");
    else if (!modelMatches(trigger.innerText, model)) {
      await humanClickOverlay(trigger);
      // Esperar a que el menú de modelos aparezca.
      const item = await waitFor(
        () => $$(SELECTORS.overlayMenuItems).find((m) => modelMatches(m.innerText, model)) || null,
        3000
      ).catch(() => null);
      if (item) {
        await humanClickOverlay(item);
        await humanSleep(300, 0.3);
      } else {
        notes.push("modelo-no-disponible:" + model);
        await humanClickElement($(SELECTORS.overlayBackdrop));
        await humanSleep(150, 0.3);
      }
    }
  }

  // 4) Una imagen por prompt: x2/x4 gasta el doble, llega antes al límite de Flow y la
  // extensión solo descarga una.
  const x1 = $$(SELECTORS.overlayToggleButtons).find((b) => {
    const label = toggleLabel(b.innerText).toLowerCase();
    return label === "x1" || label === "x 1" || label === "1" || label.includes("imagen única") || label.includes("1 imagen");
  });
  if (!x1) {
    // x1-no-encontrado: Flow a veces no muestra el toggle x1/x2/x4; no es error crítico
    // notes.push("x1-no-encontrado"); // Silencioso: no es error
  } else if (x1.getAttribute("aria-checked") !== "true") {
    await humanClickOverlay(x1);
    await humanSleep(250, 0.3);
  }

  await closeOverlay();

  if (notes?.length) console.warn("[FlowForge] ajustes:", notes.join(", "));
  return { ok: !notes?.length, notes: notes || [] };
}

// 0.6.5: pone la barra de duración de Omni 1.2 en `label` ("7 s") y espera a que el botón de ajustes lo muestre.
// Angular escucha los eventos input/change del <input> de la barra (visto en vivo 2026-11-06; no hace falta clic real).
const settingsLabelText = () => $(SELECTORS.settingsButton)?.innerText || "";
async function setDurationSlider(label) {
  const v = sliderValueFor(label);
  if (v == null) return false;
  // Tras cambiar a Omni 1.2 el menú se re-renderiza: la barra puede tardar más de los 400 ms de espera.
  const input = await waitFor(() => $(SELECTORS.durationSlider), 3000, 150).catch(() => null);
  if (!input) return false;
  if (input.value !== String(v)) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(v));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return !!(await waitFor(() => labelShowsDuration(settingsLabelText(), label), 2000, 150).catch(() => false));
}

// --- Asegurar ajustes de VÍDEO (modo Vídeo + Ingredientes + formato + modelo [+ res/dur] + x1) ---
// La etiqueta de vídeo ("Video · 720p · 8 s") no incluye el modelo, así que no hay
// atajo: se abre el overlay y se aplica todo en cada generación.
async function ensureVideoSettings({ aspectRatio, model, resolution, duration, subMode = "ingredients" } = {}) {
  const settings = $(SELECTORS.settingsButton);
  if (!settings) return { ok: false, error: "no-settings-button", diag: uiSnapshot("sin-boton-ajustes") };
  await humanClickElement(settings);
  const ready = await waitFor(() => ($$(SELECTORS.overlayToggleButtons).length > 0 ? true : null), LIVE.timings.overlayReadyMs)
    .catch(() => null);
  if (!ready) {
    const diag = uiSnapshot("overlay");
    await closeOverlay();
    return { ok: false, error: "overlay-no-abrio", diag };
  }

  const toggles = () => $$(SELECTORS.overlayToggleButtons);
  const byIcon = (icon) => toggles().find((b) => b.querySelector("mat-icon")?.textContent.trim() === icon);
  const byLabel = (label) => toggles().find((b) => toggleLabel(b.innerText) === label);
  // Activa un toggle si no lo está y confirma aria-checked. Devuelve si quedó activo.
  const ensureOn = async (find) => {
    const b = find();
    if (!b) return false;
    if (b.getAttribute("aria-checked") !== "true") {
      await humanClickOverlay(b);
      await waitFor(() => find()?.getAttribute("aria-checked") === "true", 3000, 150).catch(() => null);
    }
    return find()?.getAttribute("aria-checked") === "true";
  };
  const notes = [];

  // 1) Modo Vídeo (obligatorio: si no se consigue, NO se genera). Flow sin selector de modo en el
  //    menú pero ya en Vídeo (lo dice su etiqueta): se sigue.
  const modeByLabel = !byIcon(MODE_ICONS.video) && modeShownInLabel(settings.innerText, { video: true, marker: LIVE.imageModelMarker });
  if (modeByLabel) notes.push("modo-sin-selector");
  if (!modeByLabel && !(await ensureOn(() => byIcon(MODE_ICONS.video)))) {
    const agent = looksLikeAgentMode({ hasModeToggle: !!byIcon(MODE_ICONS.video), settingsLabel: settings.innerText });
    const diag = uiSnapshot(agent ? "agente-sin-boton" : byIcon(MODE_ICONS.video) ? "toggle-sin-marcar" : "toggle-no-encontrado");
    await closeOverlay();
    return { ok: false, error: modeMissingError({ looksAgent: agent, chipFound: !!findAgentChip() }) || "modo-video-no-aplicado", diag };
  }
  // 2) Sub-modo: Ingredientes = texto → vídeo; Fotogramas = imagen como primer fotograma (Foto→Vídeo, 004).
  //    En Fotogramas es obligatorio (sin él la imagen no tendría dónde ir): si no se consigue, NO se genera.
  if (subMode === "frames") {
    if (!(await ensureOn(() => byIcon(MODE_ICONS.frames)))) {
      const diag = uiSnapshot("fotogramas");
      await closeOverlay();
      return { ok: false, error: FRAMES_MODE_FAILED, diag };
    }
  } else if (!(await ensureOn(() => byIcon(MODE_ICONS.ingredients)))) notes.push("ingredientes-no-aplicado");
  // 3) Formato (en vídeo solo 16:9 / 9:16)
  if (aspectRatio && !(await ensureOn(() => toggles().find((b) => ratioMatches(b.innerText, aspectRatio))))) {
    notes.push("ratio-no-aplicado:" + aspectRatio);
  }
  // 4) Modelo (menú; el trigger es el que lleva la flecha arrow_drop_down)
  if (model) {
    const trigger = await waitFor(
      () => $$(SELECTORS.overlayMenuTriggers).find((e) => /arrow_drop_down/.test(e.innerText || "")) || null,
      3000
    ).catch(() => null);
    if (!trigger) notes.push("modelo-trigger-no-encontrado");
    else if (!modelMatches(trigger.innerText, model)) {
      await humanClickOverlay(trigger);
      const item = await waitFor(
        () => $$(SELECTORS.overlayMenuItems).find((m) => modelMatches(m.innerText, model)) || null,
        3000
      ).catch(() => null);
      if (item) {
        await humanClickOverlay(item);
        await humanSleep(400, 0.3); // el overlay se re-renderiza (aparecen/desaparecen res/dur)
      } else {
        // El modelo pedido ya no existe en Flow: NO se genera con otro (sería un vídeo no
        // pedido y caro). Error permanente; se corrige la configuración local o se elige otro modelo.
        // 0.6.5: la telemetría dice qué modelo era y qué ofrecía el menú (solo nombres de Flow).
        const diag = { paso: "modelo", modelo: model, opciones: $$(SELECTORS.overlayMenuItems).map((m) => (m.innerText || "").replace(/\s+/g, " ").trim()) };
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await humanSleep(150, 0.3);
        await closeOverlay();
        return { ok: false, error: `${MODEL_UNAVAILABLE}:${model}`, diag };
      }
    }
  }
  // 5) Resolución (solo Omni) y duración (Omni y Lower Priority). 0.6.4: la duración se elige entre las que
  //    ofrece Flow para ese modelo en esa cuenta (Lower Priority no tiene 10 s → 8 s); si no hay, no se toca.
  const ctl = videoControlsFor(model, LIVE.videoModelsWithOptions);
  if (ctl.resolution && resolution && !(await ensureOn(() => byLabel(resolution)))) {
    notes.push("resolucion-no-aplicada:" + resolution);
  }
  if (duration && usesDurationSlider(model)) {
    // 0.6.5: Omni 1.2 — la duración es una barra (mat-slider). Si no queda en los segundos pedidos NO se
    // genera (Q4): con otra duración podría costar mucho más (15 s = 20 créditos).
    const label = coerceDuration(duration, model);
    if (!(await setDurationSlider(label))) {
      const diag = uiSnapshot("duracion");
      await closeOverlay();
      return { ok: false, error: `${DURATION_NOT_APPLIED}:${label}`, diag };
    }
  } else if (ctl.duration && duration) {
    const durLabel = pickDuration(duration, toggles().map((b) => toggleLabel(b.innerText)).filter((t) => /^\d+ ?s$/.test(t)));
    if (durLabel && !(await ensureOn(() => byLabel(durLabel)))) notes.push("duracion-no-aplicada:" + durLabel);
  }
  // 6) Un vídeo por prompt
  if (!(await ensureOn(() => byLabel("x1")))) notes.push("x1-no-aplicado");

  await closeOverlay();
  if (notes?.length) console.warn("[FlowForge] ajustes de vídeo:", notes.join(", "));
  return { ok: !notes?.length, notes: notes || [] };
}

// --- Detección de resultado vía red -----------------------------------------
// La cuadrícula NO se actualiza en vivo de forma fiable. La señal robusta es la
// respuesta del RPC de generación, que contiene la URL firmada de la imagen.
// page-hook.js (inyectado en el mundo de la página) intercepta ese XHR y nos
// reenvía la URL por window.postMessage. Aquí la recogemos.
function injectPageHook() {
  const s = document.createElement("script");
  s.src = chrome.runtime.getURL("content/page-hook.js");
  (document.head || document.documentElement).appendChild(s);
  s.onload = () => s.remove();
}

let imageUrlWaiters = [];
window.addEventListener("message", (e) => {
  if (e.source !== window) return;
  const d = e.data;
  if (d && d.__flowAutomator && d.url) {
    for (const w of imageUrlWaiters.slice()) w(d.url);
  }
});

// La URL que sale de la RESPUESTA de red viene SIN firma (solo `Expires`, sin
// `KeyName`/`Signature`) → da 403 al descargar. Flow firma la URL en el frontend
// al pintar el grid, así que la URL DESCARGABLE es la del <img> del grid.
// Se busca el <img> cuya src contenga el id: vale el ya cargado o, si está fuera de la
// vista (carga diferida), el que ya lleva la URL firmada (ver signedImageSrc).
// Las miniaturas de referencias de una tarjeta llevan URL de imagen igual que un resultado:
// se excluyen siempre (si no, se descargaba la foto de referencia en vez de la generada).
const isChipImg = (el) => !!el.closest(SELECTORS.ingredientChip);
const nonChipImgs = (root = document) => [...root.querySelectorAll("img")].filter((i) => !isChipImg(i));

// 0.6.4: sin puntos en Flow, el botón Generar pasa a ser un candado con «🔒 Selecciona el modelo Lower Priority
// para generar»: pulsarlo no genera nada. Se mira tras elegir el modelo y justo antes de pulsar Generar.
async function failIfNeedsLowPriority() {
  await humanSleep(300, 0.3); // Flow tarda un instante en pintar el candado tras cambiar de modelo
  if (needsLowPriorityText(document.body?.innerText || "")) throw failWith(NEEDS_LOWER_PRIORITY, "candado");
}
// 0.6.3: ids de las imágenes ya entregadas en esta sesión de la página: ninguna puede volver a ser
// el resultado de otro prompt (en la prueba de 35 se repitió la del prompt anterior).
const pastResultIds = new Set();
function rememberResult(signalId, url) {
  const tile = resultTiles().find((t) => t.src === url || asbFullSizeUrl(t.src) === url);
  for (const id of [signalId, tile?.id, mediaIdFromUrl(url)]) if (id) pastResultIds.add(id);
}
// 0.6.3: cada <img> con su id FIJO (data-media-id; el del enlace /asb/ cambia al repintarse).
const imgInfo = (i) => {
  const src = i.currentSrc || i.src || "";
  return { id: tileMediaId({ dataId: i.dataset?.mediaId, src }), src, loaded: i.complete && i.naturalWidth > 0 };
};
// Tarjetas de resultado de la cuadrícula en orden del DOM (lo nuevo arriba), sin referencias.
const resultTiles = () => $$(SELECTORS.resultTileImage).filter((i) => !isChipImg(i)).map(imgInfo);
// Ids de todo lo que hay pintado (imágenes y vídeos): por su data-media-id y por su enlace.
// 0.6.4: la cuadrícula es una lista virtual: si el usuario bajó con el scroll, la tarjeta nueva (arriba) no está
// pintada y no se reconoce (cliente: 3 imágenes «no se pudo descargar» seguidas). Se sube antes de mirar.
async function scrollGridTop() {
  const sc = $(SELECTORS.gridScroller);
  if (!sc || sc.scrollTop <= 0) return;
  // Scroll suave humano
  sc.scrollTo({ top: 0, behavior: "smooth" });
  await humanSleep(700, 0.3);
}
const gridScrollTop = () => Math.round($(SELECTORS.gridScroller)?.scrollTop || 0);
// Títulos de las tarjetas de vídeo en orden (lo nuevo arriba) y su miniatura.
const videoTilesNow = () => $$(SELECTORS.videoTile).map((t) => {
  const i = t.querySelector("img");
  return { label: (t.closest(SELECTORS.gridTile)?.getAttribute("aria-label") || "").trim(), thumb: i?.currentSrc || i?.src || "" };
});
const pageMediaIds = () => $$("img, video").flatMap((e) => [e.dataset?.mediaId, mediaIdFromUrl(e.currentSrc || e.src || "")]).filter(Boolean);

function gridImageSrc(imageId, knownIds, refIds) {
  // La imagen que dijo la red, casada por su id; si no aparece, solo la tarjeta de arriba (nueva y cargada).
  return imageSrcForId(nonChipImgs().map(imgInfo), imageId) || newestResultTile(resultTiles(), knownIds, refIds);
}
async function findGridUrl(imageId, timeoutMs, knownIds, refIds) {
  if (!imageId) return null;
  const url = await waitFor(() => gridImageSrc(imageId, knownIds, refIds), timeoutMs, 500).catch(() => null);
  if (url) return url;
  // Segunda oportunidad: llevar a la vista la tarjeta más nueva para que Flow pinte su imagen.
  await scrollGridTop();
  $(SELECTORS.batchContainer)?.scrollIntoView({ block: "center" });
  return waitFor(() => gridImageSrc(imageId, knownIds, refIds), 5000, 500).catch(() => null);
}

// Resuelve con la próxima URL del medio pedido (image|video) que llegue del hook,
// o rechaza al vencer el tiempo (o si se detecta cuota).
// strictPrompt (generación con referencias): la red NO sirve de señal. Por ella llegan también
// las miniaturas de referencia y, tras recargar la página, las URLs de imágenes viejas del
// proyecto (se tomaba una como resultado y no se descargaba la primera imagen). Solo cuenta la
// tarjeta de ESTE prompt terminada con una imagen nueva (finishedTileSrc).
// En vista de CUADRÍCULA no hay tarjeta con texto: vale una URL nueva de la red que ya esté
// pintada y no sea una referencia del prompt (refIds = data-mention-id de las menciones).
// 0.6.2: lo que había en la cuadrícula al dar timeout (solo números, para la telemetría).
function waitSnapshot(timeoutMs, knownIds, refIds) {
  const imgs = $$(SELECTORS.resultTileImage).filter((i) => !isChipImg(i));
  const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0);
  const nuevas = loaded.map((i) => imgInfo(i).id).filter((id) => id && !knownIds?.has(id) && !refIds?.has(id));
  return {
    limite: timeoutMs / 1000, tarjetas: $$(SELECTORS.batchContainer).length, imgs: imgs.length, cargadas: loaded.length,
    nuevas: nuevas.length, pendientes: $$(SELECTORS.tilePending).length, videos: $$(SELECTORS.videoTile).length,
    scroll: gridScrollTop(),
  };
}
function waitForNextMediaUrl(mode, timeoutMs, knownIds, unusualBefore = new Set(), strictPrompt = null, refIds = new Set(), videoCountBefore = null, pendingBefore = new Set(), videoLabelsBefore = []) {
  return new Promise((resolve, reject) => {
    let done = false;
    let sawNewPending = false; // 0.6.3: se vio la tarjeta «cargando» de ESTA generación
    const candidates = []; // URLs nuevas llegadas por red (solo modo estricto)
    const accept = (url) => {
      done = true;
      finish();
      resolve(url);
    };
    const onUrl = (url) => {
      if (!isNewMediaUrl(mode, url, knownIds)) return; // miniatura /image/ de un vídeo, o un medio que ya estaba
      if (done) return;
      if (strictPrompt) candidates.push(url);
      else accept(url);
    };
    const checkTile = () => {
      const tiles = $$(SELECTORS.batchContainer).map((b) => ({
        prompt: b.querySelector(SELECTORS.tilePromptText)?.textContent || "",
        pending: !!b.querySelector(SELECTORS.tilePending),
        srcs: nonChipImgs(b).map((i) => i.currentSrc || i.src || ""),
      }));
      const src = finishedTileSrc(tiles, strictPrompt, knownIds);
      if (src) return accept(src);
      if (!candidates.length) return;
      // Imágenes de las tarjetas del grid en orden (lo nuevo arriba), sin miniaturas de referencia.
      const rendered = resultTiles().map((t) => t.id).filter(Boolean); // 0.6.3: id fijo (data-media-id)
      const id = pickRenderedCandidate(candidates.map(mediaIdFromUrl), rendered, refIds);
      if (id) accept(candidates.find((u) => mediaIdFromUrl(u) === id));
    };
    imageUrlWaiters.push(onUrl);
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (done) return;
      if (strictPrompt) {
        checkTile();
        if (done) return;
      }
      // Respaldo por DOM: la red puede no entregar la URL (p. ej. en vista cuadrícula), y la imagen
      // ya está hecha en segundos → sin esto se esperaba hasta el timeout. La imagen nueva terminada
      // es la tarjeta de ARRIBA, cargada, con id fijo no conocido (y que no sea una referencia).
      // 0.6.3: nunca una de más abajo (lista virtual/repintada: se tomaba una imagen VIEJA).
      if (!sawNewPending && $$(SELECTORS.tilePending).some((p) => !pendingBefore.has(p))) sawNewPending = true;
      if (mode === "image" && domResultAllowed({ sawNewPending, elapsedMs: Date.now() - t0 })) {
        const url = newestResultTile(resultTiles(), knownIds, refIds);
        if (url) return accept(url);
      }
      // 0.6.2: Flow 20261030 ya no manda el vídeo por la red; terminó cuando aparece su tarjeta en la cuadrícula.
      if (mode === "video" && videoCountBefore != null) {
        const tilesNow = videoTilesNow();
        const thumb = finishedVideoThumb({
          thumbs: tilesNow.map((t) => t.thumb),
          countBefore: videoCountBefore,
          pending: $$(SELECTORS.tilePending).length,
          knownIds,
        }) || prependedVideoTile(videoLabelsBefore, tilesNow); // 0.6.4: proyectos grandes (lista virtual)
        if (thumb) return accept(thumb);
      }
      if (aborted) {
        done = true;
        finish();
        reject(new Error(STOPPED));
      } else if (hasNewUnusualWarning(warningCandidates(), unusualBefore)) {
        done = true;
        finish();
        reject(new Error(UNUSUAL_ACTIVITY));
      } else if (quotaVisible()) {
        done = true;
        finish();
        reject(new Error("quota"));
      } else if (Date.now() - t0 >= timeoutMs) {
        done = true;
        finish();
        const err = failWith("timeout", "espera");
        err.diag.espera = waitSnapshot(timeoutMs, knownIds, refIds); // 0.6.2: qué había al rendirse
        reject(err);
      }
    }, 700);
    function finish() {
      clearInterval(iv);
      imageUrlWaiters = imageUrlWaiters.filter((w) => w !== onUrl);
    }
  });
}

// Dónde puede salir el aviso de "actividad inusual": las tarjetas del grid y los avisos
// emergentes. Se mira el texto COMPLETO de cada uno (aunque lleve enlaces o iconos dentro)
// y la clave es el propio elemento, para comparar por identidad con los de antes de generar.
function warningCandidates() {
  const tiles = $$(SELECTORS.batchContainer).map((el) => ({
    key: el,
    text: el.textContent,
    prompt: el.querySelector(SELECTORS.tilePromptText)?.textContent || "",
  }));
  const alerts = $$('[role="alert"], .mat-mdc-snack-bar-label').map((el) => ({ key: el, text: el.textContent, prompt: "" }));
  return [...tiles, ...alerts, ...pageWarningCandidates()];
}

// En la vista CUADRÍCULA no hay .batch-container: el aviso de Google sale dentro de la miniatura y no se veía
// (el lote seguía y solo daba «tiempo agotado», visto con un cliente 2026-10-06). Se busca el texto del aviso en
// TODA la página; la clave es la tarjeta que lo contiene. Lo que esté dentro de la caja del prompt no cuenta.
let currentPrompt = "";
function pageWarningCandidates() {
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (isUnusualActivityText(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el) continue;
    const key = el.closest(`${SELECTORS.batchContainer}, flow-image-tile, flow-video-tile, [role="alert"], .mat-mdc-snack-bar-label`) || el;
    found.set(key, {
      key,
      text: key.textContent,
      prompt: key.querySelector?.(SELECTORS.tilePromptText)?.textContent || currentPrompt,
      inPrompt: !!el.closest(SELECTORS.promptInput),
    });
  }
  return [...found.values()];
}

// Elementos que YA mostraban el aviso antes de pulsar Generar (no cuentan como aviso nuevo).
function unusualWarningsNow() {
  return new Set(warningCandidates().filter((c) => showsUnusualActivity(c.text, c.prompt)).map((c) => c.key));
}

function quotaVisible() {
  // Best-effort: Flow no expone un selector estable de cuota. Buscamos texto corto de alerta.
  const alerts = [...document.querySelectorAll('[role="alert"], .mat-mdc-snack-bar-label')];
  return alerts.some((a) => /(l[íi]mite|limit|sin cr[ée]dito|no credits|quota|agotad)/i.test(a.innerText || ""));
}

// El modo "Agente" de Flow cambia los controles del prompt: se apaga antes de generar.
// Devuelve false si estaba encendido y no se pudo apagar.
// El botón se busca por su clase conocida y, si Flow la cambió, por su texto exacto
// ("Agente"/"Agent"); su estado, por aria-pressed/checked/selected o la clase (pickAgentChip,
// isAgentChipOn). Si el clic normal no lo apaga, se hace un clic real (trusted).
function findAgentChip() {
  const els = [...new Set([
    ...$$(SELECTORS.agentModeChip),
    ...$$("button, [role='button'], [role='switch'], [role='checkbox'], mat-chip-option, mat-chip"),
  ])].filter((el) => (el.innerText || "").trim().length <= 20);
  return pickAgentChip(els.map((el) => ({ key: el, text: el.innerText, cls: String(el.className) })))?.key || null;
}
function agentChipState(el) {
  return {
    pressed: el.getAttribute("aria-pressed"),
    checked: el.getAttribute("aria-checked"),
    selected: el.getAttribute("aria-selected"),
    cls: String(el.className),
  };
}
// Agente ampliado como panel lateral: Flow quita el botón «Agente» de la caja hasta cerrarlo.
const agentPanelOpen = () => !!$(SELECTORS.agentPanel);
async function closeAgentPanel() {
  if (!agentPanelOpen()) return;
  const btn = pickAgentPanelClose($$(SELECTORS.agentPanelHeaderButtons).map((b) => ({
    key: b,
    label: b.getAttribute("aria-label"),
    icon: b.querySelector("mat-icon")?.textContent ?? b.innerText,
  })))?.key;
  if (!btn) return;
  await humanClickElement(btn);
  if (await waitFor(() => !agentPanelOpen(), 2000, 150).catch(() => false)) return;
  const r = btn.isConnected ? btn.getBoundingClientRect() : null;
  if (r?.width) await requestTrustedClick(r.x + r.width / 2, r.y + r.height / 2);
  await waitFor(() => !agentPanelOpen(), 2000, 150).catch(() => null);
}
async function ensureAgentModeOff() {
  await closeAgentPanel();
  const isOn = () => { const c = findAgentChip(); return !!c && isAgentChipOn(agentChipState(c)); };
  if (!isOn()) return true;
  await humanClickOverlay(findAgentChip());
  if (await waitFor(() => !isOn(), 2000, 150).catch(() => false)) return true;
  const r = findAgentChip()?.getBoundingClientRect();
  if (r) await requestTrustedClick(r.x + r.width / 2, r.y + r.height / 2);
  await waitFor(() => !isOn(), 2000, 150).catch(() => null);
  return !isOn();
}

// --- Ciclo de una generación -------------------------------------------------
export async function generateOnce(prompt, maxTimeSec, opts = {}) {
  const video = opts.mode === "video";
  currentPrompt = String(prompt || ""); // su texto en una tarjeta no es un aviso de Google
  // Fuera de un proyecto (p. ej. en la lista de proyectos) no hay caja de prompt ni ajustes.
  if (!$(SELECTORS.promptInput) && !$(SELECTORS.settingsButton)) throw failWith(NOT_IN_PROJECT, "fuera");
  failIfRightsNotice({ failWith }); // aviso de derechos abierto: lo decide el usuario (no cerrarlo)
  if (!(await ensureAgentModeOff())) throw failWith(AGENT_MODE_ON, "agente");
  // Sin el modo pedido confirmado no se genera (evita gastar créditos en el medio equivocado).
  const applied = video
    ? await ensureVideoSettings({
        aspectRatio: opts.aspectRatio,
        model: opts.videoModel,
        resolution: opts.videoResolution,
        duration: opts.videoDuration,
        subMode: opts.frame ? "frames" : "ingredients",
      })
    : await ensureGenerationSettings({ aspectRatio: opts.aspectRatio, model: opts.model });
  if (!applied.ok) {
    const e = failWith(applied.error || "ajustes-no-aplicados", "ajustes");
    e.diag = { ...(e.diag || {}), notes: applied.notes || [] };
    throw e;
  }
  if (video) await failIfNeedsLowPriority(); // 0.6.4: sin puntos Flow pone un candado (no gastar el tiempo máximo)
  // La etiqueta del botón de ajustes ("Nano Banana … · x1" / "Video · 720p …") confirma el modo.
  // Flow puede tardar en refrescarla tras cerrar el menú: se espera hasta 2 s antes de darlo por fallido.
  const modeOk = () => markerRe().test($(SELECTORS.settingsButton)?.innerText || "") !== video;
  if (!(await waitFor(modeOk, 2000, 150).catch(() => false))) {
    throw failWith(video ? "modo-video-no-aplicado" : "modo-imagen-no-aplicado", "etiqueta");
  }
  // 0.6.5: con Omni 1.2, comprobación final ya con el menú cerrado: el botón debe mostrar los segundos pedidos.
  if (video && opts.videoDuration && usesDurationSlider(opts.videoModel)) {
    const label = coerceDuration(opts.videoDuration, opts.videoModel);
    if (!(await waitFor(() => labelShowsDuration(settingsLabelText(), label), 2000, 150).catch(() => false))) {
      throw failWith(`${DURATION_NOT_APPLIED}:${label}`, "etiqueta-duracion");
    }
  }

  const pm = $(SELECTORS.promptInput);
  if (!pm) throw failWith("no-prompt-input", "sin-prompt");
  let frameIds = [];
  if (opts.frame) {
    // Foto→Vídeo (004): imagen en «Iniciar» + prompt, verificados antes de gastar créditos.
    const deps = { $, $$, sleep, waitFor, failWith, SELECTORS, insertPrompt, isVideoLabel: () => !markerRe().test($(SELECTORS.settingsButton)?.innerText || "") };
    frameIds = await prepareFrame(pm, prompt, opts.frame, deps, opts.endFrame || null);
  } else if (opts.refs?.length) {
    // Referencias (001 imagen, 003 vídeo en modo Ingredientes): subir lo que falte y escribir con
    // menciones verificadas. La foto mencionada pasa a ser ingrediente del vídeo (visto en vivo 2026-10-06).
    const deps = { $, $$, sleep, waitFor, failWith, SELECTORS };
    await ensureAssets(opts.refs, deps);
    await writePromptWithRefs(pm, prompt, opts.refs, deps);
  } else {
    await insertPrompt(pm, prompt); // esperar a que Flow registre el texto antes de generar
  }

  // Esperar a que el botón se habilite (el registro del texto es asíncrono)
  const genBtn = await waitFor(() => {
    const b = $(SELECTORS.generateButton);
    return b && !b.disabled ? b : null;
  }, LIVE.timings.buttonEnableMs).catch(() => null);
  if (!genBtn) throw failWith("boton-generar-no-activo", "boton-generar");

  // Señal de "terminó": la respuesta de red (page-hook) llega cuando el servidor
  // tiene lista la imagen NUEVA y trae su identificador. El hook deduplica, así
  // que lo primero que llega tras pulsar es la imagen recién generada.
  // Medios que ya estaban en el grid: si Flow reenvía el listado, no son el resultado.
  // 0.6.3: también el data-media-id (fijo) y TODO lo ya descargado en esta sesión (nunca se repite).
  await scrollGridTop(); // 0.6.4: que la tarjeta nueva salga pintada (lista virtual)
  const knownIds = new Set([...pageMediaIds(), ...pastResultIds]);
  for (const id of frameIds) knownIds.add(id); // las miniaturas de los fotogramas no son el resultado
  const unusualBefore = unusualWarningsNow();
  const withRefs = !video && !!opts.refs?.length;
  // Ids de las referencias mencionadas (= uuid de su imagen): nunca son el resultado. Se leen
  // antes de pulsar Generar (después Flow vacía la caja).
  const refIds = new Set($$(SELECTORS.mentionChip).map((s) => s.getAttribute("data-mention-id")).filter(Boolean));
  // Tarjetas cargando y de error que ya había: las nuevas son de esta generación (vista Cuadrícula).
  const tilesBefore = { pending: new Set($$(SELECTORS.tilePending)), errors: new Set($$(SELECTORS.errorTile)) };
  const videoCountBefore = video ? $$(SELECTORS.videoTile).length : null; // 0.6.2: fin del vídeo por la cuadrícula
  const videoLabelsBefore = video ? videoTilesNow().map((t) => t.label) : []; // 0.6.4: vídeo nuevo arriba
  const lowPriority = video && isLowPriorityModel(opts.videoModel); // 0.6.4: cola lenta de Google
  const doneSignal = waitForNextMediaUrl(video ? "video" : "image", minWaitSec(maxTimeSec, video, { lowPriority }) * 1000, knownIds, unusualBefore, withRefs ? prompt : null, refIds, videoCountBefore, tilesBefore.pending, videoLabelsBefore);
  doneSignal.catch(() => {}); // si el clic falla, no dejar una promesa rechazada sin manejar
  // El rechazo se vigila desde ANTES del clic: uno temprano ya no se pierde.
  const rejection = watchForRejection(prompt, tilesBefore);
  rejection.promise.catch(() => {});

  // Flow exige un clic REAL (trusted) para generar; un content script no puede
  // emitirlo. Se lo pedimos al background, que lo hace vía chrome.debugger sobre
  // las coordenadas del botón (centro del rect, en CSS px del viewport).
  try {
    let rect = genBtn.getBoundingClientRect();
    const inView = (r) => pointInViewport(r.x + r.width / 2, r.y + r.height / 2, window.innerWidth, window.innerHeight);
    if (!inView(rect)) {
      // La barra de Flow puede crecer (imagen adjunta) y sacar el botón por abajo en ventanas bajas.
      genBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
      await sleep(400);
      rect = genBtn.getBoundingClientRect();
      if (!inView(rect)) throw failWith(GENERATE_OFFSCREEN, "boton-fuera");
    }
    const clickResp = await requestTrustedClick(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (!clickResp?.ok) {
      const e = failWith("clic-generar-fallo:" + (clickResp?.error || "?"), "clic");
      e.diag.error = clickResp?.error || "?"; // mensaje de Chrome (antes se perdía en la telemetría)
      throw e;
    }
    // ¿Entró el clic? Si Flow no muestra nada (sin tarjeta nueva y el prompt sigue en la caja), se
    // avisa ya en vez de esperar el máximo. NUNCA se vuelve a pulsar aquí: con Flow ocupado (justo al
    // terminar el prompt anterior) el primer clic puede tardar en verse y un segundo clic generaba dos
    // veces (visto 2026-10-27; en vídeo serían créditos dobles).
    const tookEffect = () => clickTookEffect({
      newPending: $$(SELECTORS.tilePending).some((p) => !tilesBefore.pending.has(p)),
      newError: $$(SELECTORS.errorTile).some((e) => !tilesBefore.errors.has(e)),
      boxText: $(SELECTORS.promptInput)?.innerText,
    });
    if (!(await waitFor(() => tookEffect() || null, LIVE.timings.clickEffectMs ?? 15000, 250).catch(() => null))) {
      throw failWith("clic-generar-fallo:sin-efecto", "clic-sin-efecto");
    }
    const signalUrl = await Promise.race([doneSignal, rejection.promise]);

    // La URL de la respuesta NO es descargable (viene sin firma → 403). La URL
  // válida es la del <img> del grid, que Flow firma al renderizar. Casamos por id.
  // El nombre del archivo lo fuerza el background con onDeterminingFilename (Chrome
  // ignora el filename de download() al bajar data: URLs y usa el uuid de la URL).
  const mediaId = mediaIdFromUrl(signalUrl);
  if (video) {
    // 1) La URL de la red YA viene firmada y completa (desde que el hook des-escapa los dos
    //    niveles): se descarga tal cual. Verificado en vivo 2026-10-19 (200 video/mp4).
    // 2) Respaldo: buscar el clip en el grid y hacer hover (frágil: a veces Flow no carga el
    //    <video> firmado, sobre todo tras re-pintar la lista).
    const url = directVideoUrl(signalUrl) || await findSignedVideoUrl(mediaId, knownIds);
    if (!url) throw failWith(VIDEO_NOT_DOWNLOADED, "sin-url-video"); // permanente: reintentar lo regeneraría
    const value = await readyFinalVideo(url);
    return { kind: "url", value, media: "video" };
  }
  let gridUrl = await findGridUrl(mediaId, LIVE.timings.gridUrlMs, knownIds, refIds);
  // Enlace /asb/ del grid (tamaño reducido): pedirlo a resolución completa.
  if (gridUrl) gridUrl = asbFullSizeUrl(gridUrl) || gridUrl;
  // Plan B: Flow re-pintó la lista y la imagen nueva lleva el enlace /asb/ (sin el id):
  // la tarjeta nueva con el mismo prompt, a resolución completa.
  if (!gridUrl) {
    const tiles = () => $$(SELECTORS.batchContainer).map((b) => ({
      // Con referencias la primera parte del texto es el prompt hasta la primera mención.
      prompt: b.querySelector(SELECTORS.tilePromptText)?.textContent || "",
      src: nonChipImgs(b)[0]?.src || "",
    }));
    gridUrl = await waitFor(() => newTileImageForPrompt(tiles(), prompt, knownIds, withRefs), 5000, 500).catch(() => null);
  }
  // Plan C (vista CUADRÍCULA, sin .batch-container ni texto del prompt; o lista re-pintada a /asb/):
  // la imagen generada es la tarjeta MÁS NUEVA del grid cuyo id no estaba antes de generar.
  if (!gridUrl) {
    gridUrl = await waitFor(() => newestResultTile(resultTiles(), knownIds, refIds), 6000, 500).catch(() => null);
  }
  // Sin ninguna de las tres NO se descarga la URL de la red (da 403 y se guardaba un .xml de error).
  if (!gridUrl) {
    const e = failWith(IMAGE_NOT_DOWNLOADED, "sin-url-firmada");
    // 0.6.4: qué había (¿estaba la imagen de la red en la página? ¿cuadrícula bajada con el scroll?)
    e.diag.espera = { ...waitSnapshot(0, knownIds, refIds), idEnPagina: nonChipImgs().some((i) => imgInfo(i).id === mediaId) ? 1 : 0 };
    throw e;
  }
  rememberResult(mediaId, gridUrl);
  return { kind: "url", value: gridUrl, media: "image" };
  } finally {
    rejection.stop();
  }
}

// Detecta que Flow RECHAZÓ el prompt (p. ej. por políticas) sin esperar al timeout.
// Observado en vivo (2026-09-28): la tarjeta nueva sale arriba del grid con un
// porcentaje de carga (.loading-percentage) y al terminar pasa a tener <img>. Si
// queda sin ninguno de los dos, es un rechazo. Solo se da por rechazo si ANTES la
// vimos cargando (no confundir con un rechazo viejo del mismo prompt) y si el
// estado se mantiene 3 comprobaciones seguidas (no confundir con la transición).
// Vista CUADRÍCULA (sin .batch-container ni texto del prompt en la tarjeta rechazada): una
// carga nueva seguida de un flow-error-tile nuevo es el rechazo (2 comprobaciones seguidas).
function watchForRejection(prompt, tilesBefore = { pending: new Set(), errors: new Set() }, intervalMs = 1000) {
  let timer = null;
  const promise = new Promise((_, reject) => {
    const text = prompt.trim();
    let seenPending = false, failedTicks = 0, sawNewPending = false, errorTicks = 0;
    timer = setInterval(() => {
      if ($$(SELECTORS.tilePending).some((p) => !tilesBefore.pending.has(p))) sawNewPending = true;
      const errors = $$(SELECTORS.errorTile);
      if (newErrorTileAppeared({ errorKeys: errors, errorKeysBefore: tilesBefore.errors, sawNewPending })) {
        if (++errorTicks >= 2) {
          const t = errors[0]?.textContent; // el error nuevo es el primero (lo más reciente)
          reject(new Error(isUnusualActivityText(t) ? UNUSUAL_ACTIVITY : REJECTED_BY_FLOW));
          return;
        }
      } else errorTicks = 0;
      const tile = $$(SELECTORS.batchContainer).find(
        (b) => b.querySelector(SELECTORS.tilePromptText)?.textContent.trim() === text
      );
      if (!tile) return;
      // Imagen pendiente: porcentaje. Vídeo pendiente: flow-pending-tile (sin porcentaje).
      const outcome = tileOutcome({
        hasImg: !!tile.querySelector("video") || nonChipImgs(tile).length > 0,
        loading: !!tile.querySelector(SELECTORS.tilePending),
      });
      if (outcome === "pending") { seenPending = true; failedTicks = 0; return; }
      // Solo si ANTES la vimos cargando: una tarjeta vieja del mismo prompt con el aviso no
      // es la de esta generación (al reanudar un lote pausado sigue en el grid).
      if (outcome === "failed" && seenPending && showsUnusualActivity(tile.textContent, text)) {
        reject(new Error(UNUSUAL_ACTIVITY));
        return;
      }
      failedTicks = outcome === "failed" && seenPending ? failedTicks + 1 : 0;
      if (failedTicks >= 3) reject(new Error(REJECTED_BY_FLOW));
    }, intervalMs);
  });
  return { promise, stop: () => clearInterval(timer) };
}

// La URL del vídeo que llega por red viene sin firma (403). La firmada solo aparece
// en el <video> de la tarjeta tras un hover REAL (los eventos sintéticos no sirven,
// verificado 2026-09-28). La tarjeta se reconoce por el uuid en su miniatura.
// id = uuid del vídeo (de la señal de red): se exige /video/<id>. matchId null = la tarjeta se
// encontró por posición (la más nueva), así que vale cualquier /video/ firmado de ESA tarjeta.
// 0.6.2: Flow 20261030 pone en el <video> un enlace /asb/ (redirige a googlevideo.com): también vale.
function signedVideoSrc(tile, matchId) {
  const v = tile.querySelector("video");
  return videoTileSrc(v?.currentSrc || v?.src || "", matchId);
}
// 0.6.4: ¿ya existe el mp4 definitivo (formato 22)? Un <video> fuera de la vista lee solo sus metadatos:
// si aún no existe, Google responde error enseguida (visto en vivo con un formato inexistente: ~0,3 s).
function videoUrlLoads(src, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;opacity:0;pointer-events:none";
    const done = (ok) => { clearTimeout(timer); v.removeAttribute("src"); v.load(); v.remove(); resolve(ok); };
    const timer = setTimeout(() => done(false), timeoutMs);
    v.onloadedmetadata = () => done(v.duration > 0);
    v.onerror = () => done(false);
    v.src = src;
    document.body.appendChild(v);
  });
}

// Si el mp4 definitivo (22) ya existe se usa; si no, el enlace de siempre al momento. 0.6.3.2 esperaba hasta
// 6 min al 22 y la historia se quedaba minutos en «haciendo vídeo» (prueba del usuario 2026-11-03); desde
// 0.6.3.3 el vídeo se baja como el reproductor de la página, que acepta el formato que haya.
async function readyFinalVideo(url, maxMs = 0) {
  const final = finalVideoUrl(url);
  if (!final) return url;
  const end = Date.now() + maxMs;
  for (;;) {
    if (await videoUrlLoads(final)) return final;
    if (Date.now() + 10000 > end) {
      console.warn("[FlowForge] el vídeo definitivo (22) no llegó a tiempo; se usa el enlace original");
      return url;
    }
    await humanSleep(10000, 0.2);
  }
}

async function findSignedVideoUrl(id, knownIds) {
  if (!id) return null;
  const videoTiles = () => $$(SELECTORS.videoTile);
  // 1) Por id: la tarjeta cuya miniatura trae el id (caso fresco: flow-content con uuid).
  let tile = await waitFor(
    () => videoTiles().find((t) => (t.querySelector("img")?.src || "").includes(id)) || null,
    LIVE.timings.videoTileMs,
    500
  ).catch(() => null);
  let matchId = id;
  // 2) Fallback: el grid se re-pintó a /asb/ (la miniatura ya no trae el id) → la tarjeta MÁS
  //    NUEVA cuya miniatura no estaba antes de generar. Antes esto daba «vídeo no se pudo descargar».
  if (!tile) {
    const idx = await waitFor(() => {
      const thumbs = videoTiles().map((t) => { const i = t.querySelector("img"); return i?.currentSrc || i?.src || ""; });
      const n = newestNewTileIndex(thumbs, knownIds);
      return n >= 0 ? n : null;
    }, 6000, 500).catch(() => null);
    if (idx == null) return null;
    tile = videoTiles()[idx] || null;
    matchId = null; // encontrada por posición: aceptar cualquier /video/ firmado de ESA tarjeta
  }
  if (!tile) return null;
  const plan = videoUrlPlan({ mobile: !!tile.querySelector(".container.mobile") });
  if (plan.includes("hover")) {
    for (let attempt = 0; attempt < 2; attempt++) {
      tile.scrollIntoView({ block: "center", behavior: "smooth" });
      await humanSleep(400, 0.3);
      const r = tile.getBoundingClientRect();
      await requestTrustedHover(r.x + r.width / 2, r.y + r.height / 2);
      const url = await waitFor(() => signedVideoSrc(tile, matchId), LIVE.timings.signedVideoMs, 500).catch(() => null);
      if (url) return url;
    }
  }
  return plan.includes("abrir") ? videoUrlFromDetail(tile) : null;
}

// Abre la tarjeta del vídeo (vista de detalle de Flow), lee el enlace firmado de su <video> y vuelve a
// la cuadrícula. Es lo mismo que haría el usuario a mano; no gasta créditos (verificado en vivo 2026-11-04).
async function videoUrlFromDetail(tile) {
  const gridPath = location.pathname;
  tile.scrollIntoView({ block: "center", behavior: "smooth" });
  await humanSleep(400, 0.3);
  const r = tile.getBoundingClientRect();
  const click = await requestTrustedClick(r.x + r.width / 2, r.y + r.height / 2);
  if (!click?.ok) return null;
  try {
    return await waitFor(() => location.pathname.includes("/edit/")
      && [...document.querySelectorAll("video")].map((v) => videoTileSrc(v.currentSrc || v.src || "", null)).find(Boolean),
    15000, 500).catch(() => null);
  } finally {
    if (location.pathname !== gridPath) {
      history.back();
      await waitFor(() => location.pathname === gridPath && $$(SELECTORS.gridTile).length > 0, 10000, 300).catch(() => {});
      await humanSleep(800, 0.3);
    }
  }
}

// Espera hasta que predicate() devuelva un valor truthy o venza el timeout.
function waitFor(predicate, timeoutMs, intervalMs = 700) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      let val;
      try {
        val = predicate();
      } catch (e) {
        return reject(e);
      }
      if (val) return resolve(val);
      if (aborted) return reject(new Error(STOPPED));
      if (Date.now() - start >= timeoutMs) return reject(new Error("timeout"));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

// --- Puente de mensajes con el background -----------------------------------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === MSG.PING) {
    sendResponse({ ok: true });
    return; // respuesta síncrona
  }
  if (msg.type === MSG.ABORT_GENERATION) {
    aborted = true;
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === MSG.STORY_MEDIA) {
    if (!isAllowedMediaUrl(msg.url)) {
      sendResponse({ ok: false, error: "url-no-permitida" });
      return;
    }
    storyMedia(msg.url, !!msg.withFrame).then(sendResponse);
    return true; // respuesta asíncrona
  }
  if (msg.type === MSG.DIAGNOSE) {
    // Diagnóstico del estado del content script y la página
    const diag = {
      url: location.href,
      readyState: document.readyState,
      hasPromptInput: !!$(SELECTORS.promptInput),
      hasSettingsButton: !!$(SELECTORS.settingsButton),
      hasGenerateButton: !!$(SELECTORS.generateButton),
      hasBatchContainer: !!$(SELECTORS.batchContainer),
      hasGridScroller: !!$(SELECTORS.gridScroller),
      agentModeChip: !!$(SELECTORS.agentModeChip),
      agentPanelOpen: !!$(SELECTORS.agentPanel),
      settingsButtonText: $(SELECTORS.settingsButton)?.innerText || null,
      generateButtonDisabled: $(SELECTORS.generateButton)?.disabled,
      promptInputText: $(SELECTORS.promptInput)?.innerText?.slice(0, 100) || null,
      hookVersion: window.__flowAutomatorHooked || 0,
      selectorKeys: Object.keys(SELECTORS),
    };
    sendResponse({ ok: true, diag });
    return;
  }
  if (msg.type !== MSG.GENERATE) return;
  aborted = false;
  applyConfig(msg.config); // selectores/tiempos/marcadores de la config (defaults = los de siempre)
  console.log("[FlowForge] GENERATE recibido:", msg.prompt?.length ?? 0, "chars ·", msg.aspectRatio, "·", msg.model);
  generateOnce(msg.prompt, msg.maxTimeSec, {
    mode: msg.mode,
    aspectRatio: msg.aspectRatio,
    model: msg.model,
    videoModel: msg.videoModel,
    videoResolution: msg.videoResolution,
    videoDuration: msg.videoDuration,
    refs: msg.refs, // referencias (función 001)
    frame: msg.frame || null, // Foto→Vídeo (004)
    endFrame: msg.endFrame || null, // Historia: imagen final («Finalizar») de una escena de cambio
  })
    .then((imageData) => {
      console.log("[FlowForge] generación OK");
      sendResponse({ type: MSG.GENERATION_RESULT, ok: true, imageData });
    })
    .catch((err) => {
      console.error("[FlowForge] generación FALLÓ:", err.message);
      const error = generationErrorCode(err.message, aborted);
      if (error === "quota") sendResponse({ type: MSG.QUOTA_REACHED });
      else sendResponse({ type: MSG.GENERATION_RESULT, ok: false, error, diag: err.diag });
    });
  return true; // respuesta asíncrona
});

injectPageHook();
console.log("[FlowForge] flow-agent listo (listener registrado)");

// Para pruebas manuales desde la consola de Flow.
window.__flowAgent = { generateOnce, ensureGenerationSettings, ensureVideoSettings, storyMedia };
