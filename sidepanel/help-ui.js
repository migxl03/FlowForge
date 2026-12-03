// Centro de ayuda: ventana a pantalla completa con temas desplegables y buscador.
// Se monta siempre, al abrir el panel. Todo el texto se inserta con textContent.
import { HELP_SECTIONS, searchHelp } from "../shared/help-content.js";

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function renderItem(item, open) {
  const d = el("details", null, "help-item");
  d.open = open;
  d.append(el("summary", item.q));
  const body = el("div", null, "help-answer");
  if (item.steps?.length) {
    const ol = el("ol");
    for (const step of item.steps) ol.append(el("li", step));
    body.append(ol);
  }
  for (const p of item.a || []) body.append(el("p", p));
  d.append(body);
  return d;
}

export function mountHelp({ root, openButton, closeButton, search, body, empty }) {
  let lastFocus = null;
  const render = () => {
    const query = search.value.trim();
    const sections = query ? searchHelp(query) : HELP_SECTIONS;
    body.replaceChildren();
    for (const section of sections) {
      const block = el("section", null, "help-section");
      block.append(el("h3", section.title));
      for (const item of section.items) block.append(renderItem(item, Boolean(query)));
      body.append(block);
    }
    empty.hidden = sections.length > 0;
  };
  const open = () => {
    lastFocus = document.activeElement;
    search.value = "";
    render();
    root.hidden = false;
    body.scrollTop = 0;
    search.focus();
  };
  const close = () => {
    root.hidden = true;
    lastFocus?.focus?.();
  };
  openButton.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  search.addEventListener("input", render);
  root.addEventListener("click", (e) => { if (e.target === root) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !root.hidden) close(); });
  return { open, close };
}
