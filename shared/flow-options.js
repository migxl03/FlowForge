// Opciones de generación de Flow (relación de aspecto y modelo) + helpers puros
// para casar la selección del panel con los controles del overlay de Flow.
// Los nombres/etiquetas se capturaron en vivo del DOM de flow.google.com (2026-09-21).
import { composePrompt } from "./instructions.js";

// Relaciones de aspecto, en el orden en que Flow las muestra.
export const ASPECT_RATIOS = ["16:9", "4:3", "1:1", "3:4", "9:16"];

// Modelos disponibles (del menor al mayor). El nombre debe coincidir EXACTO con el
// texto del menú de Flow (sin el emoji 🍌).
export const MODELS = ["Nano Banana 2 Lite", "Nano Banana 2.1", "Nano Banana Pro"]; // Flow renombró «2» a «2.1» (2026-10-06)

// La etiqueta visible de un toggle de ratio es el último token; su texto en el DOM
// llega como "crop_16_9\n16:9" (nombre del mat-icon + etiqueta).
export function ratioLabel(toggleText) {
  return String(toggleText)
    .split(/[\n·]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .pop() || "";
}

export function ratioMatches(toggleText, ratio) {
  return ratioLabel(toggleText) === ratio;
}

// Normaliza el nombre de un modelo: quita el emoji (no-ASCII), la ligadura del
// icono del desplegable ("arrow_drop_down") y espacios sobrantes.
export function normalizeModel(text) {
  return String(text)
    .replace(/arrow_drop_down/g, "")
    .replace(/volume_up/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// 0.8.26: mismo contrato que el matcher del panel migrado (ModelMenuMatcher):
// `contains` sin distinguir mayúsculas y `excludes` (por defecto «[Lower Priority]»).
// «Veo 3.1 - Lite» no debe casar con «Veo 3.1 - Lite [Lower Priority]»; este último se
// busca por la etiqueta [Lower Priority]. Los avisos de retirada bajo el nombre no estorban.
export function modelMatcher(model) {
  const wanted = normalizeModel(model);
  if (isLowPriorityModel(wanted)) return { contains: LOWER_PRIORITY_TAG, excludes: [] };
  return { contains: wanted, excludes: [LOWER_PRIORITY_TAG] };
}
export function modelMatcherMatches(text, matcher) {
  const folded = String(text ?? "").toLowerCase();
  const contains = String(matcher?.contains ?? "").toLowerCase();
  if (!contains || !folded.includes(contains)) return false;
  const excludes = matcher?.excludes == null ? [] : (Array.isArray(matcher.excludes) ? matcher.excludes : [matcher.excludes]);
  return excludes.every((x) => !folded.includes(String(x).toLowerCase()));
}
export function modelMatches(itemText, model) {
  return modelMatcherMatches(itemText, modelMatcher(model));
}
// Índices de las entradas del menú que casan con el modelo. El llamador exige
// exactamente uno: 0 = no disponible; >1 = ambiguo (no se adivina qué tarifa cobra Flow).
export function modelMenuHits(offered, model) {
  const matcher = modelMatcher(model);
  const out = [];
  (offered || []).forEach((text, index) => { if (modelMatcherMatches(text, matcher)) out.push(index); });
  return out;
}

// ¿La etiqueta del botón de ajustes de Flow ya refleja modo IMAGEN con el ratio y el
// modelo pedidos? Ej. imagen: "🍌 Nano Banana 2\ncrop_9_16\nx1"; vídeo: "Video · 720p · 8 s\n…".
// Sirve para no reabrir el overlay si ya está todo bien, sin fiarse de una caché
// (el usuario puede cambiar a vídeo a mano entre lotes).
// `marker`: texto con que empieza la etiqueta en modo imagen (configuración local; hoy "Nano Banana").
export function settingsLabelMatches(label, { aspectRatio, model } = {}, marker = "Nano Banana") {
  const raw = String(label ?? "");
  const lines = raw.split("\n").map((s) => s.trim()).filter(Boolean);
  const first = normalizeModel(lines[0] || "");
  if (!new RegExp("^" + escapeRe(marker), "i").test(first)) return false; // no es modo imagen
  if (model && first !== normalizeModel(model)) return false;
  if (aspectRatio) {
    const lig = "crop_" + aspectRatio.replace(":", "_");
    // 0.8.26: el panel migrado puede mostrar solo el token («9:16») y no la ligadura.
    if (!lines.includes(lig) && !aspectTokenMatches(raw, aspectRatio)) return false;
  }
  const x1 = countOptionInfo(lines, 1);
  if (!x1.hasOptions || x1.hits.length !== 1) return false; // x2/x4 gasta el doble y solo se descarga una imagen
  return true;
}

// Estado de la tarjeta del grid de Flow que corresponde a nuestro prompt.
// Mientras genera muestra un porcentaje de carga; al terminar, la imagen. Si Flow
// rechaza el prompt la tarjeta se queda sin ninguna de las dos (con un aviso cuyo
// texto depende del idioma, por eso no lo leemos).
export function tileOutcome({ hasImg, loading }) {
  if (loading) return "pending";
  return hasImg ? "done" : "failed";
}

// Rechazo visto por las tarjetas de error (vale también en vista Cuadrícula, donde la tarjeta
// rechazada ya no lleva el texto del prompt; visto en vivo 2026-10-27). `errorKeys`: tarjetas
// de error ahora; `errorKeysBefore`: las que había antes de pulsar Generar. Hace falta haber
// visto una carga NUEVA (nuestra generación) y que haya más errores que antes: si Flow re-pinta
// el grid, los elementos cambian pero no el número.
// ¿Entró el clic en Generar? Flow lo acepta si aparece una tarjeta nueva (cargando o de error) o
// vacía la caja (opción «Borrar la instrucción al enviar»). Visto 2026-10-27: un clic perdido justo
// al terminar el prompt anterior dejaba el texto en la caja y se esperaba el tiempo máximo entero.
export function clickTookEffect({ newPending, newError, boxText }) {
  return !!newPending || !!newError || !String(boxText ?? "").trim();
}

export function newErrorTileAppeared({ errorKeys, errorKeysBefore, sawNewPending }) {
  if (!sawNewPending) return false;
  // `errorKeys` en orden del DOM: lo más nuevo sale arriba, así que el error nuevo debe ser el
  // PRIMERO (uno viejo que Flow carga más abajo al bajar en la lista no es de esta generación).
  const now = errorKeys || [];
  return now.length > errorKeysBefore.size && now.length > 0 && !errorKeysBefore.has(now[0]);
}

// Aviso de Google Flow cuando frena un uso intensivo (tarjeta "No se pudo completar la acción").
// Visto en vivo 2026-10-02 en español; en inglés por si la cuenta está en ese idioma.
export function isUnusualActivityText(text) {
  return /actividad inusual|unusual activity/i.test(String(text ?? ""));
}

// ¿Muestra una tarjeta el aviso? Se quita antes el texto del PROMPT, que también va en la
// tarjeta: un prompt que hable de "actividad inusual" no es un aviso de Google.
export function showsUnusualActivity(text, prompt) {
  let t = String(text ?? "");
  const p = String(prompt ?? "").trim();
  if (p) t = t.split(p).join(" ");
  return isUnusualActivityText(t);
}

// ¿Hay un aviso NUEVO? `tiles`: [{ key, text, prompt }]; `before`: claves (elementos) que ya
// mostraban el aviso antes de pulsar Generar. Por identidad, no por número: si Flow vuelve a
// pintar el grid o carga tarjetas viejas, eso no cuenta como aviso nuevo.
// inPrompt: el texto está dentro de la caja donde se escribe (no es un aviso de Google).
export function hasNewUnusualWarning(tiles, before) {
  return tiles.some((t) => !t.inPrompt && !before.has(t.key) && showsUnusualActivity(t.text, t.prompt));
}

// --- Vídeo (capturado en vivo 2026-09-28, ver docs/superpowers/notes/2026-09-28-mapeo-video-flow.md) ---
export const VIDEO_RATIOS = ["16:9", "9:16"];
export const OMNI_MODEL = "Omni 1.1 Flash";
// 0.6.4: «Lower Priority» = Veo 3.1 Lite gratis (0 puntos) en la cola lenta de Google. Solo sale en algunas
// cuentas (diagnóstico de un cliente 2026-11-03); si no está, el aviso de «modelo no disponible» lo explica.
export const LOWER_PRIORITY_TAG = "[Lower Priority]";
export const LOW_PRIORITY_MODEL = "Veo 3.1 - Lite [Lower Priority]";
// 0.6.5: Omni 1.2 Flash (Flow 2026-11-06). La duración NO son botones sino una barra (mat-slider 0–12 = 3–15 s).
export const OMNI_12_MODEL = "Omni 1.2 Flash";
export const VIDEO_MODELS = [OMNI_MODEL, OMNI_12_MODEL, "Veo 3.1 - Lite", "Veo 3.1 - Fast", "Veo 3.1 - Quality", LOW_PRIORITY_MODEL];
export function isLowPriorityModel(model) {
  return normalizeModel(model || "") === normalizeModel(LOW_PRIORITY_MODEL);
}
export const VIDEO_RESOLUTIONS = ["360p", "720p"];
export const VIDEO_DURATIONS = ["4 s", "6 s", "8 s", "10 s"];

// --- 0.6.5: duración con barra (Omni 1.2). Valor v de la barra = 3+v segundos (medido en vivo 2026-11-06). ---
const SLIDER_BASE_SECONDS = 3;
const SLIDER_MAX_VALUE = 12;
export const SLIDER_DURATIONS = Array.from({ length: SLIDER_MAX_VALUE + 1 }, (_, v) => `${SLIDER_BASE_SECONDS + v} s`);
const secondsOf = (label) => {
  const m = /^\s*(\d+)\s*s\s*$/.exec(String(label ?? "").replace(/ /g, " "));
  return m ? Number(m[1]) : NaN;
};
export function usesDurationSlider(model, sliderModels = [OMNI_12_MODEL]) {
  const m = normalizeModel(model || "");
  return sliderModels.some((x) => normalizeModel(x) === m);
}
export function durationsFor(model) {
  return usesDurationSlider(model) ? SLIDER_DURATIONS : VIDEO_DURATIONS;
}
// Q3: se conserva si el modelo la tiene; si no, la más larga por debajo; si no, la más corta.
export function coerceDuration(duration, model) {
  const list = durationsFor(model);
  return pickDuration(duration, list) || list[0];
}
// Q2: con Omni 1.2, más de 10 s gasta más créditos (15 s = 20 créditos).
export function durationOptionText(label, model) {
  return usesDurationSlider(model) && secondsOf(label) > 10 ? `${label} (más créditos)` : label;
}
export function sliderValueFor(label, { min = 0, max = SLIDER_MAX_VALUE, baseSeconds = SLIDER_BASE_SECONDS } = {}) {
  const plan = durationSliderPlan(label, { min, max, step: 1, baseSeconds });
  return plan.ok ? plan.index : null;
}

// --- 0.8.26: compositor agent-centric con comandos directos (/image, /video, /animate) ---
export const DIRECT_COMMAND_LIGATURES = ["image", "videocam", "motion_blur"];
export function directCommandFor(mode, { subMode } = {}) {
  if (mode === "image") return "image";
  return [ "frames", "animate", "motion_blur" ].includes(subMode) ? "motion_blur" : "videocam";
}
// Superficie con comandos directos: ya hay chip montado, o es el compositor agent-centric
// (caja + engranaje settings_2), con el botón de ajustes en el DOM y SIN switch de agente.
export function isDirectSurface({ directChip = false, agentCentric = false, gear = false, triggerAttached = false, togglePresent = false } = {}) {
  if (directChip) return true;
  return !!(agentCentric && gear && triggerAttached && !togglePresent);
}
// Mismas reglas de clasificación que la sonda del compositor (orden importante):
// panel visible -> agent_panel; switch pulsado -> agent_mode; trigger adjunto sin toggle y con
// ancla de comando directo -> direct_command; trigger visible -> classic; agente-only -> agent_only.
export function classifyComposer({
  panelVisible = false, togglePressed = false, togglePresent = false, triggerAttached = false,
  triggerVisible = false, directCommandAnchor = false, agentOnlyAnchor = false,
} = {}) {
  if (panelVisible) return "agent_panel";
  if (togglePressed) return "agent_mode";
  if (triggerAttached && !togglePresent && directCommandAnchor) return "direct_command";
  if (triggerVisible) return "classic";
  if (triggerAttached && !togglePresent && agentOnlyAnchor) return "agent_only";
  return "unknown";
}

// --- 0.8.26: relación de aspecto por ligadura / token entero (panel migrado) ---
export const IMAGE_ASPECT_LIGATURES = {
  "16:9": "crop_16_9", "9:16": "crop_9_16", "1:1": "crop_square", "4:3": "crop_landscape", "3:4": "crop_portrait",
};
export const VIDEO_ASPECT_LIGATURES = { "16:9": "crop_16_9", "9:16": "crop_9_16" };
export function aspectLigature(aspect, { video = false } = {}) {
  const map = video ? VIDEO_ASPECT_LIGATURES : IMAGE_ASPECT_LIGATURES;
  return map[aspect] || null;
}
// `1:1` no debe casar dentro de `21:1` ni de `1:16`: token de ratio completo.
export function aspectTokenMatches(text, token) {
  const t = String(token ?? "").trim();
  if (!t) return false;
  return new RegExp(`(?<![\\d:])${escapeRe(t)}(?![\\d:])`).test(String(text ?? ""));
}

// --- 0.8.26: controles de cantidad y duración (radios del panel migrado) ---
const SINGLE_IMAGE_PHRASES = /^(?:imagen\s+[uú]nica|[uú]nica\s+imagen|single\s+image|one\s+image|imagem\s+[uú]nica|uma\s+imagem|image\s+unique|une\s+image|einzelbild|nur\s+ein\s+bild)$/i;
const COUNT_OPTION_RE = /^\s*(?:x\s*)?(\d+)(?!\d)(?!\s*[:/])(?!\s*(?:[pPkK]|s\b|Sek\b|giây\b|giay\b|seg\b|segundos?\b|seconds?\b))\s*(?:x|[-\p{L}\s]+)?$/iu;
// Cantidad ofrecida por una opción (x1, x 1, 1, 1 imagen, 1x, 1 vez, 1-mal, «imagen única»).
// Rechaza duraciones (8 s, 8 giây), resoluciones (480p, 4K) y ratios (16:9, 1:1).
export function parseCountOption(text) {
  const s = String(text ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (SINGLE_IMAGE_PHRASES.test(s)) return 1;
  const m = COUNT_OPTION_RE.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}
// Opciones de cantidad presentes en una lista de etiquetas. `hits` son las de `wanted`.
// Solo se exige x1 cuando `hasOptions` (si el panel no ofrece fila de cantidad, se omite).
export function countOptionInfo(texts, wanted = 1) {
  const list = Array.isArray(texts) ? texts : [texts];
  const options = [];
  list.forEach((text, index) => {
    const count = parseCountOption(text);
    if (count != null) options.push({ index, text: String(text ?? "").trim(), count });
  });
  const hits = options.filter((o) => o.count === wanted);
  return { hasOptions: options.length > 0, options, hits, ok: options.length > 0 && hits.length === 1 };
}

// Duración por su número entero (8s, 8 s, 8 giây, 8 seg): rechaza 480p, 4K, 4x y ratios.
const DURATION_OPTION_RE = /^\s*(\d+)(?!\d)(?!\s*[:/])(?!\s*[pPkKxX]\b)\D*$/i;
export function durationSeconds(label) {
  const raw = String(label ?? "").replace(/\u00a0/g, " ");
  const candidates = [toggleLabel(raw), ...raw.split(/\n+/).map((s) => toggleLabel(s))];
  for (const s of candidates) {
    const m = DURATION_OPTION_RE.exec(s);
    if (m) return Number(m[1]);
  }
  return null;
}
export function durationOptionMatches(text, wanted) {
  const a = durationSeconds(text);
  const b = durationSeconds(wanted);
  return a != null && b != null && a === b;
}
export function resolutionMatches(text, resolution) {
  const want = String(resolution ?? "").trim().toLowerCase();
  if (!/^\d{3,4}p$/.test(want)) return false;
  const m = /(?:^|[^\d])(\d{3,4})\s*[pP]\b/.exec(String(text ?? ""));
  return !!m && `${m[1]}p` === want;
}

// --- 0.8.26: barra de duración de Omni 1.2 (panel migrado) ---
// min=0, max 7 (3–10 s) o 12 (3–15 s), step=1. Cualquier otra escala se rechaza.
export function isValidDurationSlider({ min, max, step } = {}) {
  const n = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const mn = n(min), mx = n(max), st = n(step);
  return mn === 0 && (mx === 7 || mx === 12) && st === 1;
}
// Plan para fijar `seconds` (3–15 s): índice = segundos - 3. No recorta (clamp) una
// duración que la cuenta no ofrece: devuelve ok:false.
export function durationSliderPlan(seconds, { min = 0, max = SLIDER_MAX_VALUE, step = 1, baseSeconds = SLIDER_BASE_SECONDS, enabled = true } = {}) {
  if (!isValidDurationSlider({ min, max, step })) return { ok: false, reason: "slider-range-cambiada" };
  const sec = typeof seconds === "string" ? durationSeconds(seconds) : Number(seconds);
  const maxN = Number(max);
  const index = sec - baseSeconds;
  if (!Number.isInteger(index) || index < Number(min) || index > maxN) {
    return { ok: false, reason: "duracion-no-ofrecida", maxSeconds: baseSeconds + maxN };
  }
  if (!enabled) return { ok: false, reason: "slider-deshabilitado" };
  return { ok: true, index, seconds: sec };
}
// ¿La etiqueta del botón de ajustes ("Video · 360p · 7 s\ncrop_9_16\nx1") muestra esa duración? Token entero.
export function labelShowsDuration(settingsLabel, label) {
  const want = secondsOf(label);
  if (!Number.isFinite(want)) return false;
  return String(settingsLabel ?? "").split(/[\n·]/).some((t) => secondsOf(t) === want);
}

// Texto de un toggle del overlay: Flow mete la ligadura "info" (icono) y usa
// espacio duro (U+00A0) en "4 s". \s en JS incluye U+00A0.
export function toggleLabel(text) {
  return String(text).replace(/\binfo\b/g, "").replace(/\s+/g, " ").trim();
}

// Resolución y duración solo existen en Flow con Omni 1.1 Flash (con Veo 3.1 no aparecen).
// `withOptions`: modelos que tienen esas opciones (configuración local; hoy solo Omni).
// 0.6.4: Lower Priority trae duración (4/6/8 s) pero no resolución.
export function videoControlsFor(model, withOptions = [OMNI_MODEL], withDuration = [LOW_PRIORITY_MODEL]) {
  const m = normalizeModel(model || "");
  const has = withOptions.some((x) => normalizeModel(x) === m);
  return { resolution: has, duration: has || withDuration.some((x) => normalizeModel(x) === m) };
}

// 0.6.4: cada modelo/cuenta ofrece duraciones distintas (Omni 4–10 s, Lower Priority 4–8 s). Se elige la
// pedida si existe; si no, la más larga que no se pase; si no hay ninguna así, la más corta. null = no hay.
export function pickDuration(requested, available) {
  const secs = (t) => parseInt(String(t ?? "").replace(/\s+/g, ""), 10);
  const want = secs(requested);
  const opts = (available || []).map((label) => ({ label, s: secs(label) })).filter((o) => Number.isFinite(o.s));
  if (!Number.isFinite(want) || !opts.length) return null;
  const exact = opts.find((o) => o.s === want);
  if (exact) return exact.label;
  const below = opts.filter((o) => o.s < want).sort((a, b) => b.s - a.s)[0];
  return (below || opts.sort((a, b) => a.s - b.s)[0]).label;
}

// 0.6.4: sin puntos, Flow pone un candado en Generar y pide el modelo gratis («🔒 Selecciona el modelo Lower
// Priority para generar»). Pulsar el candado no genera nada: se pausa el lote y se explica.
export function needsLowPriorityText(text) {
  return /(selecciona|select).{0,30}lower priority.{0,30}(generar|generate)/i.test(String(text ?? ""));
}

// Escapa un texto para usarlo literal dentro de una RegExp.
export function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function coerceVideoRatio(ratio) {
  return VIDEO_RATIOS.includes(ratio) ? ratio : "16:9";
}

// Seguridad: solo se descargan medios de Google/Flow por https (o data: de imagen/vídeo,
// que construye la propia extensión). Se analiza el DOMINIO REAL de la URL: buscar el
// texto "flow-content.google" dentro del enlace dejaba pasar https://evil.com/?flow-content.google/…
const MEDIA_HOSTS = ["flow-content.google", "flow.google.com"];
export function isAllowedMediaUrl(url) {
  const u = String(url || "");
  if (/^data:(image|video)\//i.test(u)) return true;
  let p;
  try { p = new URL(u); } catch { return false; }
  if (p.protocol !== "https:") return false;
  const host = p.hostname.toLowerCase();
  return MEDIA_HOSTS.includes(host) || host.endsWith(".googleusercontent.com");
}

// ¿Es esta pestaña de Flow? (el motor solo obedece clics/hover reales pedidos desde ahí)
export function isFlowTabUrl(url) {
  try {
    const p = new URL(String(url));
    return p.protocol === "https:" && p.hostname === "flow.google.com";
  } catch {
    return false;
  }
}

// ¿Es esta URL (emitida por page-hook) el resultado del modo pedido? En vídeo, Flow
// manda también la miniatura como /image/<mismo uuid>: hay que ignorarla.
export function acceptsMediaUrl(mode, url) {
  if (!isAllowedMediaUrl(url) || String(url).startsWith("data:")) return false;
  const { hostname, pathname } = new URL(String(url));
  if (mode === "video") return hostname === "flow-content.google" && pathname.startsWith("/video/");
  return (hostname === "flow-content.google" && pathname.startsWith("/image/")) || pathname.startsWith("/asb/");
}

export function mediaIdFromUrl(url) {
  const u = String(url);
  let m = u.match(/flow-content\.google\/(?:image|video)\/([0-9a-f-]{36})/i);
  if (m) return m[1];
  m = u.match(/\/asb\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

// URL descargable de una imagen del grid: la del <img> con su id. Flow la FIRMA al pintar el
// grid (la de la red viene sin firma y da 403). Una imagen fuera de la vista puede no haber
// cargado aún (carga diferida) pero ya lleva la URL firmada: se acepta si trae Signature=.
// imgs: [{ src, loaded }]. Prefiere una ya cargada.
export function signedImageSrc(imgs, id) {
  if (!id) return null;
  const mine = (imgs || []).filter((i) => typeof i?.src === "string" && i.src.includes(id));
  return (mine.find((i) => i.loaded) || mine.find((i) => /[?&]Signature=/.test(i.src)))?.src || null;
}

// 0.6.2: Flow 20261030 pinta TODA la cuadrícula con /asb/ (sin el uuid que llega por la red), así
// que esperar el id costaba 15–20 s por imagen. Vale también la imagen nueva ya cargada (Plan C).
// imgs: [{ src, loaded }] en orden del DOM (lo nuevo primero).
export function gridUrlFor(imgs, id, knownIds, refIds) {
  return signedImageSrc(imgs, id)
    || newestResultImageUrl((imgs || []).filter((i) => i?.loaded).map((i) => i.src), knownIds, refIds);
}

// Cuando Flow vuelve a pintar la lista (recarga, filtro, cambio de tamaño de ventana) sus
// imágenes pasan a un enlace flow.google.com/asb/<token>=s512-rw, sin el id de la imagen.
// Ese enlace también se descarga; con "=s0" da la resolución completa en JPEG (verificado
// en vivo 2026-10-05: 768x1376, igual que la original).
export function asbFullSizeUrl(src) {
  const m = String(src || "").match(/^https:\/\/flow\.google\.com\/asb\/([A-Za-z0-9_-]+)/);
  return m ? `https://flow.google.com/asb/${m[1]}=s0` : null;
}

// Plan B si no aparece la URL firmada: la tarjeta del grid con el MISMO prompt cuya imagen
// /asb/ no estaba antes de generar (knownIds), la más reciente primero (orden del DOM).
// tiles: [{ prompt, src }].
// ¿Esta tarjeta es la del prompt? Con referencias, Flow muestra el texto solo hasta la primera
// mención (visto en vivo 2026-10-05): basta con que sea el inicio del prompt (y no vacío).
const normSpaces = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export function tileMatchesPrompt(tileText, prompt, withRefs = false) {
  if (!withRefs) return String(tileText ?? "").trim() === String(prompt ?? "").trim();
  const t = normSpaces(tileText);
  return t.length > 0 && normSpaces(prompt).startsWith(t);
}

// Generación con referencias: la tarjeta del prompt (la más nueva que coincide, orden del DOM)
// ya terminó y muestra una imagen que no estaba antes de generar. tiles: [{ prompt, pending,
// srcs }] con srcs = imágenes de la tarjeta SIN las miniaturas de referencia. Devuelve su src.
export function finishedTileSrc(tiles, prompt, knownIds) {
  const tile = (tiles || []).find((t) => tileMatchesPrompt(t?.prompt, prompt, true));
  if (!tile || tile.pending) return null;
  return (tile.srcs || []).find((s) => {
    const id = mediaIdFromUrl(s);
    return id && !(knownIds && knownIds.has(id));
  }) || null;
}

// Generación con referencias en vista de CUADRÍCULA (sin tarjetas con texto ni miniaturas de
// referencia, visto 2026-10-05): el resultado es la primera URL nueva llegada por red que ya está
// pintada en la página y no es una referencia del prompt (data-mention-id = uuid de la imagen).
// renderedIds: ids pintados EN ORDEN de la cuadrícula (lo nuevo sale arriba). Solo cuentan los
// primeros `top`: una imagen vieja que Flow reenvía y se pinta más abajo (scroll, carga diferida)
// no se toma por el resultado (revisión final 001).
export function pickRenderedCandidate(candidateIds, renderedIds, refIds, top = 4) {
  const head = new Set([...renderedIds].slice(0, top));
  return candidateIds.find((id) => id && head.has(id) && !refIds.has(id)) || null;
}

export function newTileImageForPrompt(tiles, prompt, knownIds, withRefs = false) {
  for (const t of tiles || []) {
    if (!tileMatchesPrompt(t?.prompt, prompt, withRefs)) continue;
    const url = asbFullSizeUrl(t.src);
    if (url && !(knownIds && knownIds.has(mediaIdFromUrl(t.src)))) return url;
  }
  return null;
}

// Plan C (último recurso, 2026-10-12): en VISTA CUADRÍCULA Flow no muestra .batch-container ni el
// texto del prompt, así que casar por prompt (newTileImageForPrompt) es imposible; y si la lista se
// re-pintó a /asb/ tampoco casa por id (el uuid de la red no está en el <img>). La imagen generada
// es la tarjeta MÁS NUEVA del grid (la primera en orden de DOM) cuyo id no estaba antes de generar.
// srcs: los src de flow-image-tile img, lo nuevo primero. Devuelve la URL descargable: /asb/ a
// resolución completa (=s0), o flow-content FIRMADA tal cual (la de la red sin firma daría 403).
export function newestResultImageUrl(srcs, knownIds, refIds = new Set()) {
  for (const src of srcs || []) {
    const id = mediaIdFromUrl(src);
    if (!id) continue;
    if (knownIds && knownIds.has(id)) continue; // ya estaba en el grid antes de generar
    if (refIds && refIds.has(id)) continue;      // es una referencia mencionada, no el resultado
    const full = asbFullSizeUrl(src);
    if (full) return full;
    if (/[?&]Signature=/.test(src)) return src;  // flow-content firmada (descargable)
  }
  return null;
}

// 0.6.3 (cliente «no se descargan todas / en desorden», 2026-11-02): el id FIJO de cada imagen está
// en <img data-media-id="uuid">. El que sale del enlace no sirve para reconocerla: el /asb/ va
// cifrado y cambia al repintarse, y la cuadrícula es virtual (tarjetas viejas entran al DOM más
// tarde). Comparar por el enlace hacía tomar una imagen VIEJA por la nueva. Visto en vivo 2026-11-02.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function tileMediaId({ dataId, src } = {}) {
  const d = String(dataId ?? "").trim();
  return UUID_RE.test(d) ? d : mediaIdFromUrl(src ?? "");
}

// URL descargable de la imagen que la red dijo que se generó (id), casada por su id fijo.
// tiles: [{ id, src, loaded }]. Cargada, o firmada aunque aún no haya cargado (carga diferida).
export function imageSrcForId(tiles, id) {
  if (!id) return null;
  const mine = (tiles || []).filter((t) => t && (t.id === id || String(t.src ?? "").includes(id)));
  return (mine.find((t) => t.loaded) || mine.find((t) => /[?&]Signature=/.test(String(t.src ?? "")))
    // 0.6.4: id EXACTO (data-media-id) de la red = imagen ya hecha aunque la tarjeta aún se esté pintando.
    || mine.find((t) => t.id === id && asbFullSizeUrl(t.src)))?.src || null;
}

// 0.6.4: vídeo nuevo arriba de la cuadrícula (lista virtual: en proyectos grandes el número de tarjetas pintadas
// no sube). before: títulos (aria-label) de las tarjetas de vídeo antes de generar, en orden; now: [{ label, thumb }].
// Nuevo = TODA la lista bajó un puesto (now[1..m] = before[0..m-1]) y no es la misma de antes. Los títulos se
// repiten («Repetir vídeo» da el mismo título): por eso se compara la secuencia y no solo el primero.
export function prependedVideoTile(before, now) {
  const first = (now || [])[0];
  if (!before?.length || !first?.label || !first.thumb) return null;
  const m = Math.min(3, before.length, now.length - 1);
  if (m < 1) return null;
  const labels = now.map((t) => t?.label);
  const shifted = before.slice(0, m).every((l, k) => labels[k + 1] === l);
  const ambiguous = before.slice(0, m).every((l, k) => labels[k] === l); // también encaja sin moverse
  return shifted && !ambiguous ? first.thumb : null;
}

// Resultado sin id de la red: SOLO la tarjeta de arriba del todo (la más nueva) y solo cuando ya
// cargó y su id no estaba antes (ni es una referencia). Si aún carga, null (se vuelve a mirar):
// nunca se baja a una tarjeta de más abajo. tiles: [{ id, src, loaded }] en orden del DOM.
export function newestResultTile(tiles, knownIds, refIds = new Set()) {
  const top = (tiles || [])[0];
  if (!top || !top.loaded || !top.id) return null;
  if (knownIds?.has(top.id) || refIds?.has(top.id)) return null;
  const src = String(top.src ?? "");
  return asbFullSizeUrl(src) || (/[?&]Signature=/.test(src) ? src : null);
}

// 0.6.3: el respaldo por la cuadrícula (sin aviso de la red) solo da por terminada la imagen si se
// vio aparecer la tarjeta «cargando» de ESTA generación y pasaron ≥ 5 s (en la prueba de 35 aceptó
// la imagen anterior 1–3 s después de pulsar Generar).
export function domResultAllowed({ sawNewPending = false, elapsedMs = 0 } = {}) {
  return !!sawNewPending && elapsedMs >= 5000;
}

// Índice de la tarjeta MÁS NUEVA (primera en el DOM) cuya miniatura no estaba antes de generar
// (knownIds). Para la descarga del VÍDEO (Foto→Vídeo / vídeo normal): `findSignedVideoUrl` casaba
// la tarjeta por el id, pero al re-pintarse el grid la miniatura pasa a /asb/ sin el id y no
// aparecía → «vídeo no se pudo descargar». thumbSrcs: src de la miniatura de cada flow-video-tile,
// lo nuevo primero. Devuelve -1 si ninguna es nueva (no tomar un clip anterior).
export function newestNewTileIndex(thumbSrcs, knownIds) {
  const list = thumbSrcs || [];
  for (let i = 0; i < list.length; i++) {
    const id = mediaIdFromUrl(list[i]);
    if (id && !(knownIds && knownIds.has(id))) return i;
  }
  return -1;
}

// ¿URL del medio pedido y NUEVA? `knownIds` = ids de medios que ya estaban en el grid
// antes de pulsar Generar: si Flow reenvía el listado del proyecto (p. ej. con un hook
// recién instalado tras actualizar la extensión), no se toma una imagen vieja como resultado.
export function isNewMediaUrl(mode, url, knownIds) {
  if (!acceptsMediaUrl(mode, url)) return false;
  const id = mediaIdFromUrl(url);
  return !(knownIds && id && knownIds.has(id));
}

// 0.6.2: espera mínima. Con «Tiempo máx.» muy bajo (p. ej. 15 s) la extensión se rendía antes de
// que Flow terminara la imagen (salía timeout con la imagen ya hecha).
export function minWaitSec(sec, video, { lowPriority = false } = {}) {
  const min = video ? (lowPriority ? 600 : 180) : 60; // 0.6.4: Lower Priority es la cola lenta de Google
  return Number.isFinite(sec) && sec > min ? sec : min;
}

// Lo que se le pide al content script para generar UN ítem, en el modo con que se
// añadió. El vídeo usa su propio formato (videoAspectRatio), corregido a 16:9 / 9:16
// por si quedó un valor antiguo no válido.
export function generationRequest(item, settings, refs = []) {
  // Foto→Vídeo (004): la imagen va como primer fotograma; el prompt va tal cual (sin instrucciones ni refs).
  const frame = item.frame?.imageKey ? { imageKey: item.frame.imageKey, hash: item.frame.hash, name: item.frame.name } : null;
  const video = item.media === "video" || !!frame;
  const composedPrompt = frame ? item.prompt : composePrompt(item.prompt, item.instr, { withRefs: refs.length > 0, video });
  return {
    // Instrucciones del lote (002): escena → indicaciones → Style: frase (ítems sin instr: igual que antes).
    prompt: composedPrompt,
    mode: video ? "video" : "image",
    maxTimeSec: video ? settings.maxTimeVideo : settings.maxTimePerGeneration,
    aspectRatio: video ? coerceVideoRatio(settings.videoAspectRatio) : settings.aspectRatio,
    model: settings.model,
    videoModel: settings.videoModel,
    videoResolution: settings.videoResolution,
    videoDuration: settings.videoDuration,
    // Referencias (001 imagen, 003 vídeo: en modo Ingredientes la mención adjunta la foto). Al content script le basta esto.
    refs: frame ? [] : refs.map(({ tag, imageKey, hash, name }) => ({ tag, imageKey, hash, name })),
    frame,
  };
}

// --- Botón "Agente" de Flow --------------------------------------------------------------
// Con el modo Agente encendido Flow quita el texto del botón de ajustes y los toggles
// Imagen/Vídeo del menú (verificado en vivo 2026-10-05). Su clase interna varía entre
// versiones de Flow, así que se reconoce también por su texto y su estado.
// c = { pressed, checked, selected, cls } (atributos aria-* y className del control).
export function isAgentChipOn(c) {
  if (!c) return false;
  if (c.pressed === "true" || c.checked === "true" || c.selected === "true") return true;
  return /(^|[\s_-])(checked|selected|active)\b|chip-checked|--selected/.test(String(c.cls || ""));
}

// cands = [{ key, text, cls, inSwitch }]. 0.8.26: dos builds (chip clásico y
// flow-agent-mode-switch > button.switch) y etiquetas «Flow agent»/«Agente»/«Agent».
// `agent-action-button` es otro botón (ajustes/acciones del agente): NUNCA se elige.
export function pickAgentChip(cands) {
  const list = cands || [];
  const clsOf = (c) => String(c.cls || "");
  const isChip = (c) => /\bagent-mode-chip\b/.test(clsOf(c));
  const isSwitch = (c) => /\bswitch\b/.test(clsOf(c)) && (c.inSwitch === true || /agent-mode-switch/.test(clsOf(c)));
  const isGenericAgentAction = (c) => /\bagent-action-button\b/.test(clsOf(c)) && !isChip(c) && !isSwitch(c);
  const usable = list.filter((c) => !isGenericAgentAction(c));
  return usable.find(isChip) ||
    usable.find(isSwitch) ||
    usable.find((c) => /^(flow agent|agente|agent)$/i.test(String(c.text || "").trim())) || null;
}

// Botón de cierre del panel de agente (flow-agent-panel): debe estar dentro del panel y
// FUERA de flow-creative-agent-prompt-box; icono right_panel_close/close o aria-label exacto
// close/cerrar. Si hay más de una coincidencia estructural devuelve null (nunca adivina).
// cands = [{ key, label, icon, inPanel?, inAgentPromptBox? }].
export function pickAgentPanelClose(cands) {
  const hits = (cands || []).filter((c) => {
    if (c.inPanel === false || c.inAgentPromptBox === true) return false;
    const icon = String(c.icon ?? "").trim();
    const label = String(c.label ?? "").trim();
    return icon === "right_panel_close" || icon === "close" || /^(cerrar|close)$/i.test(label);
  });
  return hits.length === 1 ? hits[0] : null;
}

// Señal inequívoca de modo Agente aunque no se encuentre su botón: el menú de ajustes no
// trae el toggle de modo (Imagen/Vídeo) y el botón de ajustes no muestra texto.
export function looksLikeAgentMode({ hasModeToggle, settingsLabel }) {
  return !hasModeToggle && !String(settingsLabel ?? "").trim();
}

// Hay versiones de Flow (telemetría desde 2026-10-18) cuyo menú de ajustes no trae el selector
// Imagen/Vídeo ni x1-x4; su etiqueta sale recortada ("Nano Banana 2.1 ▭", "8s"). Si la etiqueta
// ya muestra el modo pedido se puede seguir sin el selector. Sin texto no confirma nada (Agente).
export function modeShownInLabel(label, { video, marker = "Nano Banana" } = {}) {
  const text = String(label ?? "").trim();
  if (!text) return false;
  return new RegExp(escapeRe(marker), "i").test(text) !== !!video;
}

// --- Referencias en Flow (función 001) ---------------------------------------------------
export function projectIdFromUrl(url) {
  const m = String(url || "").match(/\/project\/([^/?#]+)/);
  return m ? m[1] : null;
}

// Texto de un .asset-item de Flow: "<nombre>\nImagen" o "<nombre> Imagen".
export function assetNameFromItemText(text) {
  return String(text || "").split("\n")[0].trim().replace(/\s+(Imagen|Image|Video|Vídeo)$/i, "").trim();
}

// Texto que se escribe en el buscador del selector @ tras abrirlo con "@" (verificado en vivo
// 2026-10-05: escribir "@" y luego el nombre filtra la lista; escribirlo todo junto NO).
export function mentionFilterText(name) {
  return String(name || "").replace(/\.webp$/i, "");
}

// Orden en que probar las pestañas de Flow. Antes valía "la activa" de CUALQUIER ventana y, con
// Flow abierto en dos ventanas, se trabajaba en la que el usuario no veía (visto 2026-10-05).
// 1) la pestaña con la que ya iba el lote, 2) la activa de la ventana en uso, 3) otras de esa
// ventana, 4) activas de otras ventanas, 5) el resto.
export function orderFlowTabs(tabs, focusedWindowId, preferTabId = null) {
  const rank = (t) =>
    t.id === preferTabId ? 0
    : t.windowId === focusedWindowId && t.active ? 1
    : t.windowId === focusedWindowId ? 2
    : t.active ? 3
    : 4;
  return [...tabs].sort((a, b) => rank(a) - rank(b));
}

// ¿El punto (CSS px del viewport) está dentro de la ventana? Un clic CDP fuera no llega a nada.
export function pointInViewport(x, y, width, height) {
  return x >= 0 && y >= 0 && x < width && y < height;
}

// Paso de la telemetría cuando falla una mención: la referencia va por su número (ref1, ref2…),
// nunca por su etiqueta, que puede ser el nombre de una persona (revisión final 001).
export function mentionFailStep(index, reason) {
  return index >= 0 ? `mencion ref${index + 1}:${reason}` : `mencion ${reason}`;
}

// Aviso de Flow «Derechos para usar esta imagen / este video» (sale al subir contenido; visto
// 2026-10-05). Es una declaración legal del usuario: la extensión NO lo acepta, pausa y avisa.
export function isRightsNotice(text) {
  return /derechos para usar|rights to use/i.test(String(text || ""));
}

// Cómo escribir cada trozo del prompt con referencias. Verificado en vivo (2026-10-06): el texto
// PEGADO después de una mención se ve en la caja pero Flow no lo guarda (se enviaba solo hasta la
// 1.ª mención: se perdían la escena, el estilo y las indicaciones). Tras una mención => teclado real.
export function segmentWriteModes(segments) {
  let afterMention = false;
  return segments.map((s) => {
    if ("ref" in s) { afterMention = true; return "mention"; }
    return afterMention ? "type" : "paste";
  });
}

// ¿La lista del selector @ ya está filtrada? (todas las filas contienen el filtro). Si se pulsa
// antes, Flow redibuja la lista y el clic se pierde (verificado en vivo 2026-10-05).
// Selector «@»: desde 2026-11-04 Flow lo abre a pantalla completa y su buscador ya no toma el foco
// solo (verificado en vivo). Si la lista está y el buscador existe sin foco, hay que enfocarlo.
export function pickerSearchStep({ items, hasSearch, focused }) {
  if (!(items > 0) || !hasSearch) return "esperar";
  return focused ? "listo" : "enfocar";
}

export function pickerFiltered(names, filter) {
  const f = String(filter || "").toLowerCase();
  return names.length > 0 && names.every((n) => String(n).toLowerCase().includes(f));
}

// ¿Están EXACTAMENTE las menciones esperadas (por nombre, con id de activo)?
export function mentionsMatch(expectedNames, chips) {
  const got = chips.filter((c) => c.id).map((c) => c.name).sort();
  const want = [...expectedNames].sort();
  return got.length === want.length && got.every((n, i) => n === want[i]);
}

// Las respuestas de batchexecute traen JSON dentro de JSON: la URL del vídeo llega con escapes
// DOBLES (\u0026 en vez de &). Des-escapar un solo nivel la cortaba en «?Expires» (sin firma →
// 403) y por eso la extensión tenía que ir a buscar el vídeo con hover (frágil). Se repite hasta
// que no cambie. Copia en content/page-hook.js (que no puede importar módulos): mantener iguales.
export function deepUnescape(text) {
  let out = String(text ?? "");
  let prev;
  do {
    prev = out;
    out = out.replace(/\\\\/g, "\\").replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
  } while (out !== prev);
  return out;
}

// URL de vídeo recibida por la red que ya se puede descargar tal cual (firmada y completa).
// Verificado en vivo 2026-10-19: 200 video/mp4. Si no, null (se recurre al hover del grid).
export function directVideoUrl(url) {
  try {
    const u = new URL(String(url || ""));
    if (u.hostname !== "flow-content.google" || !u.pathname.startsWith("/video/")) return null;
    return u.searchParams.get("Signature") && u.searchParams.get("Expires") ? String(url) : null;
  } catch {
    return null;
  }
}

// --- 0.6.2: Flow 20261030 ya no manda flow-content.google/video por la red: el vídeo solo
// aparece como tarjeta del grid con enlaces /asb/ (que redirigen a googlevideo.com). Visto en
// vivo el 30-oct con un vídeo Omni (sondeo jwpduf sin URL; al terminar as29s con /asb/).

// Miniatura del vídeo recién terminado según la cuadrícula, o null. Terminado = hay MÁS tarjetas de
// vídeo que antes de generar, ninguna cargando, y la primera (la más nueva) tiene un enlace que no
// estaba. Contar tarjetas evita tomar como nuevo un vídeo viejo si Flow re-pinta la lista con otros enlaces.
export function finishedVideoThumb({ thumbs, countBefore, pending, knownIds }) {
  const list = thumbs || [];
  if (pending > 0 || list.length <= countBefore) return null;
  const id = mediaIdFromUrl(list[0]);
  return id && !(knownIds && knownIds.has(id)) ? list[0] : null;
}

// Cómo sacar el enlace del vídeo de su tarjeta. En ventanas pequeñas (laptop) Flow pinta la tarjeta en
// modo «móvil» y el hover NO carga el <video> (visto en vivo 2026-11-04): se abre la tarjeta, que sí lo trae.
// En pantalla grande se prueba primero el hover (más rápido) y, si no sale, también se abre.
export function videoUrlPlan({ mobile }) {
  return mobile ? ["abrir"] : ["hover", "abrir"];
}

// Enlace descargable del <video> de una tarjeta: el firmado de flow-content (Flow de antes; con id
// si se conoce) o el /asb/ de flow.google.com (Flow 20261030; su token no es el de la miniatura).
export function videoTileSrc(src, matchId) {
  const s = String(src || "");
  if (!isAllowedMediaUrl(s) || s.startsWith("data:")) return null;
  const { hostname, pathname } = new URL(s);
  if (pathname.startsWith("/asb/") && (hostname === "flow.google.com" || hostname.endsWith(".googleusercontent.com"))) return s;
  if (!s.includes("Signature=") || !pathname.startsWith("/video/")) return null;
  return !matchId || s.includes("/video/" + matchId) ? s : null;
}

// 0.6.4: el /asb/ del vídeo termina en «=mm,22,15» y Google sirve el primero que exista. Recién terminado solo
// está el 15 (provisional, su descarga entera da 403: cliente Lower Priority 2026-11-03); el 22 (mp4 definitivo)
// llega después. Devuelve el enlace que pide solo el 22, o null si no aplica.
export function finalVideoUrl(src) {
  const m = String(src || "").match(/^(https:\/\/flow\.google\.com\/asb\/[A-Za-z0-9_-]+)=mm,([\d,]+)$/);
  // La lista es la calidad que eligió el usuario (22 = 720p, 18 = 360p) + el provisional 15: se quita solo el 15.
  const keep = m ? m[2].split(",").filter((f) => f && f !== "15") : [];
  return keep.length ? `${m[1]}=mm,${keep.join(",")}` : null;
}

// ¿Hay que bajarlo con el depurador? Los /asb/ de vídeo redirigen a googlevideo.com y la página no
// puede leerlos (CORS): intentarlo primero solo hacía perder tiempo (prueba en vivo 30-oct).
export function pageCannotReadMedia(url) {
  try {
    return new URL(String(url)).pathname.startsWith("/asb/");
  } catch {
    return false;
  }
}

// 0.6.4 (petición del usuario, 2026-11-03): al elegir «Lower Priority» el «Tiempo máx. por vídeo» del panel sube
// solo a 600 s (la cola lenta de Google) y se guarda el que había; al volver a otro modelo se recupera.
// null = no hay nada que cambiar.
export const LOW_PRIORITY_MAX_TIME = 600;
export function maxTimeForModelChange({ prevModel, nextModel, maxTimeVideo, savedMaxTimeVideo = null }) {
  const was = isLowPriorityModel(prevModel), now = isLowPriorityModel(nextModel);
  if (!was && now) return { maxTimeVideo: Math.max(+maxTimeVideo || 0, LOW_PRIORITY_MAX_TIME), savedMaxTimeVideo: +maxTimeVideo || null };
  if (was && !now) return { maxTimeVideo: savedMaxTimeVideo ?? maxTimeVideo, savedMaxTimeVideo: null };
  return null;
}
