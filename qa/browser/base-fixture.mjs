// Reference agent-centric fixture copied from gflow-cli contract test + helpers.
export const REFERENCE_AGENT_CENTRIC_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  button { min-width: 30px; min-height: 22px; display: inline-block; }
  mat-icon { display: inline-block; min-width: 12px; min-height: 12px; }
  [hidden] { display: none !important; }
  .ProseMirror { min-height: 24px; border: 1px solid #999; }
  .cdk-overlay-pane { position: relative; display: block; padding: 8px; }
</style></head><body>
<flow-agent-centric-nav-rail>
  <button class="action-button" onclick="window.__navRailClicked = true">
    <mat-icon>add</mat-icon>
  </button>
</flow-agent-centric-nav-rail>

<flow-prompt-box class="prompt-box-container compact is-agent-centric">
  <flow-creative-agent-prompt-box>
    <div id="frame-chips"></div>
    <div id="composer" class="ProseMirror" contenteditable="true"
         style="min-height:24px;border:1px solid #999"></div>
    <div class="bottom-controls">
      <button id="prompt-add" type="button" onclick="openAddPopover()">
        <mat-icon>add</mat-icon>
      </button>
      <div id="chip-slot"></div>
      <button id="settings-trigger" class="settings-trigger-button" hidden=""
              type="button" onclick="openSettingsPane()">Settings</button>
      <button class="agent-settings-button" type="button">
        <mat-icon>settings_2</mat-icon>
      </button>
    </div>
  </flow-creative-agent-prompt-box>
</flow-prompt-box>

<div id="overlay-root" class="cdk-overlay-container"></div>

<script>
window.__navRailClicked = false;
window.__activeCommand = null;
window.__generateClicks = 0;
const overlayRoot = document.getElementById('overlay-root');
const composer = document.getElementById('composer');
const chipSlot = document.getElementById('chip-slot');
const frameChips = document.getElementById('frame-chips');
const trigger = document.getElementById('settings-trigger');
const promptAdd = document.getElementById('prompt-add');

function clearOverlays() { overlayRoot.innerHTML = ''; }

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') clearOverlays();
});

composer.addEventListener('input', () => {
  if (composer.textContent.includes('/')) {
    clearOverlays();
    overlayRoot.innerHTML = \`
      <div class="cdk-overlay-pane">
        <flow-direct-command-menu>
          <div class="direct-command-options" role="listbox">
            <button class="direct-command-option" role="option" onclick="selectCmd('image')">
              <mat-icon>image</mat-icon>
            </button>
            <button class="direct-command-option" role="option" onclick="selectCmd('videocam')">
              <mat-icon>videocam</mat-icon>
            </button>
            <button class="direct-command-option" role="option" onclick="selectCmd('motion_blur')">
              <mat-icon>motion_blur</mat-icon>
            </button>
          </div>
        </flow-direct-command-menu>
      </div>\`;
  }
});

window.selectCmd = (cmd) => {
  window.__activeCommand = cmd;
  composer.textContent = '';
  clearOverlays();
  chipSlot.innerHTML = \`
    <flow-direct-command-chip>
      <mat-icon>\${cmd}</mat-icon>
      <button class="direct-command-chip-remove" type="button" onclick="removeCmd()">
        <mat-icon>close</mat-icon>
      </button>
    </flow-direct-command-chip>\`;
  trigger.removeAttribute('hidden');
  if (cmd === 'motion_blur') {
    promptAdd.style.display = 'none';
    frameChips.innerHTML =
      '<button class="empty-chip" type="button" onclick="openAddPopover()">Start</button>';
  } else {
    promptAdd.style.display = '';
    frameChips.innerHTML = '';
  }
};

window.removeCmd = () => {
  window.__activeCommand = null;
  chipSlot.innerHTML = '';
  frameChips.innerHTML = '';
  promptAdd.style.display = '';
  trigger.setAttribute('hidden', '');
};

function toggleRadio(btn) {
  const group = btn.closest('[role="radiogroup"]');
  group.querySelectorAll('[role="radio"]').forEach(r => r.setAttribute('aria-checked', 'false'));
  btn.setAttribute('aria-checked', 'true');
}

window.openSettingsPane = () => {
  clearOverlays();
  const isImg = window.__activeCommand === 'image';
  const modelLabel = isImg ? 'Nano Banana 2.1' : 'Omni 1.2 Flash';
  overlayRoot.innerHTML = \`
    <div class="cdk-overlay-pane">
      <flow-prompt-box-settings>
        <div role="radiogroup">
          <button role="radio" aria-checked="true" onclick="toggleRadio(this)">
            <mat-icon>crop_16_9</mat-icon>16:9
          </button>
          <button role="radio" aria-checked="false" onclick="toggleRadio(this)">
            <mat-icon>crop_9_16</mat-icon>9:16
          </button>
        </div>
        <button type="button">\${modelLabel}<mat-icon>arrow_drop_down</mat-icon></button>
        <div role="radiogroup">
          <button role="radio" aria-checked="true" onclick="toggleRadio(this)">x1</button>
          <button role="radio" aria-checked="false" onclick="toggleRadio(this)">x2</button>
        </div>
      </flow-prompt-box-settings>
    </div>\`;
};

window.openAddPopover = () => {
  clearOverlays();
  overlayRoot.innerHTML = \`
    <div class="cdk-overlay-pane">
      <flow-add-menu-popover-content>
        <input id="hidden-file" type="file" style="display:none" />
        <button class="sidebar-upload-btn" type="button"
                onclick="document.getElementById('hidden-file').click()">
          <mat-icon>upload</mat-icon>
        </button>
      </flow-add-menu-popover-content>
    </div>\`;
};
</script>
</body></html>`;
