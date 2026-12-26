// 0.8.26: controles del compositor de Google Flow (2026-12-15).
// - Recuperación del modo agente: cerrar panel (cierre único y verificado) y apagar el switch.
// - Comando directo del compositor agent-centric: montar /image, /video o /animate con «/».
// - Apertura/cierre estricto del panel de ajustes (migrado o clásico).
// La lógica de ajustes vive en flow-settings.js; este módulo solo prepara la superficie.
import { SELECTORS } from "./selectors.js";
import { isAgentChipOn, pickAgentChip, pickAgentPanelClose } from "../shared/flow-options.js";
import { AGENT_MODE_ON, COMPOSER_UI_UNKNOWN, DIRECT_COMMAND_FAILED } from "../shared/queue-model.js";
import {
  isVisible, visibleAll, iconTexts, hasLigature, trustedClickElement, pressTrustedKey,
  activeDirectCommandLigature, directCommandChip, directCommandChipAttached, composerKindNow, findSettingsSurface,
  blockingOverlays, closeBlockingOverlays,
} from "./flow-dom.js";

export function createFlowControls(deps) {
  const { $, $$, waitFor, humanClickElement, humanClickOverlay, humanSleep } = deps;

  // --- Botón «Agente» / switch «Flow agent» ------------------------------------------------
  function findAgentChip() {
    const raw = [...new Set([
      ...$$(SELECTORS.agentModeChip),
      ...$$(SELECTORS.agentModeSwitch),
      ...$$("button, [role='button'], [role='switch'], [role='checkbox'], mat-chip-option, mat-chip"),
    ])];
    const usable = raw.filter((el) => (el.innerText || "").trim().length <= 24 || /\b(agent-mode-chip|switch)\b/.test(String(el.className || "")));
    return pickAgentChip(usable.map((el) => ({
      key: el,
      text: el.innerText || "",
      cls: String(el.className || ""),
      inSwitch: !!el.closest("flow-agent-mode-switch"),
    })))?.key || null;
  }

  function agentChipState(el) {
    return {
      pressed: el.getAttribute("aria-pressed"),
      checked: el.getAttribute("aria-checked"),
      selected: el.getAttribute("aria-selected"),
      cls: String(el.className || ""),
    };
  }

  // --- Cierre del panel de agente ----------------------------------------------------------
  // El botón de cierre debe estar dentro de flow-agent-panel, FUERA de la caja de prompt del
  // agente, ser único y llevar right_panel_close/close (o aria-label exacto Close/Cerrar).
  // Si no se cierra de verdad, devuelve false: el lote se pausa (AGENT_MODE_ON).
  async function closeAgentPanel() {
    const panelVisible = () => visibleAll(SELECTORS.agentPanel).length > 0;
    if (!panelVisible()) return true;
    const cands = $$(SELECTORS.agentPanelButtons).map((b) => {
      const icons = iconTexts(b);
      const closeIcon = icons.find((t) => t === "right_panel_close" || t === "close") || icons[0] || "";
      return {
        key: b,
        label: b.getAttribute("aria-label") || "",
        icon: closeIcon,
        inPanel: !!b.closest(SELECTORS.agentPanel),
        inAgentPromptBox: !!b.closest(SELECTORS.agentPanelPromptBox),
      };
    });
    const pick = pickAgentPanelClose(cands);
    if (!pick) return false;
    const btn = pick.key;
    try { await humanClickElement(btn); } catch {}
    let closed = await waitFor(() => !panelVisible() || null, 1200, 120).catch(() => null);
    if (!closed) {
      if (btn.isConnected && isVisible(btn)) await trustedClickElement(btn).catch(() => null);
      closed = await waitFor(() => !panelVisible() || null, 2800, 120).catch(() => null);
    }
    if (!closed) return false;
    // Tras cerrar el panel, Flow vuelve a montar el interruptor de agente o el botón tune.
    await waitFor(() => findAgentChip() ||
      visibleAll(SELECTORS.agentOnlyAnchorButton).some((b) => hasLigature(b, "tune")) || null,
    1800, 100).catch(() => null);
    return true;
  }

  // Apaga el modo agente si está encendido. Devuelve false si el panel no se pudo cerrar o el
  // interruptor no quedó apagado (nunca se genera en modo agente).
  async function ensureAgentModeOff() {
    if (visibleAll(SELECTORS.agentPanel).length > 0) {
      if (!(await closeAgentPanel())) return false;
    }
    const pressedChip = () => {
      const c = findAgentChip();
      return c && isAgentChipOn(agentChipState(c)) ? c : null;
    };
    const chip = pressedChip();
    if (!chip) return true;
    try { await humanClickElement(chip); } catch {}
    if (await waitFor(() => !pressedChip() || null, 1400, 120).catch(() => null)) return true;
    const cur = pressedChip();
    if (cur && cur.isConnected && isVisible(cur)) await trustedClickElement(cur).catch(() => null);
    return !!(await waitFor(() => !pressedChip() || null, 3000, 120).catch(() => null));
  }

  // Clasifica el compositor tras recuperar el modo agente. Si sale agent_only/unknown, espera
  // ~2 s a que terminen de montarse los anclajes antes de declararlo desconocido.
  async function settleComposerAfterRecovery() {
    const kind = composerKindNow();
    if (kind === "classic" || kind === "direct_command" || kind === "agent_panel" || kind === "agent_mode") return kind;
    const settled = await waitFor(() => {
      const k = composerKindNow();
      return k === "classic" || k === "direct_command" || k === "agent_mode" || k === "agent_panel" ? k : null;
    }, 2000, 150).catch(() => null);
    return settled || composerKindNow();
  }

  // --- Clic sintético con respaldo de clic REAL (CDP) --------------------------------------
  // confirmed() debe releer el DOM vivo (nunca una referencia vieja).
  async function clickWithTrustedFallback(el, confirmed, { overlay = false, firstMs = 1300, secondMs = 2800 } = {}) {
    if (!el) return false;
    try { if (overlay) await humanClickOverlay(el); else await humanClickElement(el); } catch {}
    if (await waitFor(() => confirmed() || null, firstMs, 120).catch(() => null)) return true;
    if (el.isConnected && isVisible(el)) await trustedClickElement(el).catch(() => null);
    return !!(await waitFor(() => confirmed() || null, secondMs, 120).catch(() => null));
  }

  // --- Comando directo (/image, /video, /animate) ------------------------------------------
  function chipRemoveButton(chip) {
    if (!chip) return null;
    return chip.querySelector("button.direct-command-chip-remove") ||
      [...chip.querySelectorAll("button")].find((b) => hasLigature(b, "close")) || null;
  }

  async function clearDirectChip() {
    const chip = visibleAll(SELECTORS.directCommandChip)[0] || null;
    if (!chip) return true; // no hay chip visible que quitar (uno oculto/detached no cuenta)
    const rm = chipRemoveButton(chip);
    if (!rm) return false;
    return clickWithTrustedFallback(rm, () => !activeDirectCommandLigature() && !directCommandChip() ? true : null, { firstMs: 1100, secondMs: 2400 });
  }

  async function cleanupDirectAttempt() {
    try { await pressTrustedKey("Escape"); } catch {}
    await humanSleep(120, 0.2);
    try { if (directCommandChipAttached()) await clearDirectChip(); } catch {}
    try { await pressTrustedKey("Escape"); } catch {}
  }

  // `direct` = la superficie es la del compositor con comandos directos. En el compositor
  // clásico devuelve {ok:true, direct:false} sin tocar el DOM (cero escrituras).
  async function prepareDirectFor(lig) {
    const trigger = () => $(SELECTORS.settingsButton);
    if (!composerHasDirectSurface()) return { ok: true, direct: false, stage: "clasico" };
    if (activeDirectCommandLigature() === lig && isVisible(trigger())) {
      return { ok: true, direct: true, stage: "ya-activo" };
    }
    const fail = async (stage) => {
      await cleanupDirectAttempt();
      return { ok: false, direct: true, stage, error: `${DIRECT_COMMAND_FAILED}:${lig}:${stage}` };
    };

    if (directCommandChip() && !(await clearDirectChip())) return fail("limpiar-chip");

    const pm = $(SELECTORS.promptInput);
    if (!pm) return fail("foco");
    try {
      pm.focus();
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(pm);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {
      return fail("foco");
    }

    let keyRes = null;
    try { keyRes = await pressTrustedKey("/", { target: pm }); } catch { keyRes = null; }
    if (!keyRes?.ok) return fail("barra");

    let opts = null;
    try {
      opts = await waitFor(() => {
        const menus = visibleAll(SELECTORS.directCommandMenu);
        if (!menus.length) return null;
        const hits = menus.flatMap((m) => visibleAll(SELECTORS.directCommandOption, m))
          .filter((o) => hasLigature(o, lig));
        return hits.length ? hits : null;
      }, 5000, 150);
    } catch { opts = null; }
    if (!opts) return fail("menu");
    if (opts.length !== 1) return fail("opcion");

    const option = opts[0];
    const activated = await clickWithTrustedFallback(
      option,
      () => activeDirectCommandLigature() === lig && isVisible(trigger()) ? true : null,
      { firstMs: 1400, secondMs: 3200 },
    );
    if (activated) return { ok: true, direct: true, stage: "activo" };

    const chipOk = activeDirectCommandLigature() === lig;
    const trgOk = isVisible(trigger());
    return fail(!chipOk ? "chip" : !trgOk ? "trigger" : "chip");
  }

  // Superficie con comandos directos: chip montado en el DOM o caja agent-centric con su
  // engranaje settings_2, botón de ajustes adjunto y sin interruptor de agente.
  function composerHasDirectSurface() {
    // Con el panel de agente abierto el compositor principal puede seguir en el DOM oculto:
    // no es una superficie de comando directo (generateOnce recupera el modo antes de ajustar).
    if (visibleAll(SELECTORS.agentPanel).length > 0) return false;
    const agentCentric = visibleAll(SELECTORS.agentCentricBox).length > 0;
    const gear = visibleAll(SELECTORS.agentCentricGearButton).some((b) => hasLigature(b, "settings_2"));
    const triggerAttached = !!document.querySelector(SELECTORS.settingsButton);
    const togglePresent = document.querySelectorAll(`${SELECTORS.agentModeChip}, ${SELECTORS.agentModeSwitch}`).length > 0;
    return directCommandChipAttached() || !!(agentCentric && gear && triggerAttached && !togglePresent);
  }

  // --- Apertura y cierre del panel de ajustes ----------------------------------------------
  function triggerBlockedError() {
    const kind = composerKindNow();
    if (kind === "agent_mode" || kind === "agent_panel") return AGENT_MODE_ON;
    if (kind === "agent_only" || kind === "unknown") return COMPOSER_UI_UNKNOWN;
    return null;
  }

  // Abre el panel de ajustes si no está ya abierto. Clic sintético → respaldo de confianza.
  async function openSettingsPane() {
    if (findSettingsSurface()) return { ok: true };
    const trg = $(SELECTORS.settingsButton);
    if (!isVisible(trg)) {
      const err = triggerBlockedError();
      if (err) return { ok: false, error: err };
      return { ok: false, error: "overlay-no-abrio" };
    }
    try { await humanClickElement(trg); } catch {}
    if (await waitFor(() => findSettingsSurface() || null, 1600, 120).catch(() => null)) return { ok: true };
    if (!isVisible(trg)) {
      const err = triggerBlockedError();
      if (err) return { ok: false, error: err };
    }
    if (isVisible(trg)) await trustedClickElement(trg).catch(() => null);
    if (await waitFor(() => findSettingsSurface() || null, 3200, 150).catch(() => null)) return { ok: true };
    return { ok: false, error: triggerBlockedError() || "overlay-no-abrio" };
  }

  // Cierre estricto: 2 Escape de confianza sobre overlays bloqueantes; si queda abierto (p. ej.
  // el panel clásico no detectado por blockingOverlays), clic en el backdrop visible y luego en
  // el botón de ajustes visible. Solo devuelve true si no queda nada abierto de verdad.
  async function closeSettingsStrict() {
    const stillOpen = () => blockingOverlays().length > 0 || findSettingsSurface() !== null;
    if (!stillOpen()) return true;
    try { await closeBlockingOverlays({ escapes: 2, pauseMs: 300, isOpen: stillOpen }); } catch {}
    if (!stillOpen()) return true;
    const backdrop = visibleAll(SELECTORS.overlayBackdrop).pop() || null;
    if (backdrop) {
      try { await humanClickElement(backdrop); } catch {}
      await humanSleep(350, 0.2);
    }
    if (stillOpen() && findSettingsSurface() !== null) {
      const trg = $(SELECTORS.settingsButton);
      if (isVisible(trg)) {
        try { await humanClickElement(trg); } catch {}
        await humanSleep(350, 0.2);
      }
    }
    if (stillOpen()) await waitFor(() => !stillOpen() || null, 1000, 100).catch(() => null);
    return !stillOpen();
  }

  // En rutas de error ya en vuelo: nunca lanza ni tapa el error original.
  async function closeSettingsBestEffort() {
    try { return await closeSettingsStrict(); } catch { return false; }
  }

  return {
    findAgentChip, agentChipState, closeAgentPanel, ensureAgentModeOff, settleComposerAfterRecovery,
    prepareDirectFor, openSettingsPane, closeSettingsStrict, closeSettingsBestEffort, clickWithTrustedFallback,
  };
}
