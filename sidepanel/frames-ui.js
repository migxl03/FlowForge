// Pantalla «Foto→Vídeo» (función 004): imágenes + prompts por línea → parejas → «Generar N vídeos».
// El borrador vive en frame-store (sobrevive a cerrar el panel); el background lo convierte en ítems.
import { makeFrameStore } from "../shared/frame-store.js";
import { makeIdbImageStore } from "../shared/library-store.js";
import { prepareImage, checkInputFile } from "../shared/image-prep.js";
import { MSG } from "../shared/messages.js";
import { parsePrompts } from "../shared/queue-model.js";
import { isLowPriorityModel } from "../shared/flow-options.js";
import { pairStatus, buildPairs, sortFilesByName, frameQuotaWarning, frameAssetName, MAX_FRAME_IMAGES, FRAME_VIDEO_DAILY_LIMIT } from "../shared/frames.js";
import { trapDialog } from "./modal.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function mountFrames({ editRoot, send, getAccount, onOpenVideoSettings, beforeGenerate = async () => true }) {
  const $ = (id) => document.getElementById(id);
  const store = makeFrameStore(chrome.storage.local, makeIdbImageStore("fa-frames"));
  const urls = new Map();
  let replacingId = null;
  let saveTimer = null;

  const loading = new Map(); // lecturas en curso: dos peticiones a la vez de la misma clave comparten una
  function thumbUrl(key) {
    if (urls.has(key)) return Promise.resolve(urls.get(key));
    if (!loading.has(key)) {
      loading.set(key, (async () => {
        try {
          const rec = await store.getImage(key);
          if (!rec?.thumb) return null;
          const u = URL.createObjectURL(rec.thumb);
          urls.set(key, u);
          return u;
        } finally { loading.delete(key); }
      })());
    }
    return loading.get(key);
  }

  // Prepara archivos (validación + WebP); devuelve los listos y los nombres que fallaron.
  async function prepareFiles(files) {
    const ready = [], failed = [];
    for (const f of files) {
      if (checkInputFile(f)) { failed.push(f.name); continue; }
      try { ready.push({ ...(await prepareImage(f)), fileName: f.name }); }
      catch { failed.push(f.name); }
    }
    return { ready, failed };
  }

  function say(text) { $("framesMsg").textContent = text || ""; }

  async function addFiles(fileList) {
    const files = sortFilesByName([...fileList]);
    if (!files.length) return;
    say("Preparando imágenes…");
    const { ready, failed } = await prepareFiles(files);
    const { skipped } = await store.addImages(ready);
    const notes = [];
    if (failed.length) notes.push(`No se pudo cargar: ${failed.join(", ")}`);
    if (skipped) notes.push(`Máximo ${MAX_FRAME_IMAGES} imágenes: ${skipped} no se añadieron.`);
    say(notes.join(" · "));
    await refresh();
  }

  async function refresh() {
    const d = await store.getDraft();
    const typing = document.activeElement === $("framesPrompts");
    if (!typing) $("framesPrompts").value = d.prompts;
    const promptText = typing ? $("framesPrompts").value : d.prompts;
    const n = parsePrompts(promptText).length;
    $("framesPromptCount").textContent = `${n} prompt${n === 1 ? "" : "s"}`;

    const rows = [];
    for (const [i, img] of d.images.entries()) {
      const u = await thumbUrl(img.imageKey);
      rows.push(`<li data-id="${esc(img.id)}"><span class="f-num">${i + 1}</span>` +
        (u ? `<img src="${u}" alt="" data-replace="${esc(img.id)}" title="Clic para reemplazar">` : `<span>⚠</span>`) +
        `<span class="f-name" title="${esc(img.fileName)}">${esc(img.fileName)}</span><span class="f-actions">` +
        `<button class="btn btn-ghost btn-icon" data-up="${esc(img.id)}" aria-label="Subir"${i === 0 ? " disabled" : ""}>↑</button>` +
        `<button class="btn btn-ghost btn-icon" data-down="${esc(img.id)}" aria-label="Bajar"${i === d.images.length - 1 ? " disabled" : ""}>↓</button>` +
        `<button class="btn btn-ghost btn-icon" data-del="${esc(img.id)}" aria-label="Quitar">✕</button></span></li>`);
    }
    $("framesList").innerHTML = rows.join("");

    const pr = [];
    for (const p of buildPairs(d.images, promptText)) {
      const u = await thumbUrl(p.image.imageKey);
      pr.push(`<li><span class="f-num">${p.index}</span>${u ? `<img src="${u}" alt="">` : ""}` +
        `<span class="f-text${p.line ? "" : " missing"}">→ ${p.line ? esc(p.line) : "falta su prompt"}</span></li>`);
    }
    $("framesPairs").innerHTML = pr.join("");

    const st = pairStatus(d.images.length, promptText);
    const acc = getAccount();
    const warn = st.ok ? frameQuotaWarning(st.images, acc.frameRemaining) : null;
    $("framesStatus").textContent = (st.ok ? "✓ " : "✕ ") + st.message;
    $("framesStatus").className = "frames-status " + (st.ok ? "ok" : "bad");
    $("framesGenerate").disabled = !st.ok || !!warn;
    $("framesGenerate").innerHTML = `<svg class="i"><use href="#i-play"/></svg>Generar ${st.ok ? st.images + " " : ""}vídeo${st.ok && st.images === 1 ? "" : "s"}`;
    $("framesFree").textContent = warn || (acc.frameRemaining != null ? `Modo personal: te quedan ${acc.frameRemaining} de ${FRAME_VIDEO_DAILY_LIMIT} vídeos hoy` : "");
    const s = acc.settings || {};
    $("framesSettings").textContent = `Vídeo ${s.videoAspectRatio || ""} · ${s.videoModel || ""}` +
      (/omni/i.test(s.videoModel || "") ? ` · ${s.videoResolution} · ${s.videoDuration}`
        : isLowPriorityModel(s.videoModel) ? ` · ${s.videoDuration}` : "") + " ⚙"; // 0.6.4: Lower Priority solo duración
  }

  // --- Eventos de la pantalla ---
  $("framesAdd").onclick = () => $("framesFile").click();
  $("framesFile").onchange = async (e) => { const files = [...e.target.files]; e.target.value = ""; await addFiles(files); };
  const drop = $("framesDrop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("dragover"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
  drop.addEventListener("drop", async (e) => { e.preventDefault(); drop.classList.remove("dragover"); await addFiles(e.dataTransfer.files); });

  $("framesList").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-up],[data-down],[data-del],[data-replace]");
    if (!t) return;
    if (t.dataset.up) await store.moveImage(t.dataset.up, -1);
    else if (t.dataset.down) await store.moveImage(t.dataset.down, 1);
    else if (t.dataset.del) { await store.removeImage(t.dataset.del); send({ type: MSG.CLEANUP_FRAMES }); }
    else if (t.dataset.replace) { replacingId = t.dataset.replace; $("framesReplaceFile").click(); return; }
    await refresh();
  });
  $("framesReplaceFile").onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f || !replacingId) return;
    const { ready, failed } = await prepareFiles([f]);
    if (failed.length) say(`No se pudo cargar: ${failed[0]}`);
    else { await store.replaceImage(replacingId, ready[0]); send({ type: MSG.CLEANUP_FRAMES }); say(""); }
    replacingId = null;
    await refresh();
  };
  $("framesPrompts").addEventListener("input", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => { await store.setPrompts($("framesPrompts").value); await refresh(); }, 250);
  });
  $("framesSettings").onclick = onOpenVideoSettings;
  $("framesClear").onclick = async () => { await store.clearDraft(); send({ type: MSG.CLEANUP_FRAMES }); say(""); await refresh(); };
  $("framesGenerate").onclick = async () => {
    clearTimeout(saveTimer);
    await store.setPrompts($("framesPrompts").value);
    if (!(await beforeGenerate())) return; // 0.6.2: aviso de actividad inusual
    $("framesGenerate").disabled = true;
    const r = await send({ type: MSG.ADD_FRAME_ITEMS }).catch(() => ({ ok: false, error: "No se pudo añadir a la cola." }));
    say(r?.ok === false ? r.error : "");
    await refresh();
  };

  // --- Diálogo «Editar» (ítem Foto→Vídeo con 3 rondas fallidas) ---
  let editing = null; // { item, frame? }
  let releaseEditor = null;

  function closeEditor({ cleanup = false } = {}) {
    if (cleanup && editing?.frame) send({ type: MSG.CLEANUP_FRAMES }); // imagen elegida y no usada
    editRoot.hidden = true;
    editing = null;
    releaseEditor?.();
    releaseEditor = null;
  }

  async function openEditor(item) {
    releaseEditor?.(); // por si quedó un diálogo abierto
    editing = { item, frame: null };
    $("frameEditThumb").src = (await thumbUrl(item.frame.imageKey)) || "";
    $("frameEditName").value = item.name || "";
    $("frameEditPrompt").value = item.prompt;
    $("frameEditMsg").textContent = "";
    editRoot.hidden = false;
    releaseEditor = trapDialog(editRoot, () => closeEditor({ cleanup: true }));
    editRoot.scrollIntoView({ block: "center" });
    $("frameEditPrompt").focus();
  }
  $("frameEditImage").onclick = () => $("frameEditFile").click();
  $("frameEditFile").onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f || !editing) return;
    const { ready, failed } = await prepareFiles([f]);
    if (failed.length) { $("frameEditMsg").textContent = `No se pudo cargar: ${failed[0]}`; return; }
    const img = await store.putImage(ready[0]);
    editing.frame = { imageKey: img.imageKey, hash: img.hash, name: frameAssetName(img.hash), fileName: img.fileName };
    $("frameEditThumb").src = (await thumbUrl(img.imageKey)) || "";
  };
  $("frameEditCancel").onclick = () => closeEditor({ cleanup: true });
  $("frameEditSave").onclick = async () => {
    if (!editing) return;
    const prompt = $("frameEditPrompt").value.replace(/\s+/g, " ").trim();
    if (!prompt) { $("frameEditMsg").textContent = "Escribe el prompt."; return; }
    if (!(await beforeGenerate())) return; // 0.6.2: «Guardar y reintentar» arranca el lote
    const r = await send({ type: MSG.EDIT_FRAME_ITEM, itemId: editing.item.id, prompt, name: $("frameEditName").value, frame: editing.frame })
      .catch(() => ({ ok: false, error: "No se pudo guardar. Vuelve a intentarlo." }));
    // Rechazada (p. ej. hay una historia en marcha): el diálogo sigue abierto con el motivo.
    if (r?.ok === false) { $("frameEditMsg").textContent = r.error || "No se pudo guardar."; return; }
    closeEditor(); // sin cleanup: la imagen elegida ya se usó
  };

  refresh();
  return { refresh, thumbUrl, openEditor };
}
