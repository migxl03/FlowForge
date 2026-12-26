// Selectores del DOM de Google Flow — PUNTO ÚNICO DE ARREGLO.
// Capturados en vivo el 2026-09-19 sobre https://flow.google.com (app Angular Material).
// 0.8.26: añadido el compositor agent-centric (2026-12-15): comandos directos /image,
// /video y /animate, panel/switch de agente, panel de ajustes migrado y popover de subida.
// Cuando Google cambie su HTML, ajustar SOLO este archivo.

export const FLOW_URL_PATTERN = "https://flow.google.com/*";

export const SELECTORS = {
  // Campo de prompt: editor ProseMirror (contenteditable). NO es un <textarea>:
  // el texto debe inyectarse simulando escritura real / evento paste (ver flow-agent).
  promptInput: ".ProseMirror",

  // Botón de generar (flecha). Queda disabled=true mientras el prompt está vacío.
  generateButton: "button.generate-icon-button",

  // Botón que abre el popup de configuración (modo/relación/modelo/cantidad).
  // Su texto refleja el modo actual, p. ej. "Video · 720p · 8 s" o "Nano Banana 2 · x1".
  settingsButton: "button.settings-trigger-button",

  // Botón "Agente" junto al prompt (nuevo en Flow, visto 2026-10-03). Encendido lleva
  // aria-pressed="true" y la clase agent-mode-chip-checked; con él, el botón de ajustes deja
  // de mostrar modelo/formato y la extensión no puede fijar el modo imagen/vídeo.
  agentModeChip: "button.agent-mode-chip",
  // 0.8.26: build 2026-11-20 del switch «Flow agent» (misma semántica aria-pressed). El estado
  // pulsado se comprueba en JS con findAgentChip/isAgentChipOn; aquí van todos los candidatos.
  agentModeSwitch: "flow-agent-mode-switch button.switch",
  // Agente ampliado como panel lateral (visto 2026-11-02): su cabecera trae «Iniciar otra sesión» y «Cerrar».
  agentPanel: "flow-agent-panel",
  agentPanelHeaderButtons: "flow-agent-panel .agent-panel-header button",
  // 0.8.26: botones del panel; el cierre se filtra en JS (fuera de flow-creative-agent-prompt-box
  // y con mat-icon right_panel_close/close o aria-label exacto; ver pickAgentPanelClose).
  agentPanelButtons: "flow-agent-panel button",
  agentPanelPromptBox: "flow-creative-agent-prompt-box",
  // Ancla del compositor solo-agente (build 2026-09-15): botón tune dentro del prompt box.
  agentOnlyAnchorButton: "flow-creative-agent-prompt-box button",

  // 0.8.26: compositor agent-centric (Flow 2026-12-15). El botón de ajustes nace hidden y se
  // desbloquea al montar un chip de comando directo escribiendo «/» en el editor.
  agentCentricBox: "flow-prompt-box.is-agent-centric",
  agentCentricGearButton: "flow-prompt-box.is-agent-centric flow-creative-agent-prompt-box button.agent-settings-button",
  directCommandChip: "flow-direct-command-chip",
  directCommandChipRemove: "flow-direct-command-chip button.direct-command-chip-remove",
  directCommandChipButtons: "flow-direct-command-chip button",
  directCommandMenu: ".cdk-overlay-pane flow-direct-command-menu",
  directCommandOption: "button.direct-command-option[role='option']",

  // Botón "Agregar ingredientes" (imágenes de referencia): abre la lista de activos del proyecto.
  addIngredientsButton: "button.add-menu-trigger",

  // Referencias (función 001, visto 2026-10-05): lista de activos del proyecto (menú «+» y
  // selector @), buscador del menú, mención insertada en el texto y botón que limpia la barra.
  assetItem: ".cdk-overlay-container button.asset-item[role='option'], .cdk-overlay-container .asset-item[role='option'], .cdk-overlay-container .asset-item",
  // 0.8.26: solo campos de texto (el input de archivo del popover es type=file y va oculto).
  assetSearchInput: ".cdk-overlay-container input[type='text'], .cdk-overlay-container input[type='search'], .cdk-overlay-container input:not([type])",
  mentionChip: ".ProseMirror .mention-chip",
  clearPromptButton: "button[aria-label='Borrar instrucción']",
  // Miniaturas de las referencias dentro de una tarjeta del grid (NO son el resultado).
  ingredientChip: "flow-ingredient-chip",
  // Foto→Vídeo (004, visto 2026-10-07): en Vídeo → Fotogramas la barra del prompt tiene dos ranuras
  // (.frame-trigger: «Iniciar» y «Finalizar»). Vacía = button.empty-chip; con imagen = chip con <img>.
  frameSlot: "flow-ingredient-bar .frame-trigger",
  // 0.8.26: compositor agent-centric /animate (2026-12-15): sin .frame-trigger, las ranuras
  // Iniciar/Finar son button.empty-chip (vacías) o button.chip-container (enlazadas) en orden DOM.
  frameSlotFallback: "flow-prompt-box button.empty-chip, flow-prompt-box button.chip-container",
  frameEmptyChip: "button.empty-chip",
  frameBoundChip: "flow-prompt-box button.chip-container",
  frameChipImage: "flow-image-ingredient-chip img, button.chip-container img",
  // 0.8.26: popover «+» del prompt box agent-centric: abre la lista de activos y el botón de
  // subida (sidebar-upload-btn) que dispara el input[type=file] oculto.
  addMenuPopover: "flow-add-menu-popover-content",
  overlayPane: ".cdk-overlay-pane",
  popoverUploadButton: "flow-add-menu-popover-content button.sidebar-upload-btn",
  popoverFileInput: "flow-add-menu-popover-content input[type='file']",
  promptBoxAddButton: "flow-prompt-box button.add-menu-trigger, flow-prompt-box button",
  assetTitle: ".asset-title",
  // Selector de fotograma con vista previa (visto 2026-10-19): pulsar un activo que no estaba marcado solo lo
  // marca; hace falta este botón «Agregar a la instrucción» (o pulsarlo otra vez) para ponerlo en la ranura.
  assetAddToPrompt: ".cdk-overlay-container button.detail-add-to-prompt-btn",
  // Imagen de cada tarjeta del grid, en lista y en cuadrícula (visto 2026-10-05), en orden: lo nuevo arriba.
  resultTileImage: "flow-image-tile img",

  // Toggles de modo/opciones dentro del overlay de configuración.
  // Se distinguen por el texto del mat-icon interno (independiente del idioma),
  // ver MODE_ICONS. El backdrop cierra el overlay.
  overlayToggleButtons: ".cdk-overlay-container button.mat-button-toggle-button",
  overlayBackdrop: ".cdk-overlay-backdrop",
  // 0.8.26: panel de ajustes migrado (Angular): radios [role=radio] dentro de radiogroups,
  // selector de modelo con arrow_drop_down y dropdown de aspecto con menuitemradio.
  settingsPane: ".cdk-overlay-pane flow-prompt-box-settings",
  settingsPaneElement: "flow-prompt-box-settings",
  settingsRadio: "[role='radio']",
  settingsRadioGroup: "[role='radiogroup']",
  aspectMenuTrigger: ".aspect-ratio-menu-trigger",
  aspectMenuItemRadio: "[role='menuitemradio']",
  // 0.6.5 + 0.8.26: barra de duración de Omni 1.2 (valor 0–12 = 3–15 s): componente nuevo
  // (flow-duration-slider input[type=range]) o mat-slider clásico (input.mdc-slider__input).
  durationSlider: "flow-duration-slider input[type='range'], .cdk-overlay-container input.mdc-slider__input",
  durationSliderComponent: "flow-duration-slider",
  durationSliderValue: ".duration-slider-value",

  // Selector de modelo dentro del overlay: un botón que abre un menú (mat-menu).
  // Se distingue por su texto ("Nano Banana …"). Las opciones aparecen como
  // items de menú en el mismo overlay-container.
  overlayMenuTriggers: ".cdk-overlay-container button.mat-mdc-menu-trigger",
  overlayMenuItems:
    ".cdk-overlay-container button.mat-mdc-menu-item, .cdk-overlay-container [role='menuitem']",

  // Grid: cada generación es un .batch-container (el más nuevo arriba) con el
  // prompt en .text-part. Pendiente: .loading-percentage (imagen) o
  // flow-pending-tile (vídeo, sin porcentaje). Vídeo terminado: flow-video-tile
  // con <img> miniatura; el <video> firmado aparece al hacer hover real.
  batchContainer: ".batch-container",
  tilePromptText: ".text-part",
  tilePending: ".loading-percentage, flow-pending-tile",
  // Tarjeta rechazada/fallida (⚠ «No se pudo completar la acción…»), en Lote y en Cuadrícula.
  errorTile: "flow-error-tile",
  videoTile: "flow-video-tile",
  // 0.6.4: la cuadrícula es una lista virtual (solo pinta lo que cabe en pantalla); su contenedor con scroll y la
  // tarjeta de cada medio (aria-label = título que pone Flow, no cambia al repintarse).
  gridScroller: ".cdk-virtual-scrollable",
  gridTile: "flow-grid-tile-container",

  // Imágenes de contenido generado. La MÁS RECIENTE es la primera en orden de DOM.
  // Se sirven en formato WebP desde flow.google.com/asb/...
  resultImage: 'img[src*="/asb/"]',

  // Mensaje de límite/cuota alcanzada. No reproducible con cuenta PRO durante el mapeo;
  // detección best-effort por texto en flow-agent. Ajustar cuando se pueda observar.
  quotaError: null,
};

// Texto del <mat-icon> dentro de cada toggle de modo (estable entre idiomas).
export const MODE_ICONS = {
  image: "image",
  video: "videocam",
  frames: "crop_free",
  ingredients: "chrome_extension",
};
