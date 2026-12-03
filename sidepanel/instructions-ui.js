// Tarjeta «Instrucciones del lote» (función 002): estilo + frase editable + indicaciones.
// Guarda en chrome.storage.local (clave faBatchInstructions); el background lee la copia al añadir.
import {
  STYLES, INSTRUCTIONS_KEY, sanitizeInstructions, styleTextFor, instructionTagStatus,
} from "../shared/instructions.js";

export function mountInstructions({ root, getLibrary }) {
  const $ = (id) => root.querySelector("#" + id);
  const sel = $("instrStyle"), styleBox = $("instrStyleBox"), styleTa = $("instrStyleText"), text = $("instrText");
  sel.replaceChildren(...STYLES.map((s) => new Option(s.label, s.id))); // new Option: sin HTML
  let st = sanitizeInstructions(null);

  const save = () => chrome.storage.local.set({ [INSTRUCTIONS_KEY]: st });
  let timer = null;
  const saveSoon = () => { clearTimeout(timer); timer = setTimeout(save, 300); };

  function paint() {
    sel.value = st.styleId;
    styleBox.hidden = st.styleId === "none";
    styleTa.value = styleTextFor(st);
    text.value = st.text;
    root.classList.toggle("collapsed", st.collapsed);
    $("instrToggle").setAttribute("aria-expanded", String(!st.collapsed));
  }

  async function refreshTags() {
    const lib = await Promise.resolve(getLibrary()).catch(() => null);
    const tags = instructionTagStatus(text.value, lib);
    $("instrTags").replaceChildren(...tags.map((t, i) => {
      const s = document.createElement("span");
      s.className = t.ok ? "instr-tag-ok" : "instr-tag-warn";
      s.textContent = (i ? " · " : "") + (t.ok ? `✓ @${t.tag}` : `⚠ @${t.tag} no está en la biblioteca`);
      return s;
    }));
  }

  sel.onchange = () => { st = { ...st, styleId: sel.value }; paint(); save(); };
  styleTa.oninput = () => { st = { ...st, styleTexts: { ...st.styleTexts, [st.styleId]: styleTa.value } }; saveSoon(); };
  $("instrStyleReset").onclick = () => {
    const { [st.styleId]: _drop, ...rest } = st.styleTexts;
    st = { ...st, styleTexts: rest };
    paint(); save();
  };
  text.oninput = () => { st = { ...st, text: text.value }; saveSoon(); refreshTags(); };
  $("instrToggle").onclick = () => { st = { ...st, collapsed: !st.collapsed }; paint(); save(); };

  chrome.storage.local.get(INSTRUCTIONS_KEY).then((o) => {
    st = sanitizeInstructions(o[INSTRUCTIONS_KEY]);
    paint();
    refreshTags();
  });
  return { refreshTags };
}
