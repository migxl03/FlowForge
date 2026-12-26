// Extended agent-centric fixture: migrated settings pane with model menu, aspect dropdown,
// duration slider, resolution + count radios, plus + popover with upload input and search.
export const EXTENDED_AGENT_CENTRIC_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  button { min-width: 30px; min-height: 22px; display: inline-block; }
  mat-icon { display: inline-block; min-width: 12px; min-height: 12px; }
  [hidden] { display: none !important; }
  .ProseMirror { min-height: 24px; border: 1px solid #999; }
  .cdk-overlay-pane { position: relative; display: block; padding: 8px; }
  flow-duration-slider input { width: 160px; display: block; }
  .asset-item { display: block; }
</style></head><body>
<flow-agent-centric-nav-rail>
  <button class="action-button" onclick="window.__navRailClicked = true"><mat-icon>add</mat-icon></button>
</flow-agent-centric-nav-rail>

<flow-prompt-box class="prompt-box-container compact is-agent-centric">
  <flow-creative-agent-prompt-box>
    <div id="frame-chips"></div>
    <div id="composer" class="ProseMirror" contenteditable="true" style="min-height:24px;border:1px solid #999"></div>
    <div class="bottom-controls">
      <button id="prompt-add" type="button" onclick="openAddPopover()"><mat-icon>add</mat-icon></button>
      <div id="chip-slot"></div>
      <button id="settings-trigger" class="settings-trigger-button" hidden="" type="button" onclick="openSettingsPane()">Settings</button>
      <button class="agent-settings-button" type="button"><mat-icon>settings_2</mat-icon></button>
    </div>
  </flow-creative-agent-prompt-box>
</flow-prompt-box>
<button class="generate-icon-button" type="button" onclick="window.__generateClicks++">Generate</button>
<div id="overlay-root" class="cdk-overlay-container"></div>

<script>
const IMAGE_ASPECTS = ["16:9", "4:3", "1:1", "3:4", "9:16"];
const VIDEO_ASPECTS = ["16:9", "9:16"];
const IMAGE_LIG = { "16:9": "crop_16_9", "9:16": "crop_9_16", "1:1": "crop_square", "4:3": "crop_landscape", "3:4": "crop_portrait" };

window.__navRailClicked = false;
window.__activeCommand = null;
window.__generateClicks = 0;
window.__state = {
  settings: {
    image: { model: "Nano Banana 2.1", aspect: "16:9", count: "x1", resolution: "1080p", durationSec: 8, maxSec: 12 },
    video: { model: "Omni 1.1 Flash", aspect: "16:9", count: "x1", resolution: "1080p", durationSec: 8, maxSec: 12 },
  },
  modelOptions: {
    image: ["Nano Banana 2 Lite", "Nano Banana 2.1", "Nano Banana Pro"],
    video: ["Omni 1.1 Flash", "Omni 1.2 Flash", "Veo 3.1 - Lite [Lower Priority]"],
  },
  countOptions: ["x1", "x2"],
  hideModelPicker: false,
  failModelApply: false,
  failAspectApply: false,
  failClose: false,
  assets: [],
  lastAssetFilter: "",
  uploadedFiles: [],
  framePicks: [],
  slots: [],
};

const overlayRoot = document.getElementById("overlay-root");
const composer = document.getElementById("composer");
const chipSlot = document.getElementById("chip-slot");
const frameChips = document.getElementById("frame-chips");
const trigger = document.getElementById("settings-trigger");
const promptAdd = document.getElementById("prompt-add");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const modeKey = () => (window.__activeCommand === "image" ? "image" : "video");

function clearOverlays() { overlayRoot.innerHTML = ""; }
function modeOverlayMenu() { return overlayRoot.querySelector(".menu-pane"); }

document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  if (window.__state.failClose) return;
  const menu = modeOverlayMenu();
  if (menu) { menu.remove(); return; }
  clearOverlays();
});

