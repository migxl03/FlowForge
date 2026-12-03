// Instrucciones del lote (función 002): estilo + indicaciones que se aplican a todas las escenas.
// Cada prompt guarda una COPIA al añadirse a la cola; el texto completo se monta al enviarlo a Flow.
import { resolveRefs, refsSourceText, findTags } from "./references.js";
import { parsePrompts, createItem } from "./queue-model.js";

export const INSTRUCTIONS_KEY = "faBatchInstructions";
export const MAX_INSTRUCTIONS_LEN = 2000;
export const MAX_STYLE_LEN = 500;

// Frases en inglés: los modelos de Flow responden mejor así aunque el prompt esté en español.
export const STYLES = [
  { id: "none", label: "Ninguno", text: "" },
  { id: "realistic", label: "Realista", text: "photorealistic, natural lighting, realistic textures and fine details, professional camera" },
  { id: "cinematic", label: "Cinematográfico", text: "cinematic film still, dramatic cinematic lighting, shallow depth of field, color graded" },
  { id: "animated3d", label: "Animado 3D", text: "3D animated film style, stylized characters, soft global illumination, vibrant colors" },
  { id: "anime", label: "Anime", text: "anime style, Japanese animation, clean line art, cel shading" },
  { id: "drawn", label: "Dibujado", text: "hand-drawn illustration, expressive line art, detailed drawing" },
  { id: "watercolor", label: "Acuarela", text: "watercolor painting, soft washes of color, visible paper texture" },
  { id: "comic", label: "Cómic", text: "comic book style, bold ink outlines, halftone shading, graphic novel look" },
];
const BY_ID = new Map(STYLES.map((s) => [s.id, s]));

export function defaultInstructions() {
  return { version: 1, styleId: "none", styleTexts: {}, text: "", collapsed: false };
}

// Datos guardados ilegibles o de otra versión => valores por defecto (nunca rompen el panel).
export function sanitizeInstructions(raw) {
  const d = defaultInstructions();
  if (!raw || typeof raw !== "object" || raw.version !== 1) return d;
  const styleTexts = {};
  if (raw.styleTexts && typeof raw.styleTexts === "object") {
    for (const [id, t] of Object.entries(raw.styleTexts)) {
      if (id !== "none" && BY_ID.has(id) && typeof t === "string") styleTexts[id] = t.slice(0, MAX_STYLE_LEN);
    }
  }
  return {
    version: 1,
    styleId: BY_ID.has(raw.styleId) ? raw.styleId : "none",
    styleTexts,
    text: typeof raw.text === "string" ? raw.text.slice(0, MAX_INSTRUCTIONS_LEN) : "",
    collapsed: !!raw.collapsed,
  };
}

// Frase del estilo: la editada por el cliente o la de por defecto.
export function styleTextFor(settings, styleId = settings.styleId) {
  if (styleId === "none" || !BY_ID.has(styleId)) return "";
  return settings.styleTexts?.[styleId] ?? BY_ID.get(styleId).text;
}

// Copia que guarda cada ítem al añadirse (null = el prompt va como siempre).
export function instructionSnapshot(settings) {
  const s = sanitizeInstructions(settings);
  const styleText = styleTextFor(s).trim();
  const text = s.text.trim();
  if (!styleText && !text) return null;
  return { styleId: s.styleId, styleLabel: BY_ID.get(s.styleId).label, styleText, text };
}

const ENDS_SENTENCE = /[.!?]$/;
// Sin referencias: escena → indicaciones → Style: frase.
// Con referencias: escena → estilo REFORZADO → indicaciones. Probado en vivo (2026-10-06): el estilo
// al final funciona solo, pero con fotos de referencia el modelo copiaba su aspecto (foto real =>
// imagen realista); delante de las menciones y pidiendo redibujarlas, el estilo pesa más.
// La escena va SIEMPRE primero: Flow muestra en la tarjeta el texto solo hasta la 1.ª mención, y así
// cada tarjeta empieza distinto (la extensión reconoce cada resultado).
// Con referencias se pide además UNA escena: con una referencia en forma de lámina (varias poses con
// rótulos) el modelo copiaba la lámina entera (visto en vivo 2026-10-05/06).
export const SINGLE_SCENE = "Create one single scene: no collage, no character sheet, no text labels.";
// video (función 003): «Render the entire video…» y sin la frase de una sola escena (es de imagen).
export function composePrompt(scene, instr, { withRefs = false, video = false } = {}) {
  const single = withRefs && !video ? SINGLE_SCENE : "";
  if (!instr && !single) return String(scene ?? "");
  const styleText = instr?.styleText || "";
  const style = !styleText ? ""
    : withRefs
      ? `Render the entire ${video ? "video" : "image"} in ${styleText}. Keep each reference character's identity (face, hair, outfit) but redraw them in this style.`
      : `Style: ${styleText}`;
  const parts = (withRefs ? [scene, style, single, instr?.text] : [scene, instr?.text, style])
    // Una sola línea: Flow convierte los saltos en párrafos y la tarjeta ya no coincidiría con el
    // texto enviado (no se detectarían rechazos ni funcionaría el plan B de descarga).
    .map((p) => String(p ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return parts.reduce((acc, p) => (!acc ? p : ENDS_SENTENCE.test(acc) ? `${acc} ${p}` : `${acc}. ${p}`), "");
}

// Marca corta para la cola del panel.
export function instructionBadge(instr) {
  if (!instr) return "";
  const style = instr.styleId !== "none" && instr.styleText ? instr.styleLabel : "";
  if (style && instr.text) return `${style} + indicaciones`;
  return style || (instr.text ? "Indicaciones" : "");
}

// Ítems nuevos de la cola con la copia de las instrucciones (structuredClone: cambiarlas luego
// en el panel no toca los ítems ya añadidos). Refs = escena + indicaciones (imagen y vídeo).
export function newQueueItems(text, media, instr, library) {
  return parsePrompts(text).map((line) => {
    const it = { ...createItem(line, media), instr: instr ? structuredClone(instr) : null };
    if (!library) return it; // imagen y vídeo (función 003)
    const { refs, missingTags } = resolveRefs(refsSourceText(it), library);
    return { ...it, refs, missingTags, refsLibraryId: library.id, refsManual: false };
  });
}

// Etiquetas de las indicaciones y si existen en la biblioteca activa (marcas ✓ / ⚠ del panel).
export function instructionTagStatus(text, library) {
  const have = new Set(((library && library.refs) || []).map((r) => String(r.tag).toLowerCase()));
  return findTags(text).map((tag) => ({ tag, ok: have.has(tag) }));
}

export async function loadInstructions(area) {
  const o = await area.get(INSTRUCTIONS_KEY);
  return sanitizeInstructions(o?.[INSTRUCTIONS_KEY]);
}
