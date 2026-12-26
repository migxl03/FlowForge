// Agent-mode fixture: agent panel (right_panel_close / close), chip or switch toggle,
// ambiguous/stuck recovery, agent-only and unknown composers, migrated settings with mode
// radios for the non-direct surface, plus a full generateOnce mock (paste + Generate click).
export const AGENT_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  button { min-width: 30px; min-height: 22px; display: inline-block; }
  mat-icon { display: inline-block; min-width: 12px; min-height: 12px; }
  [hidden] { display: none !important; }
  .ProseMirror { min-height: 24px; border: 1px solid #999; }
  .cdk-overlay-pane { position: relative; display: block; padding: 8px; }
</style></head><body>
<flow-agent-centric-nav-rail>
  <button class="action-button" onclick="window.__navRailClicked = true"><mat-icon>add</mat-icon></button>
</flow-agent-centric-nav-rail>

<flow-prompt-box id="prompt-box" class="prompt-box-container compact is-agent-centric">
  <flow-creative-agent-prompt-box>
    <div id="frame-chips"></div>
    <div id="composer" class="ProseMirror" contenteditable="true"></div>
    <div class="bottom-controls">
      <button id="prompt-add" type="button"><mat-icon>add</mat-icon></button>
      <div id="chip-slot"></div>
      <button id="settings-trigger" class="settings-trigger-button" type="button" onclick="openSettingsPane()" hidden>Nano Banana 2.1 · x1</button>
      <button class="agent-settings-button" type="button"><mat-icon>settings_2</mat-icon></button>
      <button id="tune-btn" type="button" style="display:none"><mat-icon>tune</mat-icon></button>
      <div id="agent-slot"></div>
    </div>
  </flow-creative-agent-prompt-box>
</flow-prompt-box>

<button id="generate-btn" class="generate-icon-button" type="button" disabled onclick="window.__state.generateClicks++">Generate</button>
<div id="panel-slot"></div>
<div id="overlay-root" class="cdk-overlay-container"></div>

<script>
window.__navRailClicked = false;
const IMAGE_ASPECTS = ["16:9", "4:3", "1:1", "3:4", "9:16"];
const IMAGE_LIG = { "16:9": "crop_16_9", "9:16": "crop_9_16", "1:1": "crop_square", "4:3": "crop_landscape", "3:4": "crop_portrait" };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

window.__state = {
  panelOpen: false, panelIcon: "right_panel_close", panelCloses: 1, panelStuck: false,
  chipPresent: true, chipKind: "chip", chipPressed: true, chipStuck: false,
  agentActionClicks: 0, decoyClicks: 0, closeClicks: 0, chipClicks: 0,
  mode: "image", imageModel: "Nano Banana 2.1", videoModel: "Omni 1.2 Flash",
  aspect: "16:9", count: "x1", lastModelChosen: null,
  modelOptions: ["Nano Banana 2 Lite", "Nano Banana 2.1", "Nano Banana Pro"],
  settingsOpened: 0, generateClicks: 0, promptText: "", pastes: 0,
  sabotageAfterClose: null, sabotageDone: false,
};

const overlayRoot = document.getElementById("overlay-root");
const composer = document.getElementById("composer");
const trigger = document.getElementById("settings-trigger");
const generateBtn = document.getElementById("generate-btn");
const agentSlot = document.getElementById("agent-slot");
const panelSlot = document.getElementById("panel-slot");

composer.addEventListener("paste", (ev) => {
  ev.preventDefault();
  const t = ev.clipboardData?.getData("text/plain") ?? "";
  composer.textContent = (composer.textContent || "") + t;
  window.__state.pastes++;
  window.__state.promptText = composer.textContent;
  generateBtn.disabled = false;
});

function clearOverlays() { overlayRoot.innerHTML = ""; }

function applySabotage() {
  const s = window.__state.sabotageAfterClose;
  if (!s || window.__state.sabotageDone) return;
  if (!overlayRoot.querySelector("flow-prompt-box-settings")) return;
  window.__state.sabotageDone = true;
  if (s === "label") trigger.textContent = "Video · 1080p · 8 s";
  else if (s === "hideTrigger") trigger.hidden = true;
  else if (s === "agentMode") {
    window.__state.chipPressed = true;
    render();
  }
}

document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  const menu = overlayRoot.querySelector(".menu-pane");
  if (menu) { menu.remove(); return; }
  applySabotage();
  clearOverlays();
});

