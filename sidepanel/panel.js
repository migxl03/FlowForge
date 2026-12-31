// Centro de ayuda (0.8.1): se monta primero para que funcione también con el panel bloqueado.
const byId = (id) => document.getElementById(id);
mountHelp({ root: byId("helpCenter"), openButton: byId("helpOpen"), closeButton: byId("helpClose"), search: byId("helpSearch"), body: byId("helpBody"), empty: byId("helpEmpty") });

/* ==========================================================================
   TEMA & TOAST — Sistema de tema (oscuro/claro/sistema) + notificaciones toast
   ========================================================================== */
(function initThemeAndToast() {
  const root = document.documentElement;
  const themeSelect = document.getElementById("themeSelect");
  const themeToggle = document.getElementById("themeToggle");
  const themeIcon = document.getElementById("themeIcon");
  const toastContainer = document.getElementById("toastContainer");

  const THEMES = ["dark", "light", "system"];
  const ICONS = {
    dark: "moon",
    light: "sun",
    system: "monitor"
  };

  function applyTheme(theme) {
    if (theme === "system") {
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      root.setAttribute("data-theme", prefersDark ? "dark" : "light");
    } else {
      root.setAttribute("data-theme", theme);
    }
    updateIcons(theme);
  }

  function updateIcons(theme) {
    const iconName = ICONS[theme] || "palette";
    if (themeIcon) themeIcon.innerHTML = `<use href="#i-${iconName}"/>`;
    if (themeSelect) themeSelect.value = theme;
  }

  function getStoredTheme() {
    return localStorage.getItem("ff-theme") || "system";
  }

  function setStoredTheme(theme) {
    localStorage.setItem("ff-theme", theme);
  }

  // Inicializar
  const stored = getStoredTheme();
  applyTheme(stored);

  // Listener para cambios del sistema
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (getStoredTheme() === "system") applyTheme("system");
  });

  // Selector en cabecera
  if (themeSelect) {
    themeSelect.addEventListener("change", (e) => {
      setStoredTheme(e.target.value);
      applyTheme(e.target.value);
    });
  }

  // Toggle en cabecera
  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const current = getStoredTheme();
      const idx = THEMES.indexOf(current);
      const next = THEMES[(idx + 1) % THEMES.length];
      setStoredTheme(next);
      applyTheme(next);
      showToast(`Tema: ${next === "dark" ? "Oscuro" : next === "light" ? "Claro" : "Sistema"}`, "info");
    });
  }

  // Toast system
  window.showToast = function(message, type = "info", duration = 3500) {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    const icons = { success: "circle-check", warning: "circle-alert", error: "x-circle", info: "info-circle" };
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", `i i-${type}`);
    const use = document.createElementNS(NS, "use");
    use.setAttribute("href", `#i-${icons[type] || "info-circle"}`);
    svg.appendChild(use);
    const text = document.createElement("span");
    text.textContent = String(message ?? "");
    const close = document.createElement("button");
    close.className = "toast-close";
    close.setAttribute("aria-label", "Cerrar");
    close.textContent = "×";
    close.onclick = () => hideToast(toast);
    toast.replaceChildren(svg, text, close);
    toastContainer.appendChild(toast);
    if (duration > 0) setTimeout(() => hideToast(toast), duration);
    return toast;
  }

  function hideToast(toast) {
    if (!toast?.isConnected) return;
    toast.classList.add("hide");
    const remove = () => toast.remove();
    toast.addEventListener("animationend", remove, { once: true });
    setTimeout(remove, 400); // respaldo: con prefers-reduced-motion no hay animación
  }
})();

import { MSG, DEFAULT_SETTINGS } from "../shared/messages.js";
import { loadConfig } from "../shared/config-store.js";
import { pickValid } from "../shared/config-model.js";
import {
  ASPECT_RATIOS, MODELS, VIDEO_RATIOS, VIDEO_MODELS, VIDEO_RESOLUTIONS,
  videoControlsFor, coerceVideoRatio, maxTimeForModelChange, durationsFor, coerceDuration, durationOptionText,
} from "../shared/flow-options.js";
import { parsePrompts, errorText, hasFrame, needsEdit, MAX_FAIL_ROUNDS, runStateText } from "../shared/queue-model.js";
import { mountFrames } from "./frames-ui.js";
import { mountStory } from "./story-ui.js";
import { isActive as storyIsActive } from "../shared/story.js";
import { FRAME_VIDEO_DAILY_LIMIT } from "../shared/frames.js";
import { MIN_DELAY_SEC, restLabel } from "../shared/pacing.js";
import { getUsageToday, getFrameUsageToday, utcDay } from "../shared/local-quota.js";
import { DAILY_LIMIT } from "../shared/personal-limits.js";
import { mountReferences } from "./references-ui.js";
import { mountInstructions } from "./instructions-ui.js";
import { mountWhatsNew } from "./whats-new-ui.js";
import { mountBrake } from "./brake-ui.js";
import { mountHelp } from "./help-ui.js";
import { mountRejections } from "./reject-ui.js";
import { instructionBadge } from "../shared/instructions.js";
import { queueRefsSummary, autoTagMessage } from "../shared/references.js";

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
const icon = (name, cls = "i") => `<svg class="${cls}"><use href="#i-${name}"/></svg>`;

// --- Cuenta: vista según sesión/perfil/config --------------------------------
const VIEWS = ["view-account", "view-paused", "view-needsUpdate"];
function showView(id) { for (const v of VIEWS) $(v).hidden = (v !== id); }

// Perfil local único y contadores diarios de la extensión.
const account = { email: "Personal", freeRemaining: null, frameRemaining: null, settings: null };
function renderAccountLabel() {
  if (!account.email) return;
  const avatar = $("avatar");
  if (avatar) avatar.textContent = account.email.charAt(0).toUpperCase();
  const emailEl = $("accountEmail");
  if (emailEl) emailEl.textContent = account.email;
  const planEl = $("accountPlan");
  if (planEl) planEl.innerHTML = `<span class="badge">Personal</span>Funciones locales`;
}