composer.addEventListener("input", () => {
  if (composer.textContent.includes("/")) {
    clearOverlays();
    overlayRoot.innerHTML = \`
      <div class="cdk-overlay-pane">
        <flow-direct-command-menu>
          <div class="direct-command-options" role="listbox">
            <button class="direct-command-option" role="option" onclick="selectCmd('image')"><mat-icon>image</mat-icon></button>
            <button class="direct-command-option" role="option" onclick="selectCmd('videocam')"><mat-icon>videocam</mat-icon></button>
            <button class="direct-command-option" role="option" onclick="selectCmd('motion_blur')"><mat-icon>motion_blur</mat-icon></button>
          </div>
        </flow-direct-command-menu>
      </div>\`;
  }
});

window.selectCmd = (cmd) => {
  window.__activeCommand = cmd;
  composer.textContent = "";
  clearOverlays();
  chipSlot.innerHTML = \`
    <flow-direct-command-chip>
      <mat-icon>\${cmd}</mat-icon>
      <button class="direct-command-chip-remove" type="button" onclick="removeCmd()"><mat-icon>close</mat-icon></button>
    </flow-direct-command-chip>\`;
  trigger.removeAttribute("hidden");
  if (cmd === "motion_blur") {
    promptAdd.style.display = "none";
    frameChips.innerHTML =
      '<button class="empty-chip" type="button" data-slot="0" onclick="openSlotPicker(0)">Start</button>' +
      '<button class="empty-chip" type="button" data-slot="1" onclick="openSlotPicker(1)">End</button>';
  } else {
    promptAdd.style.display = "";
    frameChips.innerHTML = "";
  }
};

window.removeCmd = () => {
  window.__activeCommand = null;
  chipSlot.innerHTML = "";
  frameChips.innerHTML = "";
  promptAdd.style.display = "";
  trigger.setAttribute("hidden", "");
};

function chooseRadio(groupName, value, btn) {
  const st = window.__state.settings[modeKey()];
  st[groupName] = value;
  const group = btn.closest("[role=radiogroup]");
  group.querySelectorAll("[role=radio]").forEach((r) => r.setAttribute("aria-checked", "false"));
  btn.setAttribute("aria-checked", "true");
}
window.chooseRadio = chooseRadio;

function sliderInput(input) {
  const st = window.__state.settings[modeKey()];
  const sec = Number(input.value) + 3;
  st.durationSec = sec;
  const comp = input.closest("flow-duration-slider");
  const lab = comp?.querySelector(".duration-slider-value");
  if (lab) lab.textContent = sec + " s";
}
window.sliderInput = sliderInput;

function renderAspectIcon(aspect) {
  return IMAGE_LIG[aspect] || "crop_16_9";
}

function renderSettings() {
  const mk = modeKey();
  const st = window.__state.settings[mk];
  const isVideo = mk === "video";
  const aspects = isVideo ? VIDEO_ASPECTS : IMAGE_ASPECTS;
  const countRadios = window.__state.countOptions.map((c) =>
    \`<button type="button" role="radio" aria-checked="\${st.count === c}" onclick="chooseRadio('count', '\${esc(c)}', this)">\${esc(c)}</button>\`).join("");
  const modelStyle = window.__state.hideModelPicker ? ' style="display:none"' : "";
  const videoRows = isVideo ? \`
    <flow-duration-slider>
      <input type="range" min="0" max="\${st.maxSec}" step="1" value="\${st.durationSec - 3}"
             aria-disabled="false" oninput="sliderInput(this)" onchange="sliderInput(this)">
      <span class="duration-slider-value">\${st.durationSec} s</span>
    </flow-duration-slider>
    <div class="resolution-group" role="radiogroup">
      <button type="button" role="radio" aria-checked="\${st.resolution === "1080p"}" onclick="chooseRadio('resolution', '1080p', this)">1080p</button>
      <button type="button" role="radio" aria-checked="\${st.resolution === "720p"}" onclick="chooseRadio('resolution', '720p', this)">720p</button>
    </div>\` : "";
  overlayRoot.innerHTML = \`
    <div class="cdk-overlay-pane settings-pane">
      <flow-prompt-box-settings>
        <button type="button" class="model-picker" onclick="openModelMenu()"\${modelStyle}>\${esc(st.model)}<mat-icon>arrow_drop_down</mat-icon></button>
        <button type="button" class="aspect-ratio-menu-trigger" onclick="openAspectMenu()"><mat-icon>\${renderAspectIcon(st.aspect)}</mat-icon>\${esc(st.aspect)}</button>
        \${videoRows}
        <div class="count-group" role="radiogroup">\${countRadios}</div>
      </flow-prompt-box-settings>
    </div>\`;
}

function appendMenuPane(inner) {
  modeOverlayMenu()?.remove();
  const pane = document.createElement("div");
  pane.className = "cdk-overlay-pane menu-pane";
  pane.innerHTML = inner;
  overlayRoot.appendChild(pane);
}

window.openSettingsPane = () => { clearOverlays(); renderSettings(); };

window.openModelMenu = () => {
  const mk = modeKey();
  const opts = window.__state.modelOptions[mk];
  appendMenuPane(\`<div role="menu">\${opts.map((o, i) =>
    \`<button type="button" role="menuitem" class="mat-mdc-menu-item" data-opt="\${i}" onclick="chooseModel(\${i})">\${esc(o)}</button>\`).join("")}</div>\`);
};

window.chooseModel = (i) => {
  const mk = modeKey();
  const next = window.__state.modelOptions[mk][i];
  if (!window.__state.failModelApply) window.__state.settings[mk].model = next;
  window.__state.lastModelChosen = next;
  clearOverlays();
  renderSettings();
};

window.openAspectMenu = () => {
  const mk = modeKey();
  const aspects = mk === "image" ? IMAGE_ASPECTS : VIDEO_ASPECTS;
  appendMenuPane(\`<div role="menu">\${aspects.map((a) =>
    \`<button type="button" role="menuitemradio" class="aspect-option" onclick="chooseAspect('\${a}')"><mat-icon>\${renderAspectIcon(a)}</mat-icon>\${a}</button>\`).join("")}</div>\`);
};

window.chooseAspect = (a) => {
  const mk = modeKey();
  if (!window.__state.failAspectApply) window.__state.settings[mk].aspect = a;
  window.__state.lastAspectChosen = a;
  clearOverlays();
  renderSettings();
};

// ---- + popover with hidden file input + live asset list/search --------------------------
window.openAddPopover = () => {
  clearOverlays();
  window.__state.lastAssetFilter = "";
  overlayRoot.innerHTML = \`
    <div class="cdk-overlay-pane popover-pane">
      <flow-add-menu-popover-content>
        <input type="search" placeholder="Search" oninput="filterAssets(this.value)">
        <input type="file" style="display:none" onchange="fileChosen(this.files[0])">
        <button class="sidebar-upload-btn" type="button" onclick="this.parentElement.querySelector('input[type=file]').click()"><mat-icon>upload</mat-icon></button>
        <div id="asset-list"></div>
      </flow-add-menu-popover-content>
    </div>\`;
  filterAssets("");
};

window.filterAssets = (value) => {
  window.__state.lastAssetFilter = String(value || "");
  const q = window.__state.lastAssetFilter.toLowerCase();
  const list = document.getElementById("asset-list");
  if (!list) return;
  const assets = window.__state.assets.filter((a) => !q || a.name.toLowerCase().includes(q));
  list.innerHTML = assets.map((a) =>
    \`<button type="button" class="asset-item" role="option" data-id="\${a.id}" onclick="pickAsset('\${esc(a.id)}')">
      <span class="asset-title">\${esc(a.name)}</span>
      <img alt="" src="https://flow-content.google/image/\${a.id}">
    </button>\`).join("");
};

window.fileChosen = (file) => {
  if (!file) return;
  window.__state.uploadedFiles.push(file.name);
  window.__state.assets.push({ name: file.name, id: "00000000-0000-0000-0000-" + String(123456789000 + window.__state.assets.length) });
  filterAssets(window.__state.lastAssetFilter);
};

window.pickAsset = (id) => {
  window.__state.pickedAsset = id;
  const mention = document.createElement("span");
  mention.className = "mention-chip";
  mention.setAttribute("data-mention-id", id);
  mention.textContent = window.__state.assets.find((a) => a.id === id)?.name || "asset";
  composer.appendChild(mention);
  clearOverlays();
};

// ---- frame slot picker (used by prepareFrame manual QA) --------------------------------
window.openSlotPicker = (slot) => {
  window.__activeSlot = slot;
  modeOverlayMenu()?.remove();
  // Replace any existing picker pane.
  overlayRoot.querySelector(".slot-pane")?.remove();
  const pane = document.createElement("div");
  pane.className = "cdk-overlay-pane slot-pane";
  pane.innerHTML = \`
    <flow-add-menu-popover-content>
      <input type="search" placeholder="Search frame" oninput="filterSlotAssets(this.value)">
      <div id="slot-asset-list"></div>
      <button class="detail-add-to-prompt-btn" type="button" style="display:none">Add to prompt</button>
    </flow-add-menu-popover-content>\`;
  overlayRoot.appendChild(pane);
  window.filterSlotAssets("", true);
};

window.filterSlotAssets = (value, keep) => {
  window.__slotFilter = String(value || "");
  const q = window.__slotFilter.toLowerCase();
  const list = document.getElementById("slot-asset-list");
  if (!list) return;
  const assets = window.__state.assets.filter((a) => !q || a.name.toLowerCase().includes(q));
  list.innerHTML = assets.map((a) =>
    \`<button type="button" class="asset-item" role="option" data-id="\${a.id}" onclick="chooseSlotAsset('\${esc(a.id)}')">
      <span class="asset-title">\${esc(a.name)}</span>
      <img alt="" src="https://flow-content.google/image/\${a.id}">
    </button>\`).join("");
};

window.chooseSlotAsset = (id) => {
  const slot = window.__activeSlot;
  const a = window.__state.assets.find((x) => x.id === id);
  window.__state.framePicks.push({ slot, id, name: a?.name });
  const old = frameChips.querySelector(\`button.empty-chip[data-slot="\${slot}"]\`);
  if (old) {
    old.outerHTML = \`<button class="chip-container" type="button" data-slot="\${slot}">
      <flow-image-ingredient-chip><img alt="" src="https://flow-content.google/image/\${a.id}"></flow-image-ingredient-chip>
    </button>\`;
  }
  overlayRoot.querySelector(".slot-pane")?.remove();
};

// Simulate imported asset inventory (prepareFrame skips upload when stored).
window.__state.assets = [
  { name: "frame-start.png", id: "11111111-1111-1111-1111-111111111111" },
  { name: "frame-end.png", id: "22222222-2222-2222-2222-222222222222" },
];
</script>
</body></html>`;
