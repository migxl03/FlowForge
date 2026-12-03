// Bibliotecas de referencias: lógica PURA (sin chrome.* ni DOM). Etiquetas "@hero",
// Auto-Tag sobre la cola y troceo del prompt para escribirlo en Flow con menciones.
// Ver docs/superpowers/specs/2026-10-05-001-bibliotecas-referencias-design.md

export const MAX_REFS_PER_LIBRARY = 999;
export const MAX_LIBRARIES = 999;

const TAG_RE = /^[\p{L}\p{N}_]{1,30}$/u;
// "@" al inicio o tras algo que no sea letra/dígito/_/@ ; etiqueta completa (sin seguir con letra/dígito/_).
const TAG_IN_TEXT = /(^|[^\p{L}\p{N}_@])@([\p{L}\p{N}_]{1,30})(?![\p{L}\p{N}_])/gu;

export function normalizeTag(raw) {
  return String(raw ?? "").normalize("NFC").trim().replace(/^@/, "").toLowerCase();
}

export function validateTag(raw, existingTags = []) {
  const tag = normalizeTag(raw);
  if (!tag) return { ok: false, tag, error: "La etiqueta no puede estar vacía" };
  if (!TAG_RE.test(tag)) return { ok: false, tag, error: "Usa solo letras, números y _ (máx. 30)" };
  if (existingTags.map(normalizeTag).includes(tag)) {
    return { ok: false, tag, error: `La etiqueta @${tag} ya existe en esta biblioteca` };
  }
  return { ok: true, tag, error: null };
}

// Etiquetas del texto: [{ index, prefix, tag, length }] (index = posición del prefijo).
function scanTags(prompt) {
  const out = [];
  // NFC: una ñ escrita como n + tilde combinada cuenta como ñ (si no, @Niña se cortaba en @Ni).
  for (const m of String(prompt ?? "").normalize("NFC").matchAll(TAG_IN_TEXT)) {
    out.push({ index: m.index, prefix: m[1], tag: m[2].toLowerCase(), length: m[0].length });
  }
  return out;
}

export function findTags(prompt) {
  const seen = [];
  for (const { tag } of scanTags(prompt)) if (!seen.includes(tag)) seen.push(tag);
  return seen;
}

export function resolveRefs(prompt, library) {
  if (!library) return { refs: [], missingTags: [] };
  const byTag = new Map((library.refs || []).map((r) => [normalizeTag(r.tag), r]));
  const refs = [];
  const missingTags = [];
  for (const tag of findTags(prompt)) {
    const r = byTag.get(tag);
    if (r) refs.push({ refId: r.id, tag });
    else missingTags.push(tag);
  }
  return { refs, missingTags };
}

// Texto donde se buscan las etiquetas de un ítem: la escena y, si las tiene, sus indicaciones
// del lote (función 002: las referencias de las indicaciones se adjuntan en todas las escenas).
export function refsSourceText(item) {
  return [item?.prompt, item?.instr?.text].filter(Boolean).join(" ");
}

export function autoTagQueue(queue, library, { overwriteManual = false } = {}) {
  const summary = { analyzed: 0, withRefs: 0, withoutRefs: 0, missing: [], skippedManual: 0 };
  const next = queue.map((item) => {
    const eligible = item.status === "pending" || item.status === "error"; // imagen y vídeo (función 003)
    if (!eligible) return item;
    if (item.frame?.imageKey) return item; // Foto→Vídeo (004): sin referencias (se descartarían y gastarían cupo)
    if (item.refsManual && !overwriteManual) {
      summary.skippedManual++;
      return item;
    }
    const { refs, missingTags } = resolveRefs(refsSourceText(item), library);
    summary.analyzed++;
    if (refs.length) summary.withRefs++;
    else summary.withoutRefs++;
    for (const t of missingTags) if (!summary.missing.includes(t)) summary.missing.push(t);
    return { ...item, refs, missingTags, refsLibraryId: library ? library.id : null, refsManual: false };
  });
  return { queue: next, summary };
}