// Avatar modal
function initAvatarModal() {
  const avatarBtn = $("avatarBtn");
  const avatarModal = $("avatarModal");
  const avatarClose = $("avatarClose");
  const avatarFile = $("avatarFile");
  const avatarPreview = $("avatarPreview");

  if (!avatarBtn || !avatarModal || !avatarClose || !avatarFile || !avatarPreview) return;

  // Cargar avatar guardado
  const savedAvatar = localStorage.getItem("ff-avatar");
  if (savedAvatar) {
    avatarPreview.style.backgroundImage = `url(${savedAvatar})`;
    avatarPreview.textContent = "";
  }

  avatarBtn.onclick = () => {
    avatarModal.hidden = false;
  };
  avatarClose.onclick = () => {
    avatarModal.hidden = true;
  };
  avatarModal.onclick = (e) => {
    if (e.target === avatarModal) avatarModal.hidden = true;
  };
  avatarFile.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target.result;
      localStorage.setItem("ff-avatar", dataUrl);
      avatarPreview.style.backgroundImage = `url(${dataUrl})`;
      avatarPreview.textContent = "";
      showToast("Avatar actualizado", "success");
    };
    reader.readAsDataURL(file);
  };
}

// Tarjeta «Referencias» (función 001). Al cambiar la biblioteca se repinta la cola (mapeo) y se
// revisan las marcas ✓/⚠ de las etiquetas de las instrucciones del lote (función 002).
let instrUi = null;
const refsUi = mountReferences({
  root: $("refsCard"),
  onLibraryChange: () => {
    send({ type: MSG.GET_STATE }).then(render).catch(() => {});
    instrUi?.refreshTags();
  },
});
instrUi = mountInstructions({ root: $("instrCard"), getLibrary: () => refsUi.getActive() });
mountWhatsNew({ root: $("whatsNew"), openButton: $("whatsNewOpen") }); // cartel de novedades (0.5.0)

// 0.6.2: aviso de actividad inusual (común a las tres pantallas) y confirmación antes de mandar trabajo.
const brake = mountBrake({ banner: $("brakeBanner"), dialog: $("brakeConfirm"), send });
mountRejections({ banner: $("rejectBanner") }); // 0.6.4: aviso de rechazos por políticas

