// Ayudas de accesibilidad para los diálogos inline del panel.
// - Atrapa Tab/Shift+Tab dentro del diálogo mientras está abierto.
// - Escape cierra (el llamador decide qué significa cerrar).
// - Al cerrar, devuelve el foco al elemento que lo tenía antes.

const FOCUSABLE = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled]):not([hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function trapDialog(root, onEscape) {
  const previous = document.activeElement;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");

  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
      return;
    }
    if (e.key !== "Tab") return;
    const nodes = [...root.querySelectorAll(FOCUSABLE)].filter((el) => {
      // offsetParent es null para elementos ocultos (hidden, display:none…).
      return el === document.activeElement || el.offsetParent !== null;
    });
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  root.addEventListener("keydown", onKey);
  return () => {
    root.removeEventListener("keydown", onKey);
    if (previous && previous.isConnected && typeof previous.focus === "function") {
      previous.focus();
    }
  };
}
