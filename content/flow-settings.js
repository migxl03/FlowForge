// 0.8.26: motores de ajustes de generación de Google Flow.
// Tres superficies:
//  - agent-centric con comando directo (/image, /video, /animate): el chip desbloquea el
//    botón de ajustes y el panel migrado no trae filas de modo/submodo (se omiten).
//  - panel migrado (flow-prompt-box-settings, radios [role=radio], selector de modelo con
//    arrow_drop_down, dropdown de aspecto y barra de duración).
//  - panel clásico (mat-button-toggle-button y menús mat-mdc).
// Cada paso relee el DOM vivo y confirma el estado; un fallo devuelve código + diagnóstico
// y NUNCA se pulsa Generar. El cierre estricto del panel es parte del contrato.
import { SELECTORS, MODE_ICONS } from "./selectors.js";
import {
  ratioMatches, modelMatches, modelMenuHits, toggleLabel, videoControlsFor, modeShownInLabel,
  looksLikeAgentMode, usesDurationSlider, coerceDuration, aspectLigature, aspectTokenMatches,
  countOptionInfo, durationSeconds, durationOptionMatches, resolutionMatches, durationSliderPlan,
  directCommandFor,
} from "../shared/flow-options.js";
import {
  MODEL_UNAVAILABLE, MODEL_AMBIGUOUS, MODEL_PICKER_HIDDEN, DURATION_NOT_APPLIED, FRAMES_MODE_FAILED,
  SETTINGS_NOT_CLOSED, DIRECT_COMMAND_FAILED, modeMissingError,
} from "../shared/queue-model.js";
import { visibleAll, isVisible, hasLigature, pressTrustedKey, trustedClickElement, findSettingsSurface } from "./flow-dom.js";

const SLIDER_SEL = "flow-duration-slider input[type='range'], input.mdc-slider__input";
const LEGACY_TRIGGER_SEL = "button.mat-mdc-menu-trigger";