// Foto→Vídeo (004): pantalla aparte (selector superior) con la cola compartida.
const framesUi = mountFrames({
  editRoot: $("frameEdit"),
  send,
  beforeGenerate: () => brake.confirmIfBraked(),
  getAccount: () => account,
  onOpenVideoSettings: () => { $("tabVideo").click(); $("tabVideo").scrollIntoView({ block: "center" }); },
});
// Historia (006): revisión paso a paso foto → vídeo; el estado llega en STATE_UPDATED (campo `story`).
const storyUi = mountStory({
  root: $("storyScreen"),
  send,
  beforeGenerate: () => brake.confirmIfBraked(),
});
const SCREEN_KEY = "faScreen";
function showScreen(name) {
  if (name !== "frames" && name !== "story") name = "scene";
  const frames = name === "frames", story = name === "story";
  $("sceneScreen").hidden = frames || story;
  $("framesCard").hidden = !frames;
  $("storyScreen").hidden = !story;
  $("view-account").classList.toggle("in-story", story);
  $("screenScene").classList.toggle("active", name === "scene");
  $("screenFrames").classList.toggle("active", frames);
  $("screenStory").classList.toggle("active", story);
  // Pestañas de pantalla: misma semántica que las de Ajustes (aria-selected + roving tabindex).
  for (const [id, on] of [["screenScene", name === "scene"], ["screenFrames", frames], ["screenStory", story]]) {
    const tab = $(id);
    if (!tab) continue;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
  }
  chrome.storage.local.set({ [SCREEN_KEY]: name }).catch(() => {});
  if (frames) framesUi.refresh();
  if (story) storyUi.refresh();
}
$("screenScene").onclick = () => showScreen("scene");
$("screenFrames").onclick = () => showScreen("frames");
$("screenStory").onclick = () => showScreen("story");
const SCREENS = ["screenScene", "screenFrames", "screenStory"];
for (const id of SCREENS) {
  $(id).addEventListener("keydown", (e) => {
    const i = SCREENS.indexOf(id);
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = SCREENS[(i + 1) % SCREENS.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = SCREENS[(i - 1 + SCREENS.length) % SCREENS.length];
    else if (e.key === "Home") next = SCREENS[0];
    else if (e.key === "End") next = SCREENS[SCREENS.length - 1];
    if (next) { e.preventDefault(); showScreen(next === "screenScene" ? "scene" : next === "screenFrames" ? "frames" : "story"); $(next).focus(); }
  });
}
chrome.storage.local.get(SCREEN_KEY).then((o) => showScreen(o?.[SCREEN_KEY])).catch(() => {});


async function refreshAccount() {
  // Modo personal: no requiere cuenta, perfil, CAPTCHA ni conexión a servicios externos.
  account.email = "Personal";
  const usage = await getUsageToday().catch(() => 0);
  const frameUsage = await getFrameUsageToday().catch(() => 0);
  account.freeRemaining = Math.max(DAILY_LIMIT - usage, 0);
  account.frameRemaining = Math.max(FRAME_VIDEO_DAILY_LIMIT - frameUsage, 0);
  showView("view-account");
  refsUi.refresh();
  renderAccountLabel();
  framesUi.refresh();
  storyUi.refresh();
  const personal = document.getElementById("personalModeLabel");
  if (personal) personal.textContent = `Modo personal · ${usage}/${DAILY_LIMIT} imágenes · ${frameUsage}/${FRAME_VIDEO_DAILY_LIMIT} vídeos hoy`;
}


// Autenticación, CAPTCHA, pagos y cierre de sesión eliminados en la edición personal.

// Poblar los desplegables una sola vez (imagen y vídeo tienen su propio formato).
function fillSelect(el, values) {
  // new Option(): el texto nunca se interpreta como HTML (los nombres proceden de la configuración local).
  if (el) el.replaceChildren(...values.map((v) => new Option(v, v)));
}
fillSelect($("ratio"), ASPECT_RATIOS);
fillSelect($("model"), MODELS);
fillSelect($("videoRatio"), VIDEO_RATIOS);
fillSelect($("videoModel"), VIDEO_MODELS);
fillSelect($("videoResolution"), VIDEO_RESOLUTIONS);
// 0.6.5: las duraciones dependen del modelo (Omni 1.2: 3–15 s con barra). Rellena el desplegable para `model`,
// deja elegida `current` (o la más cercana válida, Q3) y devuelve el valor que quedó.
let durationsModel = null;
function fillDurations(model, current) {
  const el = $("videoDuration");
  if (!el) return current;
  el.replaceChildren(...durationsFor(model).map((d) => new Option(durationOptionText(d, model), d)));
  durationsModel = model;
  el.value = coerceDuration(current, model);
  return el.value;
}
fillDurations(DEFAULT_SETTINGS.videoModel, DEFAULT_SETTINGS.videoDuration);
let modelLists = null; // listas de modelos de la config efectiva (null hasta cargarla)
let lastSettings = null; // 0.6.4: ajustes guardados (para saber de qué modelo de vídeo se viene)

const STATUS_LABEL = { pending: "EN COLA", running: "GENERANDO", done: "HECHA", error: "ERROR" };

// --- Mapeo de referencias en la cola (función 001) -------------------------------
let expanded = new Set(); // ítems con el mapeo desplegado
let activeLib = null;
let allLibs = [];
let lastQueueState = null;
let renderSeq = 0; // descarta pintados viejos si llegan dos estados seguidos

async function renderRefs(state) {
  if (!state) return;
  const seq = ++renderSeq;
  const sum = queueRefsSummary(state.queue, allLibs);
  const libById = new Map(allLibs.map((l) => [l.id, l]));
  // 0.8.1: las miniaturas se leen en paralelo (antes, una lectura de IndexedDB detrás de otra).
  const thumbs = new Map();
  const frameThumbs = new Map(); // Foto→Vídeo (004): miniatura de la imagen de cada ítem.
  await Promise.all([
    ...allLibs.flatMap((l) => l.refs.map(async (r) => { thumbs.set(r.id, await refsUi.getThumbUrl(r.imageKey).catch(() => null)); })),
    ...state.queue.filter(hasFrame).map(async (i) => { frameThumbs.set(i.id, await framesUi.thumbUrl(i.frame.imageKey).catch(() => null)); }),
  ]);
  if (seq !== renderSeq) return;
  const refsSummaryEl = $("refsSummary");
  if (refsSummaryEl) {
    refsSummaryEl.textContent = activeLib && (sum.withRefs || sum.warnings)
      ? `Biblioteca: ${activeLib.name} · ${sum.withRefs} con referencias · ${sum.without} sin` + (sum.warnings ? ` · ${sum.warnings} aviso${sum.warnings === 1 ? "" : "s"}` : "")
      : "";
  }
  const queueEl = $("queue");
  if (queueEl) {
    queueEl.innerHTML = state.queue.map((i) => {
      const reason = i.status === "error" && i.error ? `<span class="q-reason">${escapeHtml(errorText(i.error))}</span>` : "";
      const label = i.name ? `<b>${escapeHtml(i.name)}</b> — ${escapeHtml(i.prompt)}` : escapeHtml(i.prompt);
      const media = i.media === "video" ? "video" : "image"; // modo con que se añadió
      const refs = i.refs || [];
      const itemLib = libById.get(i.refsLibraryId) || null;
      const ids = new Set((itemLib?.refs || []).map((r) => r.id));
      const deleted = refs.filter((r) => !ids.has(r.refId));
      const missing = i.missingTags || [];
      const warn = deleted.length || missing.length;
      const isOpen = expanded.has(i.id) && (refs.length || missing.length);
      const badge = refs.length // imagen y vídeo (función 003)
        ? `<button type="button" class="q-refs ${warn ? "warn" : "ok"}" aria-expanded="${isOpen}">${warn ? "⚠" : "✓"} ${refs.length} ref${refs.length === 1 ? "" : "s"}</button>`
        : missing.length ? `<button type="button" class="q-refs warn" aria-expanded="${isOpen}">⚠ 0 refs</button>` : "";
      const ib = instructionBadge(i.instr); // instrucciones del lote (002)
      const styleBadge = ib ? `<span class="q-style">${escapeHtml(ib)}</span>` : "";
      const map = !isOpen ? "" :
        `<div class="q-map">` +
        refs.map((r) => `<span class="q-chip">${thumbs.get(r.refId) ? `<img src="${thumbs.get(r.refId)}" alt="">` : "⚠"}@${escapeHtml(r.tag)}` +
          (i.status === "pending" ? `<button data-rm="${escapeHtml(i.id)}|${escapeHtml(r.refId)}" aria-label="Quitar">×</button>` : "") + `</span>`).join("") +
        (i.status === "pending" && itemLib ? `<button class="q-add" data-add="${escapeHtml(i.id)}" aria-label="Añadir referencia">＋</button>` : "") +
        missing.map((t) => `<span class="q-warn">⚠ @${escapeHtml(t)} no está en «${escapeHtml(itemLib?.name || "la biblioteca")}»: se enviará como texto</span>`).join("") +
        deleted.map((r) => `<span class="q-warn">⚠ La referencia @${escapeHtml(r.tag)} ya no existe</span>`).join("") +
        `</div>`;
      // Foto→Vídeo (004): miniatura, etiqueta, intento N de 3 y, al agotarlos, Editar / Quitar.
      const fr = hasFrame(i);
      const frameBadge = fr ? `<span class="q-frame">Foto→Vídeo</span>` : "";
      const lead = !fr ? `<span class="q-media">${icon(media)}</span>`
        : frameThumbs.get(i.id) ? `<img class="q-thumb" src="${frameThumbs.get(i.id)}" alt="">` : `<span class="q-media">⚠</span>`;
      const round = fr && i.status === "error" ? `<span class="q-round">Intento ${Math.min(i.failRounds || 0, MAX_FAIL_ROUNDS)} de ${MAX_FAIL_ROUNDS}</span>` : "";
      const actions = needsEdit(i)
        ? `<span class="q-actions"><button class="btn btn-secondary" data-edit="${escapeHtml(i.id)}">Editar</button>` +
          `<button class="btn btn-ghost" data-remove="${escapeHtml(i.id)}">Quitar</button></span>` : "";
      return `<li class="status-${i.status}${isOpen ? " expanded" : ""}" data-item="${escapeHtml(i.id)}" title="${escapeHtml(i.prompt)}">` +
        `${lead}<span class="q-text">${label}${reason}${round}</span>${styleBadge}${badge}${frameBadge}${actions}` +
        `<span class="q-status">${STATUS_LABEL[i.status]}</span>${map}</li>`;
    }).join("");
    queueEl.querySelectorAll("li[data-item]").forEach((li) => {
      li.querySelector(".q-refs")?.addEventListener("click", () => {
        const id = li.dataset.item;
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
        renderRefs(lastQueueState);
      });
    });
    queueEl.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => {
      const [itemId, refId] = b.dataset.rm.split("|");
      const it = lastQueueState.queue.find((x) => x.id === itemId);
      if (it) send({ type: MSG.SET_ITEM_REFS, itemId, refs: (it.refs || []).filter((r) => r.refId !== refId) });
    }));
    queueEl.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => {
      const it = lastQueueState.queue.find((x) => x.id === b.dataset.add);
      if (!it) return;
      const used = new Set((it.refs || []).map((r) => r.refId));
      const options = (libById.get(it.refsLibraryId)?.refs || []).filter((r) => !used.has(r.id));
      if (!options.length) return;
      const pick = (prompt("Etiqueta a añadir:\n" + options.map((r) => "@" + r.tag).join("  ")) || "").trim().toLowerCase().replace(/^@/, "");
      const ref = options.find((r) => r.tag === pick);
      if (ref) send({ type: MSG.SET_ITEM_REFS, itemId: it.id, refs: [...(it.refs || []), { refId: ref.id, tag: ref.tag }] });
    }));
    queueEl.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => {
      const it = lastQueueState.queue.find((x) => x.id === b.dataset.edit);
      if (it) framesUi.openEditor(it);
    }));
    queueEl.querySelectorAll("[data-remove]").forEach((b) => (b.onclick = () => send({ type: MSG.REMOVE_ITEM, itemId: b.dataset.remove })));
  }
}