function renderAgent() {
  const st = window.__state;
  if (st.panelOpen || !st.chipPresent) { agentSlot.innerHTML = ""; return; }
  if (st.chipKind === "switch") {
    agentSlot.innerHTML =
      '<button class="agent-action-button" type="button" onclick="agentActionClick()">Flow agent</button>' +
      '<flow-agent-mode-switch><button class="switch" type="button" aria-pressed="' + st.chipPressed + '" onclick="clickAgentChip()">' +
      '<mat-icon>smart_toy</mat-icon>Flow agent</button></flow-agent-mode-switch>';
  } else {
    agentSlot.innerHTML =
      '<button class="agent-mode-chip" type="button" aria-pressed="' + st.chipPressed + '" onclick="clickAgentChip()">Agente</button>';
  }
}

function renderPanel() {
  const st = window.__state;
  if (!st.panelOpen) { panelSlot.innerHTML = ""; return; }
  let closes = "";
  for (let i = 0; i < st.panelCloses; i++) {
    closes += '<button class="panel-close" type="button" onclick="clickPanelClose()"><mat-icon>' + st.panelIcon + '</mat-icon></button>';
  }
  panelSlot.innerHTML =
    '<flow-agent-panel>' +
      '<div class="agent-panel-header">' + closes + '</div>' +
      '<flow-creative-agent-prompt-box>' +
        '<button class="attachment-close" type="button" onclick="decoyClose()"><mat-icon>close</mat-icon></button>' +
        '<div class="ProseMirror" contenteditable="true"></div>' +
      '</flow-creative-agent-prompt-box>' +
    '</flow-agent-panel>';
}

function render() {
  const st = window.__state;
  document.getElementById("prompt-box").style.display = st.panelOpen ? "none" : "";
  const tuneBtn = document.getElementById("tune-btn");
  if (tuneBtn) tuneBtn.style.display = st.tuneAnchor ? "" : "none";
  const visible = !st.panelOpen && (st.chipPresent ? !st.chipPressed : st.triggerVisibleWhenNoChip === true);
  trigger.hidden = !visible;
  if (!st.sabotageDone) {
    trigger.textContent = st.mode === "image" ? st.imageModel + " · " + st.count : "Video · 1080p · 8 s";
  }
  renderAgent();
  renderPanel();
}
window.render = render;

window.clickPanelClose = () => {
  const st = window.__state;
  st.closeClicks++;
  if (st.panelStuck) return;
  st.panelOpen = false;
  st.chipPresent = true;
  st.chipPressed = true;
  render();
};
window.decoyClose = () => { window.__state.decoyClicks++; };
window.clickAgentChip = () => {
  const st = window.__state;
  st.chipClicks++;
  if (st.chipStuck) return;
  st.chipPressed = false;
  render();
};
window.agentActionClick = () => { window.__state.agentActionClicks++; };

window.setup = (variant) => {
  const st = window.__state;
  st.panelOpen = false; st.panelIcon = "right_panel_close"; st.panelCloses = 1; st.panelStuck = false;
  st.chipPresent = true; st.chipKind = "chip"; st.chipPressed = true; st.chipStuck = false;
  st.tuneAnchor = false; st.triggerVisibleWhenNoChip = false;
  if (variant === "panel_chip") {
    st.panelOpen = true; st.panelIcon = "right_panel_close"; st.chipPresent = false;
  } else if (variant === "panel_switch") {
    st.panelOpen = true; st.panelIcon = "close"; st.chipKind = "switch"; st.chipPresent = false;
  } else if (variant === "panel_two_closes") {
    st.panelOpen = true; st.panelIcon = "close"; st.panelCloses = 2; st.chipPresent = false;
  } else if (variant === "panel_stuck") {
    st.panelOpen = true; st.panelStuck = true; st.chipPresent = false;
  } else if (variant === "switch_stuck") {
    st.chipKind = "switch"; st.chipStuck = true;
  } else if (variant === "agent_only") {
    st.chipPresent = false; st.tuneAnchor = true;
    document.getElementById("prompt-box").classList.remove("is-agent-centric");
  } else if (variant === "unknown") {
    st.chipPresent = false;
    document.getElementById("prompt-box").classList.remove("is-agent-centric");
    document.getElementById("tune-btn")?.remove();
  }
  render();
};

