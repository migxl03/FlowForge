// Tarjeta «Referencias» del panel (función 001): bibliotecas, imágenes y etiquetas.
// Escribe directamente en library-store (mismo origen que el background, que solo lee).
import { makeLibraryStore, makeIdbImageStore } from "../shared/library-store.js";
import { prepareImage, checkInputFile } from "../shared/image-prep.js";
import { validateTag, MAX_REFS_PER_LIBRARY, MAX_LIBRARIES } from "../shared/references.js";
import { trapDialog } from "./modal.js";

const COLLAPSED_KEY = "faRefsCollapsed";

export function mountReferences({ root, onLibraryChange }) {
  const $ = (id) => root.querySelector("#" + id);
  const lib = makeLibraryStore(chrome.storage.local, makeIdbImageStore());
  const urls = new Map(); // imageKey -> objectURL de la miniatura
  let editing = null; // { mode: "add"|"edit"|"replace", refId?, prepared?, fileName? }

  const loading = new Map(); // lecturas en curso: dos peticiones a la vez de la misma clave comparten una
  const thumbUrl = (key) => {
    if (urls.has(key)) return Promise.resolve(urls.get(key));
    if (!loading.has(key)) {
      loading.set(key, (async () => {
        try {
          const rec = await lib.getImage(key);
          if (!rec?.thumb) return null;
          const u = URL.createObjectURL(rec.thumb);
          urls.set(key, u);
          return u;
        } finally { loading.delete(key); }
      })());
    }
    return loading.get(key);
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function ask(text, { input = null } = {}) {
    return new Promise((resolve) => {
      const dialog = $("refsDialog");
      const inputEl = $("refsDialogInput");
      const okBtn = $("refsDialogOk");
      const cancelBtn = $("refsDialogCancel");
      // El diálogo sustituye temporalmente al resto del panel: foco atrapado, Escape cancela.
      dialog.hidden = false;
      $("refsDialogText").textContent = text;
      inputEl.hidden = input === null;
      inputEl.value = input ?? "";
      let settled = false;
      let release = null;
      const done = (val) => {
        if (settled) return;
        settled = true;
        dialog.hidden = true;
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        inputEl.onkeydown = null;
        release?.();
        resolve(val);
      };
      const accept = () => done(input === null ? true : inputEl.value);
      okBtn.onclick = accept;
      cancelBtn.onclick = () => done(null);
      // Enter en el campo confirma (como el Aceptar del teclado).
      inputEl.onkeydown = (e) => {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); accept(); }
      };
      release = trapDialog(dialog, () => done(null));
      (input !== null ? inputEl : okBtn).focus();
    });
  }

  async function refresh() {
    let data;
    try { data = await lib.getData(); }
    catch { $("refsState").textContent = "No se pudieron leer las bibliotecas."; return; }
    const active = data.libraries.find((l) => l.id === data.activeLibraryId) || null;
    const max = MAX_LIBRARIES;
    const sel = $("refsLibSelect");
    sel.innerHTML =
      data.libraries.map((l) => `<option value="${esc(l.id)}"${l.id === data.activeLibraryId ? " selected" : ""}>${esc(l.name)}</option>`).join("") +
      `<option value="__new">＋ Nueva biblioteca${data.libraries.length >= max ? " (máx. 999)" : ""}</option>`;
    if (!active) sel.value = "";
    $("refsRename").disabled = $("refsDeleteLib").disabled = !active;
    const n = active ? active.refs.length : 0;
    $("refsCount").textContent = active ? `${n} / ${MAX_REFS_PER_LIBRARY}` : "";
    $("refsState").textContent = !active
      ? "Sin biblioteca: crea una para usar referencias."
      : n === 0 ? "Biblioteca vacía: añade tu primera imagen." : n >= MAX_REFS_PER_LIBRARY ? "Biblioteca llena." : "";
    const tiles = [];
    for (const r of active ? active.refs : []) {
      const u = await thumbUrl(r.imageKey);
      tiles.push(`<button class="refs-tile" data-ref="${esc(r.id)}" title="${esc(r.fileName)}">` +
        (u ? `<img src="${u}" alt="">` : `<span>⚠</span>`) + `<span class="refs-tag">@${esc(r.tag)}</span></button>`);
    }
    if (active) tiles.push(`<button class="refs-tile refs-add" id="refsAdd"${n >= MAX_REFS_PER_LIBRARY ? " disabled" : ""}>＋ Añadir</button>`);
    $("refsGrid").innerHTML = tiles.join("");
    root.querySelectorAll("[data-ref]").forEach((b) => (b.onclick = () => openEdit(active, b.dataset.ref)));
    const add = $("refsAdd");
    if (add) add.onclick = () => { editing = { mode: "add" }; $("refsFile").click(); };
  }

  function showForm({ previewUrl, tag, mode }) {
    $("refsForm").hidden = false;
    $("refsFormPreview").src = previewUrl || "";
    $("refsTag").value = tag ? "@" + tag : "";
    $("refsReplace").hidden = $("refsDelete").hidden = mode !== "edit";
    validateForm();
  }
  function hideForm() { $("refsForm").hidden = true; editing = null; $("refsFormMsg").textContent = ""; }

  async function validateForm() {
    const active = await lib.getActive();
    if (!active || !editing) return;
    const others = active.refs.filter((r) => r.id !== editing.refId).map((r) => r.tag);
    const v = validateTag($("refsTag").value, others);
    $("refsFormMsg").textContent = $("refsTag").value.trim() ? v.error || "" : "";
    $("refsSave").disabled = !v.ok || (editing.mode === "add" && !editing.prepared);
  }

  async function openEdit(active, refId) {
    const r = active.refs.find((x) => x.id === refId);
    if (!r) return;
    editing = { mode: "edit", refId };
    const rec = await lib.getImage(r.imageKey);
    showForm({ previewUrl: rec?.blob ? URL.createObjectURL(rec.blob) : "", tag: r.tag, mode: "edit" });
  }

  $("refsFile").onchange = async () => {
    const file = $("refsFile").files[0];
    $("refsFile").value = "";
    if (!file || !editing) return;
    const err = checkInputFile(file);
    if (err) { $("refsState").textContent = err; return; }
    try {
      editing.prepared = await prepareImage(file);
      editing.fileName = file.name;
    } catch (e) { $("refsState").textContent = e.message; return; }
    if (editing.mode === "replace") {
      const active = await lib.getActive();
      try { await lib.replaceImage(active.id, editing.refId, { fileName: file.name, ...editing.prepared }); }
      catch (e) { $("refsState").textContent = e.message; }
      hideForm(); await refresh(); onLibraryChange(); return;
    }
    showForm({ previewUrl: URL.createObjectURL(editing.prepared.blob), tag: "", mode: "add" });
  };
  $("refsTag").oninput = validateForm;
  $("refsCancel").onclick = hideForm;
  $("refsSave").onclick = async () => {
    const active = await lib.getActive();
    try {
      if (editing.mode === "add") await lib.addRef(active.id, { tag: $("refsTag").value, fileName: editing.fileName, ...editing.prepared });
      else await lib.updateTag(active.id, editing.refId, $("refsTag").value);
      hideForm();
    } catch (e) { $("refsFormMsg").textContent = e.message; return; }
    await refresh(); onLibraryChange();
  };
  $("refsReplace").onclick = () => { editing = { ...editing, mode: "replace" }; $("refsFile").click(); };
  $("refsDelete").onclick = async () => {
    const active = await lib.getActive();
    const refId = editing?.refId;
    if (!(await ask("¿Eliminar esta referencia? Su etiqueta dejará de funcionar."))) return;
    await lib.deleteRef(active.id, refId).catch((e) => ($("refsState").textContent = e.message));
    hideForm(); await refresh(); onLibraryChange();
  };

  $("refsLibSelect").onchange = async () => {
    const v = $("refsLibSelect").value;
    if (v === "__new") {
      const name = await ask("Nombre de la nueva biblioteca", { input: "" });
      if (name !== null) {
        try { await lib.createLibrary(name); }
        catch (e) { $("refsState").textContent = e.message; await refreshKeepMsg(); return; }
      }
    } else if (v) {
      await lib.setActive(v).catch((e) => ($("refsState").textContent = e.message));
    }
    hideForm(); await refresh(); onLibraryChange();
  };
  // Tras un error al crear, se repinta el desplegable sin borrar el mensaje del motivo.
  async function refreshKeepMsg() {
    const msg = $("refsState").textContent;
    await refresh();
    $("refsState").textContent = msg;
  }
  $("refsRename").onclick = async () => {
    const active = await lib.getActive();
    const name = await ask("Nuevo nombre", { input: active.name });
    if (name === null) return;
    await lib.renameLibrary(active.id, name).catch((e) => ($("refsState").textContent = e.message));
    await refreshKeepMsg(); onLibraryChange();
  };
  $("refsDeleteLib").onclick = async () => {
    const active = await lib.getActive();
    if (!(await ask(`¿Eliminar «${active.name}»? Se borrarán sus ${active.refs.length} imágenes.`))) return;
    await lib.deleteLibrary(active.id).catch((e) => ($("refsState").textContent = e.message));
    hideForm(); await refresh(); onLibraryChange();
  };

  // Arrastrar una imagen a la tarjeta = añadir.
  root.addEventListener("dragover", (e) => e.preventDefault());
  root.addEventListener("drop", async (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    const active = await lib.getActive();
    if (!file || !active || active.refs.length >= MAX_REFS_PER_LIBRARY) return;
    editing = { mode: "add" };
    const dt = new DataTransfer();
    dt.items.add(file);
    $("refsFile").files = dt.files;
    $("refsFile").onchange();
  });

  // Plegado recordado.
  chrome.storage.local.get(COLLAPSED_KEY).then((r) => {
    root.classList.toggle("collapsed", !!r[COLLAPSED_KEY]);
    $("refsToggle").setAttribute("aria-expanded", String(!r[COLLAPSED_KEY]));
  });
  $("refsToggle").onclick = () => {
    const c = !root.classList.contains("collapsed");
    root.classList.toggle("collapsed", c);
    $("refsToggle").setAttribute("aria-expanded", String(!c));
    chrome.storage.local.set({ [COLLAPSED_KEY]: c });
  };

  lib.cleanupOrphans().catch(() => {});
  refresh();
  return { refresh, getThumbUrl: thumbUrl, getActive: () => lib.getActive(), getData: () => lib.getData() };
}