async function refreshUsageLabel() {
  const [images, frames] = await Promise.all([getUsageToday().catch(() => 0), getFrameUsageToday().catch(() => 0)]);
  account.freeRemaining = Math.max(DAILY_LIMIT - images, 0);
  account.frameRemaining = Math.max(FRAME_VIDEO_DAILY_LIMIT - frames, 0);
  const el = $("personalModeLabel");
  if (el) el.textContent = `Modo personal · ${images}/${DAILY_LIMIT} imágenes · ${frames}/${FRAME_VIDEO_DAILY_LIMIT} vídeos hoy`;
}

function render(state) {
  refreshUsageLabel();
  if (!state) return;
  const c = state.queue.reduce(
    (a, i) => ((a[i.status] = (a[i.status] || 0) + 1), a),
    { pending: 0, running: 0, done: 0, error: 0 }
  );
  const cntDone = $("cntDone"), cntPending = $("cntPending"), cntRunning = $("cntRunning"), cntError = $("cntError");
  if (cntDone) cntDone.textContent = c.done;
  if (cntPending) cntPending.textContent = c.pending;
  if (cntRunning) cntRunning.textContent = c.running;
  if (cntError) cntError.textContent = c.error;
  restUntil = state.isRunning ? state.restUntil || null : null;
  const runState = $("runState");
  if (runState) {
    runState.textContent = runStateText(state, restLabel(restUntil));
    runState.classList.toggle("running", !!state.isRunning);
  }
  // Aviso del panel. Si el lote se pausó por algo que el usuario debe arreglar en Flow
  // (modo Agente, fuera de un proyecto, etc.), se destaca como «Acción necesaria» con rótulo
  // y se trae a la vista una vez, para que no pase desapercibido (antes la gente lo reintentaba
  // sin verlo y creía que la app estaba rota).
  const errEl = $("error");
  // Sin aviso del lote, se muestra el rechazo de la última orden (p. ej. «Hay una historia en marcha…»).
  const errText = (state.lastError && !state.isRunning) ? state.lastError : actionError;
  const showErr = !!errText;
  const isAction = showErr && !!state.pauseAction;
  if (errEl) {
    errEl.classList.toggle("alert-action", isAction);
    if (!showErr) {
      errEl.replaceChildren();
      errEl.dataset.shown = "";
    } else if (isAction) {
      const head = document.createElement("strong");
      head.className = "alert-head";
      head.textContent = "Acción necesaria";
      const body = document.createElement("span");
      body.textContent = errText; // nodo de texto: nunca HTML
      errEl.replaceChildren(head, body);
      if (errEl.dataset.shown !== errText) {
        errEl.dataset.shown = errText;
        errEl.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    } else {
      errEl.textContent = errText;
      errEl.dataset.shown = "";
    }
  }

  // Comprobar si hay pestaña de Flow abierta (para avisar si no hay ninguna)
  const flowTabWarning = document.getElementById("flowTabWarning");
  if (flowTabWarning) flowTabWarning.remove();
  chrome.tabs.query({ url: "https://flow.google.com/*" }).then((tabs) => {
    if (!tabs.length && !state.isRunning) {
      const warn = document.createElement("div");
      warn.id = "flowTabWarning";
      warn.className = "alert alert-action";
      warn.innerHTML = `<strong>Acción necesaria</strong><span> No hay pestaña de Google Flow abierta. Abre <a href="https://flow.google.com" target="_blank">flow.google.com</a> en una pestaña (dentro de un proyecto) y pulsa Iniciar.</span>`;
      if (errEl && errEl.parentNode) errEl.parentNode.insertBefore(warn, errEl.nextSibling);
    }
  }).catch(() => {});

  // Cola con el mapeo de referencias (función 001): lee las bibliotecas y pinta.
  lastQueueState = state;
  updatePreparing(state);
  refsUi.getData().then((d) => {
    allLibs = d.libraries;
    activeLib = allLibs.find((l) => l.id === d.activeLibraryId) || null;
    renderRefs(lastQueueState);
  }).catch(() => renderRefs(lastQueueState));

  // Modo con el que se añaden los prompts nuevos y visibilidad de los ajustes de vídeo.
  const s = state.settings;
  const video = s.mode === "video";
  const modeImage = $("modeImage"), modeVideo = $("modeVideo");
  if (modeImage) modeImage.classList.toggle("active", !video);
  if (modeVideo) modeVideo.classList.toggle("active", video);
  lastSettings = s;
  // 0.6.5: si cambió el modelo (o la duración guardada no existe en él), se rehace la lista y se guarda la válida.
  let videoDuration = s.videoDuration;
  if (durationsModel !== s.videoModel || coerceDuration(s.videoDuration, s.videoModel) !== s.videoDuration) {
    videoDuration = fillDurations(s.videoModel, s.videoDuration);
    if (videoDuration !== s.videoDuration) send({ type: MSG.UPDATE_SETTINGS, settings: { videoDuration } });
  }
  const ctl = videoControlsFor(s.videoModel, modelLists?.videoModelsWithOptions);
  const resRow = $("resRow"), durRow = $("durRow");
  if (resRow) resRow.hidden = !ctl.resolution;
  if (durRow) durRow.hidden = !ctl.duration;

  // No pisar los ajustes mientras el usuario los edita.
  const editing = document.activeElement?.tagName;
  if (editing !== "INPUT" && editing !== "SELECT" && editing !== "TEXTAREA") {
    const setVal = (id, val) => { const el = $(id); if (el) el.value = val; };
    setVal("maxTime", s.maxTimePerGeneration);
    setVal("maxTimeVideo", s.maxTimeVideo);
    setVal("retries", s.maxRetries);
    setVal("delay", Math.max(Number(s.delayBetween) || 0, MIN_DELAY_SEC)); // lo que se aplica de verdad
    setVal("folder", s.downloadFolder);
    if (s.aspectRatio) setVal("ratio", s.aspectRatio);
    if (s.model) setVal("model", s.model);
    setVal("videoRatio", coerceVideoRatio(s.videoAspectRatio));
    setVal("videoModel", s.videoModel);
    setVal("videoResolution", s.videoResolution);
    setVal("videoDuration", videoDuration);
    // Nuevos ajustes 0.8.4
    setVal("batchSize", s.batchSize ?? 1);
    setVal("batchPauseSec", s.batchPauseSec ?? 5);
    const compoundPromptsEl = $("compoundPrompts"); if (compoundPromptsEl) compoundPromptsEl.checked = s.compoundPrompts ?? false;
    setVal("compoundSeparator", s.compoundSeparator ?? "\n\n");
    const runInBackgroundEl = $("runInBackground"); if (runInBackgroundEl) runInBackgroundEl.checked = s.runInBackground ?? true;
    // Listas de modelos de la config: si el guardado ya no existe, se elige uno válido y se guarda.
    if (modelLists) {
      const model = pickValid(s.model, modelLists.models, DEFAULT_SETTINGS.model);
      const videoModel = pickValid(s.videoModel, modelLists.videoModels, DEFAULT_SETTINGS.videoModel);
      setVal("model", model);
      setVal("videoModel", videoModel);
      if (model !== s.model || videoModel !== s.videoModel) {
        send({ type: MSG.UPDATE_SETTINGS, settings: { model, videoModel } });
      }
    }
  }

  // Contador que guarda el background tras cada reserva. Solo se aplica si es de HOY
  // (UTC) y si cambió: si no, pisaría el uso real guardado localmente.
  if (state.freeRemaining != null && state.quotaDay === utcDay() && state.freeRemaining !== lastStoredRemaining) {
    lastStoredRemaining = state.freeRemaining;
    account.freeRemaining = state.freeRemaining;
    renderAccountLabel();
  }
  // Foto→Vídeo (004): ajustes de vídeo para la línea resumen y contador local actualizado tras cada reserva.
  account.settings = state.settings;
  if (state.frameRemaining !== undefined && state.frameQuotaDay === utcDay()) account.frameRemaining = state.frameRemaining;
  if (!$("framesCard").hidden) framesUi.refresh();
}
let lastStoredRemaining;

// Rechazo de START / RETRY_ERRORS ({ok:false, error}): antes se perdía en silencio.
let actionError = "";
async function sendBatch(msg) {
  const r = await send(msg).catch(() => ({ ok: false, error: "No se pudo enviar la orden. Vuelve a intentarlo." }));
  actionError = r?.ok === false ? (r.error || "No se pudo hacer.") : "";
  if (lastQueueState) render(lastQueueState);
  return r;
}

// Con una historia en marcha el lote no puede arrancar: Iniciar y Reintentar se apagan con un aviso.
let storyLocked = false;
function setStoryLock(story) {
  const locked = storyIsActive(story);
  const unlocked = storyLocked && !locked;
  storyLocked = locked;
  for (const id of ["start", "retry"]) {
    const el = $(id);
    if (el) {
      el.disabled = locked;
      if (el.dataset.title == null) el.dataset.title = el.title; // el título de siempre
      el.title = locked ? "Hay una historia en marcha: termínala o pulsa «Detener la historia»." : el.dataset.title;
    }
  }
  const storyLockHint = $("storyLockHint");
  if (storyLockHint) storyLockHint.hidden = !locked;
  // Al terminar/detener la historia, el aviso de «hay una historia en marcha» ya no vale.
  if (unlocked && actionError) { actionError = ""; if (lastQueueState) render(lastQueueState); }
}

// Descanso automático del lote (cada 20 generaciones): la cuenta atrás se refresca cada segundo.
let restUntil = null;
setInterval(() => { const t = restLabel(restUntil); if (t) { const rs = $("runState"); if (rs) rs.textContent = t; } }, 1000);

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "\"": return "&quot;";
      default: return "&#39;";
    }
  });
}

