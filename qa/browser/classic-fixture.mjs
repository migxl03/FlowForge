// Classic (pre-agent-centric) Flow settings fixture for the legacy engine.
export const CLASSIC_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  button { min-width: 30px; min-height: 22px; display: inline-block; }
  mat-icon { display: block; min-width: 12px; }
  .ProseMirror { min-height: 24px; border: 1px solid #999; }
  .cdk-overlay-pane { position: relative; display: block; padding: 8px; }
  .mat-button-toggle-button { display: block; }
</style></head><body>
<flow-prompt-box class="prompt-box-container">
  <div id="composer" class="ProseMirror" contenteditable="true"></div>
  <div class="bottom-controls">
    <button id="settings-trigger" class="settings-trigger-button" type="button" onclick="openSettings()">Nano Banana 2.1 · x1</button>
  </div>
</flow-prompt-box>
<button class="generate-icon-button" type="button" onclick="window.__generateClicks++">Generate</button>
<div id="overlay-root" class="cdk-overlay-container"></div>

<script>
const IMAGE_ASPECTS = ["16:9", "4:3", "1:1", "3:4", "9:16"];
const VIDEO_ASPECTS = ["16:9", "9:16"];
const IMAGE_LIG = { "16:9": "crop_16_9", "9:16": "crop_9_16", "1:1": "crop_square", "4:3": "crop_landscape", "3:4": "crop_portrait" };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
window.__generateClicks = 0;
window.__state = {
  mode: "image",
  imageModel: "Nano Banana 2.1",
  videoModel: "Omni 1.2 Flash",
  aspect: "16:9",
  count: "x1",
  subMode: "ingredients",
  resolution: "1080p",
  duration: "8 s",
  modelOptions: {
    image: ["Nano Banana 2 Lite", "Nano Banana 2.1", "Nano Banana Pro"],
    video: ["Omni 1.1 Flash", "Omni 1.2 Flash", "Veo 3.1 - Lite [Lower Priority]"],
  },
  hideModeToggles: false,
  closeOnModeSwitch: false,
  failAspectApply: false,
  countOptions: ["x1", "x2"],
};
const overlayRoot = document.getElementById("overlay-root");
const trigger = document.getElementById("settings-trigger");

function updateTrigger() {
  const s = window.__state;
  trigger.textContent = s.mode === "image"
    ? s.imageModel + " · " + s.count
    : "Video · " + s.resolution + " · " + s.duration;
}
window.updateTrigger = updateTrigger;

function clearOverlays() { overlayRoot.innerHTML = ""; }
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  const menu = overlayRoot.querySelector(".menu-pane");
  if (menu) { menu.remove(); return; }
  clearOverlays();
});

function renderToggles() {
  const s = window.__state;
  const isVideo = s.mode === "video";
  const group = (name, items, current, checked) => items.map((it) => \`
    <button type="button" class="mat-button-toggle-button" aria-checked="\${checked ? (current === it.value ? "true" : "false") : "false"}"
            data-group="\${name}" data-value="\${esc(it.value)}" onclick="toggleClick(this)">
      \${it.icon ? "<mat-icon>" + it.icon + "</mat-icon>" : ""}\${esc(it.label)}
    </button>\`).join("");
  const mode = window.__state.hideModeToggles ? "" : group("mode",
    [{ value: "image", icon: "image", label: "Imagen" }, { value: "video", icon: "videocam", label: "Vídeo" }],
    s.mode, true);
  const aspectItems = (isVideo ? VIDEO_ASPECTS : IMAGE_ASPECTS).map((a) => ({ value: a, icon: IMAGE_LIG[a], label: a }));
  const aspect = group("aspect", aspectItems, s.aspect, true);
  const model = \`<button type="button" class="mat-mdc-menu-trigger" onclick="openModelMenu()">\${esc(isVideo ? s.videoModel : s.imageModel)}<mat-icon>arrow_drop_down</mat-icon></button>\`;
  const video = isVideo ? \`
    <div class="submodes">\${group("subMode",
      [{ value: "ingredients", icon: "chrome_extension", label: "Ingredientes" }, { value: "frames", icon: "crop_free", label: "Fotogramas" }],
      s.subMode, true)}</div>
    <div class="resolutions">\${group("resolution",
      [{ value: "1080p", label: "1080p" }, { value: "720p", label: "720p" }], s.resolution, true)}</div>
    <div class="durations">\${group("duration",
      ["4 s", "6 s", "8 s", "10 s"].map((d) => ({ value: d, label: d })), s.duration, true)}</div>\` : "";
  const counts = group("count", window.__state.countOptions.map((c) => ({ value: c, label: c })), s.count, true);
  overlayRoot.innerHTML = \`
    <div class="cdk-overlay-pane classic-pane">
      <div class="classic-settings">
        \${mode}
        \${aspect}
        \${model}
        \${video}
        \${counts}
      </div>
    </div>\`;
}

window.openSettings = () => { clearOverlays(); renderToggles(); };

window.toggleClick = (btn) => {
  const s = window.__state;
  const group = btn.dataset.group;
  const value = btn.dataset.value;
  if (group === "mode") {
    if (s.mode !== value) {
      s.mode = value;
      updateTrigger();
      if (s.closeOnModeSwitch) { clearOverlays(); return; }
    }
    renderToggles();
    return;
  } else if (group === "aspect") {
    if (!s.failAspectApply) s.aspect = value;
  } else if (group === "subMode") s.subMode = value;
  else if (group === "resolution") s.resolution = value;
  else if (group === "duration") s.duration = value;
  else if (group === "count") s.count = value;
  if (group !== "mode") {
    const host = btn.closest(".classic-settings");
    host.querySelectorAll(\`[data-group="\${group}"]\`).forEach((b) => b.setAttribute("aria-checked", "false"));
    btn.setAttribute("aria-checked", "true");
  }
  if (group === "resolution" || group === "duration") updateTrigger();
};

window.openModelMenu = () => {
  const s = window.__state;
  const opts = s.modelOptions[s.mode];
  overlayRoot.querySelector(".menu-pane")?.remove();
  const pane = document.createElement("div");
  pane.className = "cdk-overlay-pane menu-pane";
  pane.innerHTML = \`<div role="menu">\${opts.map((o, i) =>
    \`<button type="button" role="menuitem" class="mat-mdc-menu-item" onclick="chooseModel(\${i})">\${esc(o)}</button>\`).join("")}</div>\`;
  overlayRoot.appendChild(pane);
};

window.chooseModel = (i) => {
  const s = window.__state;
  const chosen = s.modelOptions[s.mode][i];
  s.lastModelChosen = chosen;
  if (!s.failModelApply) {
    if (s.mode === "image") s.imageModel = chosen; else s.videoModel = chosen;
  }
  updateTrigger();
  clearOverlays();
  renderToggles();
};
</script>
</body></html>`;