// ---- Migrated settings pane (con radios de modo porque el switch de agente sigue presente) ----
function renderSettings() {
  const st = window.__state;
  const isVideo = st.mode === "video";
  const model = isVideo ? st.videoModel : st.imageModel;
  const lig = IMAGE_LIG[st.aspect] || "crop_16_9";
  overlayRoot.innerHTML =
    '<div class="cdk-overlay-pane settings-pane"><flow-prompt-box-settings>' +
      '<div class="mode-group" role="radiogroup">' +
        '<button type="button" role="radio" aria-checked="' + (!isVideo) + '" onclick="chooseMode(\\'image\\')"><mat-icon>image</mat-icon>Imagen</button>' +
        '<button type="button" role="radio" aria-checked="' + isVideo + '" onclick="chooseMode(\\'video\\')"><mat-icon>videocam</mat-icon>Vídeo</button>' +
      '</div>' +
      '<button type="button" class="model-picker" onclick="openModelMenu()">' + esc(model) + '<mat-icon>arrow_drop_down</mat-icon></button>' +
      '<button type="button" class="aspect-ratio-menu-trigger" onclick="openAspectMenu()"><mat-icon>' + lig + '</mat-icon>' + esc(st.aspect) + '</button>' +
      '<div class="count-group" role="radiogroup">' +
        '<button type="button" role="radio" aria-checked="' + (st.count === "x1") + '" onclick="chooseCount(\\'x1\\', this)">x1</button>' +
        '<button type="button" role="radio" aria-checked="' + (st.count === "x2") + '" onclick="chooseCount(\\'x2\\', this)">x2</button>' +
      '</div>' +
    '</flow-prompt-box-settings></div>';
}
window.openSettingsPane = () => { clearOverlays(); window.__state.settingsOpened++; renderSettings(); };
window.chooseMode = (mode) => { window.__state.mode = mode; renderSettings(); };
window.chooseCount = (value, btn) => {
  window.__state.count = value;
  const group = btn.closest("[role=radiogroup]");
  group.querySelectorAll("[role=radio]").forEach((r) => r.setAttribute("aria-checked", "false"));
  btn.setAttribute("aria-checked", "true");
};

function appendMenuPane(inner) {
  overlayRoot.querySelector(".menu-pane")?.remove();
  const pane = document.createElement("div");
  pane.className = "cdk-overlay-pane menu-pane";
  pane.innerHTML = inner;
  overlayRoot.appendChild(pane);
}

window.openModelMenu = () => {
  const opts = window.__state.modelOptions;
  appendMenuPane('<div role="menu">' + opts.map((o, i) =>
    '<button type="button" role="menuitem" class="mat-mdc-menu-item" onclick="chooseModel(' + i + ')">' + esc(o) + '</button>').join("") + '</div>');
};
window.chooseModel = (i) => {
  const st = window.__state;
  const chosen = st.modelOptions[i];
  st.lastModelChosen = chosen;
  if (st.mode === "image") st.imageModel = chosen; else st.videoModel = chosen;
  if (!st.sabotageDone) trigger.textContent = st.mode === "image" ? st.imageModel + " · " + st.count : "Video · 1080p · 8 s";
  clearOverlays();
  renderSettings();
};
window.openAspectMenu = () => {
  appendMenuPane('<div role="menu">' + IMAGE_ASPECTS.map((a) =>
    '<button type="button" role="menuitemradio" class="aspect-option" onclick="chooseAspect(\\'' + a + '\\')"><mat-icon>' + IMAGE_LIG[a] + '</mat-icon>' + a + '</button>').join("") + '</div>');
};
window.chooseAspect = (a) => { window.__state.aspect = a; clearOverlays(); renderSettings(); };
render();
</script>
</body></html>`;