// --- Eventos ----------------------------------------------------------------
function updatePromptCount() {
  const promptsEl = $("prompts");
  const promptCountEl = $("promptCount");
  if (promptsEl && promptCountEl) {
    const n = parsePrompts(promptsEl.value).length;
    promptCountEl.textContent = n === 1 ? "1 prompt" : `${n} prompts`;
  }
}
const promptsEl = $("prompts");
if (promptsEl) promptsEl.addEventListener("input", updatePromptCount);
const addBtn = $("add");
if (addBtn) addBtn.onclick = async () => {
  const text = promptsEl?.value || "";
  if (!text.trim()) return;
  addBtn.disabled = true;
  try {
    const r = await send({ type: MSG.ADD_PROMPTS, text });
    if (r?.ok === false) {
      showToast(r.error || "No se pudieron añadir los prompts.", "error");
      return;
    }
    hideAutoTagNote(); // el resultado del Auto-Tag ya no describe la cola nueva
    if (promptsEl) promptsEl.value = "";
    updatePromptCount();
    showToast("Prompts añadidos a la cola", "success");
  } catch {
    showToast("No se pudo conectar con la extensión. Vuelve a intentarlo.", "error");
  } finally {
    addBtn.disabled = false;
  }
};
// Revisión antes de generar (función 001): si hay avisos de referencias, se muestra un resumen.
const startBtn = $("start");
if (startBtn) startBtn.onclick = async () => {
  if (startBtn.classList.contains("is-preparing")) return; // ya está arrancando
  const st = await send({ type: MSG.GET_STATE }).catch(() => null);
  const libs = (await refsUi.getData().catch(() => ({ libraries: [] }))).libraries;
  const sum = queueRefsSummary(st?.queue || [], libs);
  if (sum.warnings) {
    const startReviewText = $("startReviewText");
    if (startReviewText) startReviewText.textContent =
      `${sum.withRefs} prompts con referencias · ${sum.without} sin · ${sum.warnings} con avisos` +
      (sum.missingTags.length ? ` (no encontradas: ${sum.missingTags.map((t) => "@" + t).join(", ")})` : "") +
      (sum.deletedRefs ? ` · ${sum.deletedRefs} referencia(s) borrada(s)` : "") + ".";
    const startReview = $("startReview");
    if (startReview) startReview.hidden = false;
    return;
  }
  launchStart();
};
// «Preparando…» en el propio botón Iniciar, al instante y al menos un momento aunque arranque muy
// rápido (si no, parecía que no hacía caso y se volvía a pulsar). Se quita al empezar el primer
// prompt o si el lote se para.
const START_LABEL = startBtn ? startBtn.innerHTML : "";
const MIN_PREPARING_MS = 900;
let preparingSince = 0;
function showPreparing(on) {
  const btn = $("start");
  if (!btn) return;
  btn.classList.toggle("is-preparing", on);
  btn.setAttribute("aria-busy", String(on));
  btn.innerHTML = on ? '<span class="spinner" aria-hidden="true"></span>Preparando…' : START_LABEL;
}
function updatePreparing(state) {
  const wanted = !!state?.isRunning && !!state.starting;
  const left = preparingSince + MIN_PREPARING_MS - Date.now();
  if (!wanted && preparingSince && left > 0 && state?.isRunning) {
    setTimeout(() => lastQueueState && render(lastQueueState), left);
    return;
  }
  if (!wanted) preparingSince = 0;
  showPreparing(wanted || (!!preparingSince && !!state?.isRunning));
}
// Un fallo al arrancar (background caído, GET_STATE rechazado, START rechazado sin difusión)
// no debe dejar el botón en «Preparando…» para siempre.
function resetPreparing() {
  preparingSince = 0;
  showPreparing(false);
  const runState = $("runState");
  if (runState) runState.classList.remove("running");
  if (lastQueueState) render(lastQueueState);
}
function launchStart() {
  startNow().catch((e) => {
    resetPreparing();
    showToast("No se pudo iniciar el lote: " + (e?.message || String(e)), "error");
  });
}
async function startNow() {
  if (!(await brake.confirmIfBraked())) return; // 0.6.2

  // Verificar cola vacía ANTES de intentar iniciar
  const state = await send({ type: MSG.GET_STATE });
  if (!state?.queue?.length) {
    showToast("La cola está vacía. Escribe prompts y pulsa 'Añadir a la cola' (+).", "warning");
    return;
  }

  preparingSince = Date.now();
  showPreparing(true);
  const runState = $("runState");
  if (runState) {
    runState.textContent = runStateText({ isRunning: true, starting: true });
    runState.classList.add("running");
  }
  showToast("Iniciando lote…", "info");

  // Verificar que el background responde
  try {
    const ping = await send({ type: MSG.GET_STATE });
    if (!ping) {
      showToast("Background no responde. Recarga la extensión.", "error");
      resetPreparing();
      return;
    }
  } catch (e) {
    showToast("Error conectando con background: " + e.message, "error");
    resetPreparing();
    return;
  }

  const result = await sendBatch({ type: MSG.START });
  if (result?.ok === false) {
    showToast("Error al iniciar: " + (result.error || "desconocido"), "error");
    resetPreparing();
  }
}
const startAnywayBtn = $("startAnyway");
if (startAnywayBtn) startAnywayBtn.onclick = () => { const sr = $("startReview"); if (sr) sr.hidden = true; launchStart(); };
const startReviewCancelBtn = $("startReviewCancel");
if (startReviewCancelBtn) startReviewCancelBtn.onclick = () => { const sr = $("startReview"); if (sr) sr.hidden = true; };