export function createSettingsEngine({ controls, deps }) {
  const { $, waitFor, humanClickOverlay, humanSleep, uiSnapshot, LIVE } = deps;
  const {
    findAgentChip, prepareDirectFor, openSettingsPane, closeSettingsStrict, closeSettingsBestEffort,
    clickWithTrustedFallback,
  } = controls;

  const diagNow = (paso, extra = {}) => ({ ...uiSnapshot(paso), ...extra });
  const failure = (code, paso, extra = {}) => ({ ok: false, error: code, diag: diagNow(paso, extra) });
  const normText = (el) => (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();
  // Texto visible sin las ligaduras de los <mat-icon>: "crop_9_16" + "9:16" seguidos en
  // innerText ("crop_9_169:16") rompen el token entero aunque el ratio sea correcto.
  const textWithoutIcons = (el) => {
    if (!el) return "";
    try {
      const clone = el.cloneNode(true);
      clone.querySelectorAll?.("mat-icon, .google-symbols, .material-symbols-outlined").forEach((n) => n.remove());
      return String(clone.textContent ?? "").replace(/\s+/g, " ").trim() || normText(el);
    } catch {
      return normText(el);
    }
  };
  const settingsLabelText = () => $(SELECTORS.settingsButton)?.innerText || "";
  const durationLabelOf = (value) => {
    const sec = durationSeconds(value);
    return Number.isFinite(sec) ? `${sec} s` : String(value ?? "");
  };
  const sliderLabelShowsSeconds = (text, sec) => {
    const raw = String(text ?? "");
    if (durationSeconds(raw) === sec) return true;
    return new RegExp(`(?:^|[^\\d:])${sec}\\s*(?:s\\b|seg\\b|segundos?\\b|seconds?\\b|sek\\b)`, "i").test(raw);
  };
  const visibleMenuItems = () => visibleAll(SELECTORS.overlayMenuItems)
    .filter((el) => el.matches?.("[role='menuitem'], button.mat-mdc-menu-item"));

  // --- Barra de duración (común a migrado y clásico) --------------------------------------
  // Valida min=0, max 7/12, step=1 y habilitado; no recorta (clamp) duraciones no ofrecidas.
  // Fija el valor con el setter nativo + input/change y, si no confirma, prueba Home/ArrowRight.
  async function applySliderSetting(getRoot, slider, wantedLabel, { requireLabel = false } = {}) {
    const sec = durationSeconds(wantedLabel);
    const label = Number.isFinite(sec) ? `${sec} s` : String(wantedLabel ?? "");
    if (!Number.isFinite(sec)) return { ok: false, label, extra: { motivo: "duracion-invalida" } };
    const min = slider.getAttribute("min");
    const max = slider.getAttribute("max");
    const step = slider.getAttribute("step");
    const enabled = !slider.disabled && slider.getAttribute("aria-disabled") !== "true";
    const plan = durationSliderPlan(sec, { min, max, step, enabled });
    if (!plan.ok) return { ok: false, label, extra: { motivo: plan.reason, min, max, step } };

    const setNative = (v) => {
      try {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(slider, String(v)); else slider.value = String(v);
      } catch { try { slider.value = String(v); } catch {} }
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const readback = () => {
      const root = getRoot();
      if (!root) return null;
      const sliders = visibleAll(SLIDER_SEL, root);
      if (sliders.length !== 1) return null;
      const input = sliders[0];
      if (String(input.value) !== String(plan.index)) return null;
      const comp = input.closest("flow-duration-slider");
      const labelEl = (comp && visibleAll(SELECTORS.durationSliderValue, comp)[0]) ||
        visibleAll(SELECTORS.durationSliderValue, root)[0] || null;
      if (requireLabel && !labelEl) return null;
      if (labelEl && !sliderLabelShowsSeconds(labelEl.innerText || labelEl.textContent || "", sec)) return null;
      return true;
    };

    setNative(plan.index);
    let ok = !!(await waitFor(() => readback() || null, 1400, 120).catch(() => null));
    if (!ok) {
      try {
        slider.focus();
        const send = (key, code, keyCode) => {
          const init = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };
          slider.dispatchEvent(new KeyboardEvent("keydown", init));
          slider.dispatchEvent(new KeyboardEvent("keyup", init));
        };
        send("Home", "Home", 36);
        for (let i = 0; i < plan.index; i++) send("ArrowRight", "ArrowRight", 39);
      } catch {}
      ok = !!(await waitFor(() => readback() || null, 1900, 120).catch(() => null));
    }
    if (!ok) {
      const root = getRoot();
      const cur = root ? visibleAll(SLIDER_SEL, root)[0] : slider;
      return {
        ok: false, label,
        extra: { motivo: "slider-no-confirmado", indice: String(cur?.value ?? slider.value ?? ""), esperado: plan.index, segundos: sec },
      };
    }
    return { ok: true, label, extra: { indice: plan.index } };
  }

  // --- Envoltorio común --------------------------------------------------------------------
  async function runSettings({ opts, directTarget, apply }) {
    const notes = [];
    const pre = await prepareDirectFor(directTarget);
    if (!pre.ok) {
      return {
        ok: false,
        error: pre.error || `${DIRECT_COMMAND_FAILED}:${directTarget}:${pre.stage}`,
        diag: diagNow("comando-directo", { comando: directTarget, etapa: pre.stage }),
        notes,
      };
    }
    const opened = await openSettingsPane();
    if (!opened.ok) {
      await closeSettingsBestEffort();
      return {
        ok: false, error: opened.error || "overlay-no-abrio",
        diag: diagNow("overlay", { comando: directTarget, comandoDirecto: !!pre.direct }), notes,
      };
    }
    const surf = findSettingsSurface();
    if (!surf) {
      await closeSettingsBestEffort();
      return { ok: false, error: "overlay-no-abrio", diag: diagNow("overlay"), notes };
    }
    const surfaceKind = surf.kind;
    let res;
    try {
      res = await apply({ opts, direct: !!pre.direct, surfaceKind, notes });
    } catch (err) {
      res = failure("ajustes-no-aplicados", "ajustes", {
        superficie: surfaceKind, excepcion: String(err?.message || err).slice(0, 180),
      });
    }
    if (!res?.ok) {
      await closeSettingsBestEffort();
      return {
        ok: false, error: res?.error || "ajustes-no-aplicados",
        diag: res?.diag || diagNow("ajustes", { superficie: surfaceKind }),
        surface: surfaceKind, notes,
      };
    }
    const closed = await closeSettingsStrict();
    if (!closed) {
      return {
        ok: false, error: SETTINGS_NOT_CLOSED,
        diag: diagNow("cerrar-ajustes", { superficie: surfaceKind }), surface: surfaceKind, notes,
      };
    }
    return { ok: true, surface: surfaceKind, notes };
  }

  async function ensureGenerationSettings(opts = {}) {
    return runSettings({
      opts: { ...opts, subMode: "image" }, directTarget: "image",
      apply: (ctx) => (ctx.surfaceKind === "migrated" ? applyMigrated(ctx, "image") : applyLegacy(ctx, "image")),
    });
  }

  async function ensureVideoSettings(opts = {}) {
    const subMode = opts.subMode === "frames" ? "frames" : "ingredients";
    const directTarget = directCommandFor("video", { subMode });
    return runSettings({
      opts: { ...opts, subMode }, directTarget,
      apply: (ctx) => (ctx.surfaceKind === "migrated" ? applyMigrated(ctx, "video") : applyLegacy(ctx, "video")),
    });
  }

  // === PANEL MIGRADO =======================================================================
  // Orden imagen: modo (salvo comando directo) → modelo → aspecto → cantidad x1.
  // Orden vídeo: modo+submodo (salvo comando directo) → modelo → aspecto → duración →
  // resolución → cantidad x1. Cada paso vuelve a localizar el panel vivo.
  async function applyMigrated({ opts, direct, notes, surfaceKind }, mode) {
    const video = mode === "video";
    const model = opts.model;
    const aspectRatio = opts.aspectRatio;

    const liveRootSync = () => {
      const s = findSettingsSurface();
      return s && s.kind === "migrated" ? s.root : null;
    };
    const ensureRoot = async () => {
      let s = findSettingsSurface();
      if (!s) {
        const r = await openSettingsPane();
        if (!r.ok) return { error: r.error || "overlay-no-abrio" };
        s = findSettingsSurface();
      }
      if (!s) return { error: "overlay-no-abrio" };
      if (s.kind !== "migrated") return { error: "overlay-no-abrio" };
      return { root: s.root };
    };
    const radioConfirmed = (matchFn) => () => {
      const root = liveRootSync();
      if (!root) return null;
      const ms = visibleAll(SELECTORS.settingsRadio, root).filter(matchFn);
      return ms.length === 1 && ms[0].getAttribute("aria-checked") === "true" ? true : null;
    };
    const applyRadio = async (rootAtStart, matchFn) => {
      const ms = visibleAll(SELECTORS.settingsRadio, rootAtStart).filter(matchFn);
      if (ms.length !== 1) return { ok: false, count: ms.length };
      if (ms[0].getAttribute("aria-checked") === "true") return { ok: true };
      const ok = await clickWithTrustedFallback(ms[0], radioConfirmed(matchFn), { overlay: true, firstMs: 1200, secondMs: 2600 });
      return { ok, count: 1 };
    };

    // 1) Modo y submodo (el panel migrado no tiene estas filas cuando hay chip directo).
    if (!direct) {
      let r = await ensureRoot();
      if (!r.root) return failure(r.error, "modo", { superficie: surfaceKind });
      const modeIcon = video ? MODE_ICONS.video : MODE_ICONS.image;
      const modeRes = await applyRadio(r.root, (el) => hasLigature(el, modeIcon));
      if (!modeRes.ok) {
        return failure(video ? "modo-video-no-aplicado" : "modo-imagen-no-aplicado", "modo", {
          superficie: surfaceKind, coincidencias: modeRes.count, icono: modeIcon,
        });
      }
      if (video) {
        r = await ensureRoot();
        if (!r.root) return failure(r.error, "submodo", { superficie: surfaceKind });
        if (opts.subMode === "frames") {
          const framesRes = await applyRadio(r.root, (el) => hasLigature(el, MODE_ICONS.frames));
          if (!framesRes.ok) {
            return failure(FRAMES_MODE_FAILED, "submodo", { superficie: surfaceKind, coincidencias: framesRes.count });
          }
        } else {
          const subModeMatch = (el) => hasLigature(el, MODE_ICONS.ingredients);
          const present = visibleAll(SELECTORS.settingsRadio, r.root).filter(subModeMatch);
          if (present.length > 0) {
            const subRes = await applyRadio(r.root, subModeMatch);
            if (!subRes.ok) {
              return failure("submodo-no-aplicado", "submodo", { superficie: surfaceKind, coincidencias: subRes.count });
            }
          }
        }
      }
    }

    // 2) Modelo: trigger visible único con arrow_drop_down (nunca el dropdown de aspecto).
    if (model) {
      const pickerCandidates = (root) => [...root.querySelectorAll("button")].filter((b) =>
        !b.matches?.(SELECTORS.aspectMenuTrigger) && hasLigature(b, "arrow_drop_down"));
      const r = await ensureRoot();
      if (!r.root) return failure(r.error, "modelo", { superficie: surfaceKind, modelo: model });
      const cands = pickerCandidates(r.root);
      if (cands.length === 0) {
        notes.push("modelo-sin-selector");
      } else {
        const vis = cands.filter(isVisible);
        if (vis.length === 0) {
          return failure(MODEL_PICKER_HIDDEN, "modelo", { superficie: surfaceKind, modelo: model, candidatos: cands.length });
        }
        if (vis.length > 1) {
          return failure("modelo-no-aplicado", "modelo", { superficie: surfaceKind, modelo: model, visibles: vis.length });
        }
        const picker = vis[0];
        if (!modelMatches(picker.innerText || picker.textContent || "", model)) {
          const openedMenu = await clickWithTrustedFallback(
            picker, () => (visibleMenuItems().length > 0 ? true : null),
            { overlay: true, firstMs: 1400, secondMs: 2800 },
          );
          if (!openedMenu) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure(`modelo-menu-no-abre:${model}`, "modelo", { superficie: surfaceKind, modelo: model });
          }
          const items = visibleMenuItems();
          const offered = items.map(normText);
          const hits = modelMenuHits(offered, model);
          if (hits.length === 0) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure(`${MODEL_UNAVAILABLE}:${model}`, "modelo", { superficie: surfaceKind, modelo: model, opciones: offered });
          }
          if (hits.length > 1) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure(`${MODEL_AMBIGUOUS}:${model}`, "modelo", {
              superficie: surfaceKind, modelo: model, opciones: hits.map((i) => offered[i]), ofrecidas: offered,
            });
          }
          const item = items[hits[0]];
          await clickWithTrustedFallback(
            item, () => (visibleMenuItems().length === 0 ? true : null),
            { overlay: true, firstMs: 1500, secondMs: 2800 },
          );
          await humanSleep(200, 0.2);
          const r2 = await ensureRoot();
          let applied = false;
          if (r2.root) {
            applied = !!(await waitFor(() => {
              const root = liveRootSync();
              if (!root) return null;
              const vs = pickerCandidates(root).filter(isVisible);
              return vs.length === 1 && modelMatches(vs[0].innerText || vs[0].textContent || "", model) ? true : null;
            }, 2200, 130).catch(() => null));
          }
          if (!applied) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure("modelo-no-aplicado", "modelo", { superficie: surfaceKind, modelo: model, ofrecidas: offered });
          }
        }
      }
    }

    // 3) Aspecto: dropdown único (.aspect-ratio-menu-trigger + menuitemradio por token entero)
    //    o, sin dropdown, radios por ligadura o token (exactamente una).
    if (aspectRatio) {
      const r = await ensureRoot();
      if (!r.root) return failure(r.error, "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
      const triggers = visibleAll(SELECTORS.aspectMenuTrigger, r.root);
      if (triggers.length > 1) {
        return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio, triggers: triggers.length });
      }
      if (triggers.length === 1) {
        const trigger = triggers[0];
        if (!aspectTokenMatches(textWithoutIcons(trigger), aspectRatio)) {
          const openedMenu = await clickWithTrustedFallback(
            trigger, () => (visibleAll(SELECTORS.aspectMenuItemRadio).length > 0 ? true : null),
            { overlay: true, firstMs: 1400, secondMs: 2800 },
          );
          if (!openedMenu) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
          }
          const items = visibleAll(SELECTORS.aspectMenuItemRadio);
          const offered = items.map(textWithoutIcons);
          const hits = [];
          offered.forEach((text, i) => { if (aspectTokenMatches(text, aspectRatio)) hits.push(i); });
          if (hits.length === 0) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure(`ratio-no-encontrado:${aspectRatio}`, "aspecto", { superficie: surfaceKind, aspect: aspectRatio, opciones: offered });
          }
          if (hits.length > 1) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio, opciones: offered });
          }
          const item = items[hits[0]];
          await clickWithTrustedFallback(
            item, () => (visibleAll(SELECTORS.aspectMenuItemRadio).length === 0 ? true : null),
            { overlay: true, firstMs: 1400, secondMs: 2500 },
          );
          await humanSleep(200, 0.2);
          let shown = !!(await waitFor(() => {
            const root = liveRootSync();
            if (!root) return null;
            const ts = visibleAll(SELECTORS.aspectMenuTrigger, root);
            return ts.length === 1 && aspectTokenMatches(textWithoutIcons(ts[0]), aspectRatio) ? true : null;
          }, 1600, 120).catch(() => null));
          if (!shown && item.isConnected && isVisible(item)) {
            await trustedClickElement(item).catch(() => null);
            await humanSleep(250, 0.2);
            shown = !!(await waitFor(() => {
              const root = liveRootSync();
              if (!root) return null;
              const ts = visibleAll(SELECTORS.aspectMenuTrigger, root);
              return ts.length === 1 && aspectTokenMatches(textWithoutIcons(ts[0]), aspectRatio) ? true : null;
            }, 1800, 120).catch(() => null));
          }
          if (!shown) {
            await pressTrustedKey("Escape").catch(() => null);
            return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
          }
        }
      } else {
        const lig = aspectLigature(aspectRatio, { video });
        const aspectMatch = (el) => (lig && hasLigature(el, lig)) ||
          aspectTokenMatches(textWithoutIcons(el), aspectRatio);
        const ms = visibleAll(SELECTORS.settingsRadio, r.root).filter(aspectMatch);
        if (ms.length === 0) return failure(`ratio-no-encontrado:${aspectRatio}`, "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
        if (ms.length > 1) return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio, radios: ms.length });
        if (ms[0].getAttribute("aria-checked") !== "true") {
          const ok = await clickWithTrustedFallback(ms[0], radioConfirmed(aspectMatch), { overlay: true, firstMs: 1200, secondMs: 2600 });
          if (!ok) return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
        }
      }
    }

    // 4) Vídeo: duración (solo si el modelo/panel la ofrece de verdad) y resolución.
    const ctl = video ? videoControlsFor(model, LIVE.videoModelsWithOptions) : { duration: false, resolution: false };
    if (video && opts.duration) {
      const r = await ensureRoot();
      if (!r.root) return failure(r.error, "duracion", { superficie: surfaceKind });
      const sliders = visibleAll(SLIDER_SEL, r.root);
      const enforce = usesDurationSlider(model) || ctl.duration || sliders.length > 0;
      if (enforce) {
        const wantedLabel = durationLabelOf(opts.duration);
        if (usesDurationSlider(model) || sliders.length > 0) {
          if (sliders.length !== 1) {
            return failure(`${DURATION_NOT_APPLIED}:${wantedLabel}`, "duracion", {
              superficie: surfaceKind, duracion: wantedLabel, sliders: sliders.length,
            });
          }
          const res = await applySliderSetting(liveRootSync, sliders[0], opts.duration, { requireLabel: true });
          if (!res.ok) {
            return failure(`${DURATION_NOT_APPLIED}:${wantedLabel}`, "duracion", {
              superficie: surfaceKind, duracion: res.label, ...res.extra,
            });
          }
        } else {
          const durMatch = (el) => durationOptionMatches(el.innerText || el.textContent || "", opts.duration);
          const ms = visibleAll(SELECTORS.settingsRadio, r.root).filter(durMatch);
          if (ms.length !== 1) {
            return failure(`${DURATION_NOT_APPLIED}:${wantedLabel}`, "duracion", {
              superficie: surfaceKind, duracion: wantedLabel, coincidencias: ms.length,
            });
          }
          if (ms[0].getAttribute("aria-checked") !== "true") {
            const ok = await clickWithTrustedFallback(ms[0], radioConfirmed(durMatch), { overlay: true, firstMs: 1200, secondMs: 2600 });
            if (!ok) return failure(`${DURATION_NOT_APPLIED}:${wantedLabel}`, "duracion", { superficie: surfaceKind, duracion: wantedLabel });
          }
        }
      } else {
        notes.push("duracion-sin-control");
      }
    }
    if (video && opts.resolution && ctl.resolution) {
      const r = await ensureRoot();
      if (!r.root) return failure(r.error, "resolucion", { superficie: surfaceKind, resolution: opts.resolution });
      const resMatch = (el) => resolutionMatches(el.innerText || el.textContent || "", opts.resolution);
      const ms = visibleAll(SELECTORS.settingsRadio, r.root).filter(resMatch);
      if (ms.length !== 1) {
        return failure("resolucion-no-aplicada", "resolucion", {
          superficie: surfaceKind, resolution: opts.resolution, coincidencias: ms.length,
        });
      }
      if (ms[0].getAttribute("aria-checked") !== "true") {
        const ok = await clickWithTrustedFallback(ms[0], radioConfirmed(resMatch), { overlay: true, firstMs: 1200, secondMs: 2600 });
        if (!ok) return failure("resolucion-no-aplicada", "resolucion", { superficie: surfaceKind, resolution: opts.resolution });
      }
    }

    // 5) Cantidad x1: lee las etiquetas de radios visibles. Sin fila de cantidad se omite.
    {
      const r = await ensureRoot();
      if (!r.root) return failure(r.error, "cantidad", { superficie: surfaceKind });
      const readCountState = (root) => {
        const radios = visibleAll(SELECTORS.settingsRadio, root);
        return { radios, info: countOptionInfo(radios.map((el) => toggleLabel(normText(el))), 1) };
      };
      const st = readCountState(r.root);
      if (st.info.hasOptions) {
        if (st.info.hits.length === 0) {
          return failure("x1-no-encontrado", "cantidad", {
            superficie: surfaceKind, opciones: st.info.options.map((o) => o.text),
          });
        }
        if (st.info.hits.length > 1) {
          return failure("x1-no-aplicado", "cantidad", {
            superficie: surfaceKind, opciones: st.info.hits.map((o) => o.text),
          });
        }
        const target = st.radios[st.info.hits[0].index];
        if (target?.getAttribute("aria-checked") !== "true") {
          const confirmed = () => {
            const root = liveRootSync();
            if (!root) return null;
            const now = readCountState(root);
            if (now.info.hits.length !== 1) return null;
            return now.radios[now.info.hits[0].index]?.getAttribute("aria-checked") === "true" ? true : null;
          };
          const ok = await clickWithTrustedFallback(target, confirmed, { overlay: true, firstMs: 1200, secondMs: 2600 });
          if (!ok) return failure("x1-no-aplicado", "cantidad", { superficie: surfaceKind });
        }
      }
    }
    return { ok: true };
  }

  // === PANEL CLÁSICO =======================================================================
  // Orden imagen: modo → aspecto → modelo → x1.
  // Orden vídeo: modo → submodo → aspecto → modelo → resolución → duración → x1.
  async function applyLegacy({ opts, notes, surfaceKind }, mode) {
    const video = mode === "video";
    const model = opts.model;
    const aspectRatio = opts.aspectRatio;

    const toggles = () => visibleAll(SELECTORS.overlayToggleButtons);
    const byIcon = (icon) => toggles().find((b) => hasLigature(b, icon));
    const byLabel = (label) => toggles().find((b) => toggleLabel(b.innerText || "") === label);
    const ensureOpen = async () => {
      if (findSettingsSurface()) return { ok: true };
      const r = await openSettingsPane();
      if (!r.ok) return { error: r.error || "overlay-no-abrio" };
      if (!findSettingsSurface()) return { error: "overlay-no-abrio" };
      return { ok: true };
    };
    const ensureOn = async (find) => {
      const b = find();
      if (!b) return false;
      if (b.getAttribute("aria-checked") !== "true") {
        const confirmed = () => {
          const cur = find();
          return cur && cur.getAttribute("aria-checked") === "true" ? true : null;
        };
        const ok = await clickWithTrustedFallback(b, confirmed, { overlay: true, firstMs: 1200, secondMs: 2600 });
        if (!ok) return false;
      }
      return find()?.getAttribute("aria-checked") === "true";
    };

    // Modo Imagen/Vídeo: clic sintético → respaldo real; si Flow cierra el overlay al cambiar de
    // modo, se reabre y se vuelve a comprobar. Sin toggle, la etiqueta del botón decide.
    const modeState = (find) => {
      const cur = find();
      if (cur) return cur.getAttribute("aria-checked") === "true" ? "checked" : "unchecked";
      return toggles().length ? "missing" : "closed";
    };
    const waitMode = (find, ms) => waitFor(() => {
      const s = modeState(find);
      return s === "checked" || s === "closed" ? true : null;
    }, ms, 120).catch(() => null);
    const settleClosedMode = async (find) => {
      if (modeState(find) !== "closed") return { error: null };
      await humanSleep(300, 0.3);
      const rr = await ensureOpen();
      if (rr.error) return { error: rr.error };
      await waitFor(() => find() || null, LIVE.timings.overlayReadyMs, 150).catch(() => null);
      return { error: null };
    };
    const ensureMode = async (find, isVideo) => {
      const b = find();
      if (b && b.getAttribute("aria-checked") !== "true") {
        await humanClickOverlay(b);
        await waitMode(find, 1400);
        let st = await settleClosedMode(find);
        if (st.error) return { ok: false, error: st.error };
        const cur = find();
        if (cur && cur.getAttribute("aria-checked") !== "true") {
          await trustedClickElement(cur).catch(() => null);
          await waitMode(find, 1900);
          st = await settleClosedMode(find);
          if (st.error) return { ok: false, error: st.error };
        }
      }
      const cur = find();
      if (cur) return { ok: cur.getAttribute("aria-checked") === "true", error: null };
      return { ok: modeShownInLabel(settingsLabelText(), { video: isVideo, marker: LIVE.imageModelMarker }), error: null };
    };
    const missingModeFailure = (find, isVideo, paso, extra = {}) => {
      const label = settingsLabelText();
      const agent = looksLikeAgentMode({ hasModeToggle: !!find(), settingsLabel: label });
      const code = modeMissingError({ looksAgent: agent, chipFound: !!findAgentChip() }) ||
        (isVideo ? "modo-video-no-aplicado" : "modo-imagen-no-aplicado");
      return failure(code, paso, { superficie: surfaceKind, etiqueta: label, ...extra });
    };

    // Modelo (clásico): candidatos mat-mdc-menu-trigger dentro del panel vivo (sin leer el texto
    // de un picker oculto). Ausente = se omite; oculto = MODEL_PICKER_HIDDEN.
    const legacyModelTriggerCandidates = () => {
      const surf = findSettingsSurface();
      const root = surf?.root || null;
      const inOverlay = root && root !== document.body && root.closest?.(".cdk-overlay-container");
      const all = inOverlay
        ? [...root.querySelectorAll(LEGACY_TRIGGER_SEL)]
        : [...document.querySelectorAll(`.cdk-overlay-container ${LEGACY_TRIGGER_SEL}`)];
      return all.filter((b) => !b.matches?.(SELECTORS.aspectMenuTrigger));
    };
    const selectLegacyModel = async () => {
      if (!model) return { ok: true };
      const r = await ensureOpen();
      if (r.error) return failure(r.error, "modelo", { superficie: surfaceKind, modelo: model });
      const cands = legacyModelTriggerCandidates();
      if (cands.length === 0) {
        notes.push("modelo-sin-selector");
        return { ok: true };
      }
      const vis = cands.filter(isVisible);
      if (vis.length === 0) {
        return failure(MODEL_PICKER_HIDDEN, "modelo", { superficie: surfaceKind, modelo: model, candidatos: cands.length });
      }
      if (vis.length > 1) {
        return failure("modelo-no-aplicado", "modelo", { superficie: surfaceKind, modelo: model, visibles: vis.length });
      }
      const picker = vis[0];
      if (modelMatches(picker.innerText || picker.textContent || "", model)) return { ok: true };
      const openedMenu = await clickWithTrustedFallback(
        picker, () => (visibleMenuItems().length > 0 ? true : null),
        { overlay: true, firstMs: 1400, secondMs: 2800 },
      );
      if (!openedMenu) {
        await pressTrustedKey("Escape").catch(() => null);
        return failure(`modelo-menu-no-abre:${model}`, "modelo", { superficie: surfaceKind, modelo: model });
      }
      const items = visibleMenuItems();
      const offered = items.map(normText);
      const hits = modelMenuHits(offered, model);
      if (hits.length === 0) {
        await pressTrustedKey("Escape").catch(() => null);
        return failure(`${MODEL_UNAVAILABLE}:${model}`, "modelo", { superficie: surfaceKind, modelo: model, opciones: offered });
      }
      if (hits.length > 1) {
        await pressTrustedKey("Escape").catch(() => null);
        return failure(`${MODEL_AMBIGUOUS}:${model}`, "modelo", {
          superficie: surfaceKind, modelo: model, opciones: hits.map((i) => offered[i]), ofrecidas: offered,
        });
      }
      const item = items[hits[0]];
      await clickWithTrustedFallback(
        item, () => (visibleMenuItems().length === 0 ? true : null),
        { overlay: true, firstMs: 1500, secondMs: 2800 },
      );
      await humanSleep(250, 0.2);
      const reopened = await ensureOpen();
      let applied = false;
      if (!reopened.error) {
        applied = !!(await waitFor(() => {
          const vs = legacyModelTriggerCandidates().filter(isVisible);
          return vs.length === 1 && modelMatches(vs[0].innerText || vs[0].textContent || "", model) ? true : null;
        }, 2200, 130).catch(() => null));
      }
      if (!applied) {
        await pressTrustedKey("Escape").catch(() => null);
        return failure("modelo-no-aplicado", "modelo", { superficie: surfaceKind, modelo: model, ofrecidas: offered });
      }
      return { ok: true };
    };

    // --- 1) Modo + submodo ----------------------------------------------------------------
    let r = await ensureOpen();
    if (r.error) return failure(r.error, "modo", { superficie: surfaceKind });
    if (!video) {
      const findImg = () => byIcon(MODE_ICONS.image);
      const res = await ensureMode(findImg, false);
      if (res.error) return failure(res.error, "modo", { superficie: surfaceKind });
      if (!res.ok) return missingModeFailure(findImg, false, "modo");
    } else {
      const findVid = () => byIcon(MODE_ICONS.video);
      const res = await ensureMode(findVid, true);
      if (res.error) return failure(res.error, "modo", { superficie: surfaceKind });
      if (!res.ok) return missingModeFailure(findVid, true, "modo");
      if (!findVid()) notes.push("modo-sin-selector");
      r = await ensureOpen();
      if (r.error) return failure(r.error, "submodo", { superficie: surfaceKind });
      if (opts.subMode === "frames") {
        if (!(await ensureOn(() => byIcon(MODE_ICONS.frames)))) {
          return failure(FRAMES_MODE_FAILED, "submodo", { superficie: surfaceKind });
        }
      } else if (!(await ensureOn(() => byIcon(MODE_ICONS.ingredients)))) {
        return failure("submodo-no-aplicado", "submodo", { superficie: surfaceKind });
      }
    }

    // --- 2) Aspecto (imagen) --------------------------------------------------------------
    if (!video) {
      if (aspectRatio) {
        r = await ensureOpen();
        if (r.error) return failure(r.error, "aspecto", { superficie: surfaceKind });
        const findAspect = () => toggles().filter((b) => ratioMatches(b.innerText || "", aspectRatio));
        const ms = findAspect();
        if (ms.length === 0) return failure(`ratio-no-encontrado:${aspectRatio}`, "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
        if (ms.length > 1) return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio, coincidencias: ms.length });
        if (ms[0].getAttribute("aria-checked") !== "true") {
          const ok = await clickWithTrustedFallback(ms[0], () => {
            const cur = findAspect();
            return cur.length === 1 && cur[0].getAttribute("aria-checked") === "true" ? true : null;
          }, { overlay: true, firstMs: 1200, secondMs: 2600 });
          if (!ok) return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
        }
      }
    }

    // --- 3) Modelo ------------------------------------------------------------------------
    const modelRes = await selectLegacyModel();
    if (!modelRes.ok) return modelRes;

    // --- 4) Vídeo: aspecto, resolución, duración ------------------------------------------
    const ctl = video ? videoControlsFor(model, LIVE.videoModelsWithOptions) : { duration: false, resolution: false };
    if (video) {
      if (aspectRatio) {
        r = await ensureOpen();
        if (r.error) return failure(r.error, "aspecto", { superficie: surfaceKind });
        const findAspect = () => toggles().filter((b) => ratioMatches(b.innerText || "", aspectRatio));
        const ms = findAspect();
        if (ms.length === 0) return failure(`ratio-no-encontrado:${aspectRatio}`, "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
        if (ms.length > 1) return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio, coincidencias: ms.length });
        if (ms[0].getAttribute("aria-checked") !== "true") {
          const ok = await clickWithTrustedFallback(ms[0], () => {
            const cur = findAspect();
            return cur.length === 1 && cur[0].getAttribute("aria-checked") === "true" ? true : null;
          }, { overlay: true, firstMs: 1200, secondMs: 2600 });
          if (!ok) return failure("ratio-no-aplicado", "aspecto", { superficie: surfaceKind, aspect: aspectRatio });
        }
      }
      if (ctl.resolution && opts.resolution) {
        r = await ensureOpen();
        if (r.error) return failure(r.error, "resolucion", { superficie: surfaceKind, resolution: opts.resolution });
        const findResolution = () => toggles().filter((b) => toggleLabel(b.innerText || "") === opts.resolution);
        const ms = findResolution();
        if (ms.length !== 1) {
          return failure("resolucion-no-aplicada", "resolucion", {
            superficie: surfaceKind, resolution: opts.resolution, coincidencias: ms.length,
          });
        }
        if (ms[0].getAttribute("aria-checked") !== "true") {
          const ok = await clickWithTrustedFallback(ms[0], () => {
            const cur = findResolution();
            return cur.length === 1 && cur[0].getAttribute("aria-checked") === "true" ? true : null;
          }, { overlay: true, firstMs: 1200, secondMs: 2600 });
          if (!ok) return failure("resolucion-no-aplicada", "resolucion", { superficie: surfaceKind, resolution: opts.resolution });
        }
      }
      if (opts.duration) {
        r = await ensureOpen();
        if (r.error) return failure(r.error, "duracion", { superficie: surfaceKind });
        const getLegacyRoot = () => findSettingsSurface()?.root || document;
        const sliders = visibleAll(SLIDER_SEL, getLegacyRoot());
        const sliderModel = usesDurationSlider(model);
        const enforce = sliderModel || ctl.duration || sliders.length > 0;
        if (enforce) {
          const failDur = (extra = {}) => failure(`${DURATION_NOT_APPLIED}:${opts.duration}`, "duracion", {
            superficie: surfaceKind, duracion: opts.duration, ...extra,
          });
          if (sliderModel || sliders.length > 0) {
            if (sliders.length !== 1) return failDur({ motivo: "slider-ambiguo", sliders: sliders.length });
            const targetLabel = sliderModel ? coerceDuration(opts.duration, model) : durationLabelOf(opts.duration);
            const res = await applySliderSetting(getLegacyRoot, sliders[0], targetLabel, { requireLabel: false });
            if (!res.ok) return failDur({ etiqueta: res.label, ...res.extra });
          } else {
            const findDur = () => toggles().filter((b) => durationOptionMatches(b.innerText || "", opts.duration));
            const ms = findDur();
            if (ms.length !== 1) return failDur({ coincidencias: ms.length });
            if (ms[0].getAttribute("aria-checked") !== "true") {
              const ok = await clickWithTrustedFallback(ms[0], () => {
                const cur = findDur();
                return cur.length === 1 && cur[0].getAttribute("aria-checked") === "true" ? true : null;
              }, { overlay: true, firstMs: 1200, secondMs: 2600 });
              if (!ok) return failDur();
            }
          }
        } else {
          notes.push("duracion-sin-control");
        }
      }
    }

    // --- 5) Cantidad x1 -------------------------------------------------------------------
    r = await ensureOpen();
    if (r.error) return failure(r.error, "cantidad", { superficie: surfaceKind });
    const readCountState = () => {
      const ts = toggles();
      return { toggles: ts, info: countOptionInfo(ts.map((b) => toggleLabel(b.innerText || "")), 1) };
    };
    const st = readCountState();
    if (st.info.hasOptions) {
      if (st.info.hits.length === 0) {
        return failure("x1-no-encontrado", "cantidad", {
          superficie: surfaceKind, opciones: st.info.options.map((o) => o.text),
        });
      }
      if (st.info.hits.length > 1) {
        return failure("x1-no-aplicado", "cantidad", {
          superficie: surfaceKind, opciones: st.info.hits.map((o) => o.text),
        });
      }
      const target = st.toggles[st.info.hits[0].index];
      if (target?.getAttribute("aria-checked") !== "true") {
        const confirmed = () => {
          const now = readCountState();
          if (!now.info.hasOptions || now.info.hits.length !== 1) return null;
          return now.toggles[now.info.hits[0].index]?.getAttribute("aria-checked") === "true" ? true : null;
        };
        const ok = await clickWithTrustedFallback(target, confirmed, { overlay: true, firstMs: 1200, secondMs: 2600 });
        if (!ok) return failure("x1-no-aplicado", "cantidad", { superficie: surfaceKind });
      }
    }
    return { ok: true };
  }

  return { ensureGenerationSettings, ensureVideoSettings, applySliderSetting };
}