// Trocea el prompt: cada etiqueta de refTags (1.ª aparición) => {ref}; el resto => texto, y las
// etiquetas que no son referencia pierden el "@" (para no abrir el selector @ de Flow).
// Las referencias que no aparecen en el texto (añadidas a mano) van al final.
export function splitPromptSegments(prompt, refTags) {
  const text = String(prompt ?? "").normalize("NFC"); // mismas posiciones que scanTags
  const wanted = refTags.map(normalizeTag);
  const used = new Set();
  const segs = [];
  const pushText = (t) => {
    if (!t) return;
    const last = segs[segs.length - 1];
    if (last && "text" in last) last.text += t;
    else segs.push({ text: t });
  };
  let pos = 0;
  for (const { index, prefix, tag, length } of scanTags(text)) {
    pushText(text.slice(pos, index) + prefix);
    if (wanted.includes(tag) && !used.has(tag)) {
      segs.push({ ref: tag });
      used.add(tag);
    } else {
      pushText(text.slice(index + prefix.length + 1, index + length)); // sin "@", tal como lo escribió
    }
    pos = index + length;
  }
  pushText(text.slice(pos));
  for (const tag of wanted) {
    if (used.has(tag)) continue;
    segs.push({ text: " " });
    segs.push({ ref: tag });
    used.add(tag);
  }
  return segs;
}

// Resumen para el panel y para la revisión al Iniciar (solo pendientes de imagen). Cada ítem se
// comprueba contra SU biblioteca (refsLibraryId): cambiar la activa no invalida lo ya mapeado.
// Texto del resultado del Auto-Tag para el panel.
export function autoTagMessage(s) {
  if (!s.analyzed && !s.skippedManual) return "Auto-Tag: no hay prompts de imagen en cola para analizar";
  const n = s.missing.length;
  return `Auto-Tag completado · ${s.analyzed} prompt${s.analyzed === 1 ? "" : "s"} · ${s.withRefs} con referencias · ${s.withoutRefs} sin referencias` +
    (n ? ` · ${n} etiqueta${n === 1 ? "" : "s"} no encontrada${n === 1 ? "" : "s"}: ${s.missing.map((t) => "@" + t).join(", ")}` : "") +
    (s.skippedManual ? ` · ${s.skippedManual} corregido${s.skippedManual === 1 ? "" : "s"} a mano sin tocar` : "");
}

export function queueRefsSummary(queue, libraries) {
  const idsByLib = new Map((libraries || []).map((l) => [l.id, new Set((l.refs || []).map((r) => r.id))]));
  const out = { withRefs: 0, without: 0, warnings: 0, missingTags: [], deletedRefs: 0 };
  for (const it of queue) {
    if (it.status !== "pending") continue; // imagen y vídeo (función 003)
    const refs = it.refs || [];
    if (refs.length) out.withRefs++;
    else out.without++;
    const ids = idsByLib.get(it.refsLibraryId) || new Set();
    const deleted = refs.filter((r) => !ids.has(r.refId)).length;
    const missing = it.missingTags || [];
    out.deletedRefs += deleted;
    for (const t of missing) if (!out.missingTags.includes(t)) out.missingTags.push(t);
    if (deleted || missing.length) out.warnings++;
  }
  return out;
}

export function flowAssetName(tag, hash) {
  return `fa-${normalizeTag(tag)}-${hash}.webp`;
}

export function refsForGeneration(item, library) {
  const byId = new Map(((library && library.refs) || []).map((r) => [r.id, r]));
  const refs = [];
  const missing = [];
  for (const { refId, tag } of item.refs || []) {
    const r = byId.get(refId);
    if (!r) {
      missing.push(tag);
      continue;
    }
    refs.push({ tag: r.tag, refId: r.id, imageKey: r.imageKey, hash: r.hash, name: flowAssetName(r.tag, r.hash) });
  }
  return { refs, missing };
}