const autoTagBtn = $("autoTag");
if (autoTagBtn) autoTagBtn.onclick = async () => {
  const st = await send({ type: MSG.GET_STATE });
  const manual = (st?.queue || []).some((i) => i.status === "pending" && i.refsManual);
  const overwriteManual = manual ? confirm("Hay prompts corregidos a mano. ¿Volver a analizarlos también?") : false;
  // Línea propia: la de resumen la repinta render() con cada cambio de la cola (se borraba al instante).
  const note = $("autoTagNote");
  if (note) {
    note.hidden = false;
    note.textContent = "Analizando prompts…";
  }
  const r = await send({ type: MSG.AUTO_TAG, overwriteManual });
  if (note) note.textContent = r?.summary ? "✓ " + autoTagMessage(r.summary) : "No se pudo ejecutar el Auto-Tag. Inténtalo de nuevo.";
};
const hideAutoTagNote = () => { const note = $("autoTagNote"); if (note) note.hidden = true; };
const stopBtn = $("stop");
if (stopBtn) stopBtn.onclick = async () => {
  const r = await sendBatch({ type: MSG.STOP });
  if (r?.ok !== false) showToast("Lote detenido", "info");
};
const retryBtn = $("retry");
if (retryBtn) retryBtn.onclick = async () => { if (await brake.confirmIfBraked()) { showToast("Reintentando errores…", "info"); await sendBatch({ type: MSG.RETRY_ERRORS }); } };
const clearBtn = $("clear");
if (clearBtn) clearBtn.onclick = async () => {
  if (!confirm("¿Vaciar toda la cola? El lote en marcha se detendrá.")) return;
  const r = await sendBatch({ type: MSG.CLEAR_QUEUE });
  if (r?.ok !== false) { hideAutoTagNote(); showToast("Cola limpiada", "info"); }
};
const diagnoseBtn = $("diagnose");
if (diagnoseBtn) diagnoseBtn.onclick = async () => {
  showToast("Ejecutando diagnóstico…", "info");
  const res = await send({ type: MSG.DIAGNOSE });
  if (res?.ok && res.diag) {
    const d = res.diag;
    const csTabId = d.contentScriptTabId ?? d.batchTabId ?? null;
    const csState = d.contentScript
      ? `conectado (tab ${csTabId ?? "?"}${d.batchTabId ? "" : ", sin lote en marcha"})`
      : csTabId
        ? `sin respuesta (tab ${csTabId})`
        : "NO CONECTADO";
    let msg = `Extensión: v${d.version}\nPestañas Flow: ${d.flowTabs}\nContent script: ${csState}\nDepurador: ${d.attachedDebuggerTab ? "adjunto (tab " + d.attachedDebuggerTab + ")" : "no"}\nLote: ${d.isRunning ? "en marcha" : "parado"} (${d.queueLength} items)\n`;
    if (d.tabsInfo?.length) {
      msg += "\nPestañas:\n" + d.tabsInfo.map(t => `  - tab ${t.id}: ${t.active ? "ACTIVA" : ""} ${t.url}`).join("\n");
    }
    // Ping results
    for (const [k, v] of Object.entries(d)) {
      if (k.startsWith("ping_")) msg += `\nPing tab ${k.slice(5)}: ${v ? "OK" : "FALLO"}`;
    }
    if (d.contentScriptError) msg += `\nError content script: ${d.contentScriptError}`;
    if (d.contentScript) {
      const c = d.contentScript;
      const composerNames = { classic: "clásico", direct_command: "agent-centric (comando directo)", agent_mode: "modo agente activo", agent_panel: "panel de agente abierto", agent_only: "solo-agente", unknown: "desconocido" };
      msg += `\n\n--- Content Script${csTabId ? " (tab " + csTabId + ")" : ""} ---\nURL: ${c.url}\nreadyState: ${c.readyState}\nPrompt input: ${c.hasPromptInput ? "✓" : "✗"}\nSettings btn: ${c.hasSettingsButton ? "✓" : "✗"}\nGenerate btn: ${c.hasGenerateButton ? "✓" : "✗"}\nGenerate disabled: ${c.generateButtonDisabled ? "SÍ" : "NO"}\nCompositor: ${composerNames[c.composer] || c.composer || "?"}\nAgent-centric: ${c.agentCentric ? "SÍ" : "NO"}\nAgent mode: ${c.agentModeChip ? "chip" : c.agentModeSwitch ? "switch" : "no"}\nAgent panel: ${c.agentPanelOpen ? "ABIERTO" : "cerrado"}\nAjustes: ${c.settingsPane ? "panel " + c.settingsPane : "cerrado"}\nBotón ajustes visible: ${c.settingsTriggerVisible ? "SÍ" : "NO"}\nChip directo: ${c.directCommandChip || "no"}\nOverlays bloqueantes: ${c.blockingOverlays ?? 0}\nHook version: ${c.hookVersion}\nSettings label: ${c.settingsButtonText || "vacío"}`;
    }
    console.log("[FlowForge] Diagnóstico completo:", d);
    alert(msg);
    showToast("Diagnóstico completado (ver consola)", "success");
  } else {
    showToast("Error en diagnóstico: " + (res?.error || "sin respuesta"), "error");
  }
};

// Subir .txt de prompts: con el selector o arrastrándolo a la zona.
async function appendPromptsFile(file) {
  if (!file) return;
  const promptsEl = $("prompts");
  if (promptsEl) {
    promptsEl.value += ((promptsEl.value ? "\n" : "") + (await file.text()));
    updatePromptCount();
  }
}
const fileInput = $("file");
if (fileInput) fileInput.onchange = async (e) => {
  await appendPromptsFile(e.target.files[0]);
  e.target.value = "";
};
const dz = $("dropZone");
if (dz) {
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", async (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    await appendPromptsFile(e.dataTransfer.files[0]);
  });
}

// Pestañas de Ajustes (solo cambian qué se ve; no afectan al modo de generación).
const TABS = ["tabGen", "tabBatch", "tabImage", "tabVideo"];
function selectTab(id, { focus = false } = {}) {
  for (const t of TABS) {
    const on = t === id;
    const tel = $(t);
    if (!tel) continue;
    tel.classList.toggle("active", on);
    tel.setAttribute("aria-selected", String(on));
    tel.tabIndex = on ? 0 : -1; // roving tabindex: solo la pestaña activa entra en el orden de Tab
    const paneEl = tel.dataset.pane ? $(tel.dataset.pane) : null;
    if (paneEl) {
      paneEl.hidden = !on;
      if (on) tel.setAttribute("aria-controls", paneEl.id);
    }
    if (on && focus) tel.focus();
  }
}
for (const id of TABS) {
  const el = $(id);
  if (!el) continue;
  el.addEventListener("click", () => selectTab(id));
  el.addEventListener("keydown", (e) => {
    const i = TABS.indexOf(id);
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = TABS[(i + 1) % TABS.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = TABS[(i - 1 + TABS.length) % TABS.length];
    else if (e.key === "Home") next = TABS[0];
    else if (e.key === "End") next = TABS[TABS.length - 1];
    if (next) { e.preventDefault(); selectTab(next, { focus: true }); }
  });
}
selectTab("tabGen");

function pushSettings() {
  send({
    type: MSG.UPDATE_SETTINGS,
    settings: {
      maxTimePerGeneration: +$("maxTime").value,
      maxTimeVideo: +$("maxTimeVideo").value,
      maxRetries: +$("retries").value,
      delayBetween: +$("delay").value,
      downloadFolder: $("folder").value,
      aspectRatio: $("ratio").value,
      model: $("model").value,
      videoAspectRatio: $("videoRatio").value,
      videoModel: $("videoModel").value,
      videoResolution: $("videoResolution").value,
      videoDuration: $("videoDuration").value,
      batchSize: +$("batchSize").value || 1,
      batchPauseSec: +$("batchPauseSec").value || 5,
      compoundPrompts: $("compoundPrompts")?.checked ?? false,
      compoundSeparator: $("compoundSeparator").value,
      runInBackground: $("runInBackground")?.checked ?? true,
    },
  });
}
// 0.6.4: con «Lower Priority» (cola lenta de Google) el tiempo máximo por vídeo sube solo a 600 s; al volver a
// otro modelo se recupera el que tenía. Va ANTES de pushSettings para que este lea ya el valor nuevo.
const videoModelEl = $("videoModel");
if (videoModelEl) videoModelEl.addEventListener("change", () => {
  fillDurations(videoModelEl.value, $("videoDuration").value); // 0.6.5: antes de pushSettings (guarda la válida)
  const patch = maxTimeForModelChange({
    prevModel: lastSettings?.videoModel, nextModel: videoModelEl.value,
    maxTimeVideo: +$("maxTimeVideo").value, savedMaxTimeVideo: lastSettings?.savedMaxTimeVideo ?? null,
  });
  if (!patch) return;
  $("maxTimeVideo").value = patch.maxTimeVideo;
  send({ type: MSG.UPDATE_SETTINGS, settings: patch });
});
for (const id of ["maxTime", "maxTimeVideo", "retries", "delay", "folder", "ratio", "model",
  "videoRatio", "videoModel", "videoResolution", "videoDuration", "batchSize", "batchPauseSec", "compoundPrompts", "compoundSeparator", "runInBackground"]) {
  const el = $(id);
  if (el) el.addEventListener("change", pushSettings);
}

// Modo de generación seleccionado para los próximos prompts. El background difunde el
// nuevo estado al guardar; así las clases «active» se actualizan solas.
const modeImageEl = $("modeImage");
if (modeImageEl) modeImageEl.onclick = () => send({ type: MSG.UPDATE_SETTINGS, settings: { mode: "image" } }).catch(() => {});
const modeVideoEl = $("modeVideo");
if (modeVideoEl) modeVideoEl.onclick = () => send({ type: MSG.UPDATE_SETTINGS, settings: { mode: "video" } }).catch(() => {});

// Si el usuario desactiva «seguir en segundo plano», cerrar el panel detiene el lote.
window.addEventListener("pagehide", () => {
  if (lastQueueState?.settings?.runInBackground === false) {
    send({ type: MSG.STOP }).catch(() => {});
  }
});

// --- Sincronización de estado -----------------------------------------------
// 0.8.1: un lote difunde el estado en cada cambio (varias veces por prompt). Antes cada difusión
// rehacía entera la cola; ahora las que llegan casi a la vez se juntan en UN repintado con el
// estado más reciente. Cada parte va en su try/catch: si una falla, las demás se siguen pintando.
const RENDER_COALESCE_MS = 80;
let pendingState = null, renderTimer = null;
function flushState() {
  renderTimer = null;
  const msg = pendingState; pendingState = null;
  if (!msg) return;
  try { render(msg.state); } catch (e) { console.error("[FlowForge] render:", e); }
  try { storyUi.render(msg.story ?? null); } catch (e) { console.error("[FlowForge] historia:", e); }
  try { setStoryLock(msg.story ?? null); } catch (e) { console.error("[FlowForge] bloqueo de historia:", e); }
}
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type !== MSG.STATE_UPDATED) return;
  pendingState = msg;
  if (!renderTimer) renderTimer = setTimeout(flushState, RENDER_COALESCE_MS);
});
send({ type: MSG.GET_STATE }).then(render).catch((e) => showToast("No se pudo leer el estado: " + (e?.message || e), "error"));
send({ type: MSG.STORY_GET }).then((r) => setStoryLock(r?.story ?? null)).catch(() => {});
refreshAccount();
initAvatarModal();

// Listas de modelos desde la configuración local incluida.
// Mientras no carga, se quedan las de siempre (rellenadas arriba).
loadConfig(chrome.storage.local).then(({ config }) => {
  fillSelect($("model"), config.models);
  fillSelect($("videoModel"), config.videoModels);
  modelLists = config;
  send({ type: MSG.GET_STATE }).then(render); // re-render con las listas nuevas
}).catch(() => {});