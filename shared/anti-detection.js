// ==========================================================================
// FlowForge — Anti-Detection & Human-Like Behavior Module (v2.0)
// ==========================================================================
// Implementa comportamientos humanos REALISTAS para evitar detección por Google Flow:
// - Movimientos de ratón con curvas de Bézier, aceleración/desaceleración natural (Ley de Fitts)
// - Delays con distribuciones log-normal y gamma (tiempos de reacción humanos reales)
// - Jitter gaussiano en coordenadas + micro-correcciones (temblor fisiológico)
// - Simulación de typing real via CDP (keystrokes con delays variables, typos, correcciones)
// - Patrones de lectura, scroll, hover, exploración natural
// - Rotación de user-agent, headers, fingerprinting protection
// - Keep-alive de sesión con patrones de idle realistas
// ==========================================================================

/**
 * Distribución log-normal para delays de reacción humana
 * Basada en estudios de psicología cognitiva (tiempos de reacción simples)
 */
export async function humanDelay(baseMs, variance = 0.3) {
  // Log-normal: la mayoría cerca del base, cola larga hacia valores altos
  const sigma = Math.sqrt(Math.log(1 + variance * variance));
  const mu = Math.log(baseMs) - 0.5 * sigma * sigma;
  const u = Math.random();
  const z = Math.sqrt(2) * erfinv(2 * u - 1);
  const delay = Math.exp(mu + sigma * z);
  // Clamp razonable: 30ms - 8x base (nunca instantáneo, nunca eterno)
  const clamped = Math.max(30, Math.min(delay, baseMs * 8));
  await new Promise(r => setTimeout(r, clamped));
}

/** Distribución gamma para delays de "lectura/pensamiento" (más asimétrica) */
export async function humanThinkingDelay(baseMs, shape = 2) {
  // Gamma con shape > 1 = más pico, más realista para "leer y decidir"
  let sum = 0;
  for (let i = 0; i < shape; i++) {
    sum += -Math.log(Math.random());
  }
  const delay = (baseMs / shape) * sum;
  const clamped = Math.max(50, Math.min(delay, baseMs * 5));
  await new Promise(r => setTimeout(r, clamped));
}

/** Inverse error function approximation (alta precisión) */
function erfinv(x) {
  const a = 0.147;
  const sign = x >= 0 ? 1 : -1;
  const ln = Math.log(1 - x * x);
  const part1 = (2 / (Math.PI * a)) + (ln / 2);
  const part2 = Math.sqrt(part1 * part1 - ln / a);
  return sign * Math.sqrt(Math.sqrt(part2 * part2 - part1) - part2);
}

/**
 * Ruido gaussiano (Box-Muller) para temblor fisiológico
 * media=0, stddev configurable
 */
export function gaussianNoise(stddev = 1) {
  const u1 = Math.random();
  const u2 = Math.random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * stddev;
}

/**
 * Genera una curva de Bézier cúbica con perfil de velocidad humano (Ley de Fitts)
 * - Aceleración suave → velocidad máxima → desaceleración suave
 * - Overshoot microscópico + corrección final (comportamiento motor real)
 * - Temblor fisiológico (8-12Hz) durante todo el movimiento
 */
export function generateBezierPath(start, end, steps = 20) {
  const points = [];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  
  // Ley de Fitts: tiempo ∝ log2(distancia/ancho + 1)
  // Ajustar steps basado en distancia (movimientos largos = más puntos)
  const adaptiveSteps = Math.max(15, Math.min(35, Math.floor(steps * (1 + distance / 800))));
  
  // Puntos de control con variación natural (no simétricos)
  // cp1: fase de aceleración, cp2: fase de desaceleración
  const angle = Math.atan2(dy, dx);
  const perpAngle = angle + Math.PI / 2;
  
  // Curvatura natural (los humanos no van en línea recta perfecta)
  const curvature = (Math.random() - 0.5) * 0.3 * distance * 0.15;
  
  const cp1 = {
    x: start.x + dx * (0.25 + (Math.random() - 0.5) * 0.2) + Math.cos(perpAngle) * curvature * 0.5,
    y: start.y + dy * (0.15 + (Math.random() - 0.5) * 0.2) + Math.sin(perpAngle) * curvature * 0.5
  };
  const cp2 = {
    x: start.x + dx * (0.75 + (Math.random() - 0.5) * 0.2) + Math.cos(perpAngle) * curvature * 0.3,
    y: start.y + dy * (0.85 + (Math.random() - 0.5) * 0.2) + Math.sin(perpAngle) * curvature * 0.3
  };

  // Perfil de velocidad: ease-in-out con micro-variaciones
  for (let i = 0; i <= adaptiveSteps; i++) {
    const t = i / adaptiveSteps;
    const mt = 1 - t;
    
    // Bézier cúbica
    let x = mt * mt * mt * start.x +
            3 * mt * mt * t * cp1.x +
            3 * mt * t * t * cp2.x +
            t * t * t * end.x;
    let y = mt * mt * mt * start.y +
            3 * mt * mt * t * cp1.y +
            3 * mt * t * t * cp2.y +
            t * t * t * end.y;

    // Temblor fisiológico (8-12 Hz, amplitud 0.3-0.8px)
    const tremorFreq = 8 + Math.random() * 4;
    const tremorAmp = 0.3 + Math.random() * 0.5;
    const tremor = Math.sin(t * tremorFreq * Math.PI * 2) * tremorAmp;
    
    // Micro-jitter gaussiano adicional
    const jitter = gaussianNoise(0.4);
    
    // Overshoot microscópico cerca del final (corrección final)
    let overshoot = 0;
    if (t > 0.92) {
      const ot = (t - 0.92) / 0.08; // 0 a 1 en los últimos 8%
      overshoot = Math.sin(ot * Math.PI) * (0.5 + Math.random() * 0.5) * (1 - ot);
    }

    points.push({
      x: Math.round(x + Math.cos(perpAngle) * (tremor + jitter + overshoot)),
      y: Math.round(y + Math.sin(perpAngle) * (tremor + jitter + overshoot))
    });
  }
  
  // Añadir 1-3 puntos de "estabilización" final (micro-correcciones)
  const stabilizationPoints = 1 + Math.floor(Math.random() * 3);
  for (let i = 1; i <= stabilizationPoints; i++) {
    points.push({
      x: Math.round(end.x + gaussianNoise(0.3)),
      y: Math.round(end.y + gaussianNoise(0.3))
    });
  }
  
  return points;
}

/**
 * Ejecuta movimiento de ratón humano via CDP con timing realista
 */
export async function humanMouseMove(tabId, start, end, sendCDP) {
  const path = generateBezierPath(start, end);
  const totalTime = path.length * (3 + Math.random() * 4); // ~3-7ms por punto
  const interval = totalTime / path.length;
  
  for (const point of path) {
    await sendCDP("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: point.x,
      y: point.y,
      buttons: 0
    });
    // Intervalo variable (simula variabilidad en control motor)
    await new Promise(r => setTimeout(r, interval * (0.7 + Math.random() * 0.6)));
  }
}

/**
 * Clic humano COMPLETO y realista:
 * 1. Movimiento hacia target (Bézier + Fitts)
 * 2. Pre-click pause (lectura/confirmación visual) - 80-250ms
 * 3. Mouse down
 * 4. Hold time (presión) - 40-180ms log-normal
 * 5. Mouse up
 * 6. Post-click pause (procesamiento resultado) - 50-200ms
 * 7. Micro-movimientos post-click (verificación visual)
 */
export async function humanClick(tabId, target, sendCDP, currentPos = { x: 400, y: 300 }) {
  // 1. Movimiento natural hacia el target
  await humanMouseMove(tabId, currentPos, target, sendCDP);
  
  // 2. Pre-click pause: "lectura visual" antes de clickear
  // Distribución bimodal: click rápido (30%) vs deliberado (70%)
  const isDeliberate = Math.random() < 0.7;
  await humanDelay(isDeliberate ? 150 : 60, isDeliberate ? 0.4 : 0.3);
  
  // 3. Mouse down con micro-jitter en el momento exacto
  const downJitter = { x: gaussianNoise(0.5), y: gaussianNoise(0.5) };
  await sendCDP("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: Math.round(target.x + downJitter.x),
    y: Math.round(target.y + downJitter.y),
    button: "left",
    buttons: 1,
    clickCount: 1
  });
  
  // 4. Hold time: presión realista (no instantáneo)
  await humanDelay(80, 0.5);
  
  // 5. Mouse up con micro-jitter independiente
  const upJitter = { x: gaussianNoise(0.5), y: gaussianNoise(0.5) };
  await sendCDP("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: Math.round(target.x + upJitter.x),
    y: Math.round(target.y + upJitter.y),
    button: "left",
    buttons: 0,
    clickCount: 1
  });
  
  // 6. Post-click pause: "esperar feedback visual"
  await humanDelay(isDeliberate ? 120 : 60, 0.35);
  
  // 7. Micro-movimientos post-click (verificación visual natural)
  // 30% probabilidad de hacer 1-2 micro-movimientos
  if (Math.random() < 0.3) {
    for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) {
      await sendCDP("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: Math.round(target.x + gaussianNoise(1.5)),
        y: Math.round(target.y + gaussianNoise(1.5)),
        buttons: 0
      });
      await humanDelay(40, 0.3);
    }
  }
  
  return { x: target.x, y: target.y };
}

/**
 * Double-click humano (para selección de texto, etc.)
 */
export async function humanDoubleClick(tabId, target, sendCDP, currentPos) {
  // Primer click
  await humanClick(tabId, target, sendCDP, currentPos);
  // Intervalo entre clicks (100-200ms)
  await humanDelay(140, 0.3);
  // Segundo click (más rápido, menos deliberado)
  await humanClick(tabId, target, sendCDP, { x: target.x, y: target.y });
}

/**
 * Hover humano: movimiento → pausa lectura → micro-ajustes
 */
export async function humanHover(tabId, target, sendCDP, currentPos = { x: 400, y: 300 }) {
  await humanMouseMove(tabId, currentPos, target, sendCDP);
  // Pausa de "lectura/inspección" (200-1000ms)
  await humanThinkingDelay(500, 2);
  // Micro-movimientos de "ajuste fino" (temblor de mantenimento)
  for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) {
    await sendCDP("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: Math.round(target.x + gaussianNoise(1)),
      y: Math.round(target.y + gaussianNoise(1)),
      buttons: 0
    });
    await humanDelay(60, 0.3);
  }
  return { x: target.x, y: target.y };
}

/**
 * Scroll humano suave con aceleración/desaceleración
 */
export async function humanScroll(tabId, sendCDP, direction = "down", amount = 300) {
  const steps = 10 + Math.floor(Math.random() * 8);
  const delta = direction === "down" ? amount / steps : -amount / steps;
  
  // Posición aleatoria del ratón durante scroll
  const baseX = 300 + Math.random() * 400;
  const baseY = 200 + Math.random() * 400;
  
  for (let i = 0; i < steps; i++) {
    // Perfil de velocidad: empezar lento, acelerar, terminar suave
    const progress = i / steps;
    const easeFactor = 1 - Math.cos(progress * Math.PI) / 2; // ease-in-out
    const stepDelta = delta * (0.5 + easeFactor) * (0.8 + Math.random() * 0.4);
    
    await sendCDP("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: baseX + gaussianNoise(5),
      y: baseY + gaussianNoise(5),
      deltaX: 0,
      deltaY: stepDelta,
      pointerType: "mouse"
    });
    await humanDelay(25, 0.3);
  }
}

/**
 * Typing HUMANO REAL via CDP (Input.insertText + key events)
 * - Delays entre keystrokes con distribución log-normal
 * - Pausas en límites de palabra y puntuación
 * - Typos ocasionales + corrección con backspace
 * - Velocidad variable (ráfagas + pausas)
 */
export async function humanType(tabId, text, sendCDP, options = {}) {
  const {
    wpm = 45 + Math.random() * 25,        // 45-70 WPM (variable por sesión)
    typoRate = 0.015,                     // 1.5% typo rate
    correctionDelay = 150,                // delay antes de corregir
    burstiness = 0.3                      // variabilidad en velocidad
  } = options;
  
  // Convertir WPM a ms por caracter (promedio 5 chars/palabra)
  const baseCharMs = 60000 / (wpm * 5); // ~160-260ms por char
  
  // El foco lo pone quien llama (el editor de Flow ya está enfocado antes de
  // pedir TRUSTED_TEXT). No se hace clic aquí: un clic fijo (100,100) podía
  // enfocar otro control y escribir el prompt en el sitio equivocado.
  await humanDelay(50, 0.2);
  
  // Recorrer por code points: los emojis y caracteres fuera del BMP no se parten.
  let index = 0;
  for (const char of String(text ?? "")) {
    const isWordBoundary = index > 0 && /\s/.test(char);
    const isPunctuation = /[.,;:!?]/.test(char);
    const isNewline = char === '\n';
    index++;
    
    // Pausa extra en límites de palabra/puntuación
    if (isWordBoundary) await humanDelay(baseCharMs * 1.8, 0.4);
    if (isPunctuation) await humanDelay(baseCharMs * 2.5, 0.5);
    if (isNewline) await humanThinkingDelay(300, 2);
    
    // Simular typo ocasional
    let charToType = char;
    const makeTypo = Math.random() < typoRate && !isWordBoundary && !isPunctuation && !isNewline;
    
    if (makeTypo) {
      // Typo: tecla adyacente en QWERTY
      const typoMap = {
        'a': 's', 's': 'a', 'd': 'f', 'f': 'd', 'g': 'h', 'h': 'g',
        'j': 'k', 'k': 'j', 'l': ';', 'q': 'w', 'w': 'q', 'e': 'r',
        'r': 'e', 't': 'y', 'y': 't', 'u': 'i', 'i': 'u', 'o': 'p',
        'p': 'o', 'z': 'x', 'x': 'z', 'c': 'v', 'v': 'c', 'b': 'n',
        'n': 'b', 'm': ','
      };
      charToType = typoMap[char.toLowerCase()] || char;
      // Mantener mayúscula si la original la tenía
      if (char === char.toUpperCase()) charToType = charToType.toUpperCase();
    }
    
    // Enviar keystroke via CDP
    await sendCDP("Input.insertText", { text: charToType });
    
    // Delay entre keystrokes (log-normal con burstiness)
    const charDelay = baseCharMs * (0.6 + Math.random() * 0.8) * (1 + (Math.random() - 0.5) * burstiness * 2);
    await humanDelay(charDelay, 0.35);
    
    // Si hubo typo, corregir con backspace
    if (makeTypo) {
      await humanDelay(correctionDelay * (0.7 + Math.random() * 0.6), 0.3);
      await sendCDP("Input.dispatchKeyEvent", {
        type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8
      });
      await sendCDP("Input.dispatchKeyEvent", {
        type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8
      });
      await humanDelay(60, 0.3);
      // Re-escribir char correcto
      await sendCDP("Input.insertText", { text: char });
      await humanDelay(charDelay * 1.2, 0.3);
    }
    
    // Micro-pausa aleatoria ocasional (distracción, parpadeo)
    if (Math.random() < 0.02) {
      await humanThinkingDelay(200 + Math.random() * 400, 2);
    }
  }
  
  // Pausa final post-typing
  await humanDelay(80, 0.3);
}

/**
 * Simula selección de texto (click+drag) - útil para reemplazar contenido
 */
export async function humanSelectAll(tabId, sendCDP, elementRect) {
  const centerX = elementRect.x + elementRect.width / 2;
  const centerY = elementRect.y + elementRect.height / 2;
  
  // Click en centro
  await humanClick(tabId, { x: centerX, y: centerY }, sendCDP);
  await humanDelay(60, 0.3);
  
  // Ctrl+A via CDP
  await sendCDP("Input.dispatchKeyEvent", {
    type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 // Ctrl
  });
  await sendCDP("Input.dispatchKeyEvent", {
    type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2
  });
  await humanDelay(40, 0.2);
}

/**
 * Añade jitter a coordenadas (radio gaussiano)
 */
export function addJitter(x, y, radius = 3) {
  const angle = Math.random() * Math.PI * 2;
  // Distribución radial gaussiana (más denso en centro)
  const distance = Math.abs(gaussianNoise(radius / 2));
  const clampedDistance = Math.min(distance, radius);
  return {
    x: x + Math.cos(angle) * clampedDistance,
    y: y + Math.sin(angle) * clampedDistance
  };
}

/**
 * Genera headers HTTP realistas con rotación de User-Agent
 */
export function getRealisticHeaders() {
  const chromeVersions = ["120.0.0.0", "119.0.0.0", "118.0.0.0", "117.0.0.0", "116.0.0.0"];
  const version = chromeVersions[Math.floor(Math.random() * chromeVersions.length)];
  const majorVersion = version.split('.')[0];
  const platforms = [
    { ua: "Windows NT 10.0; Win64; x64", platform: "Windows", weight: 0.65 },
    { ua: "Macintosh; Intel Mac OS X 10_15_7", platform: "macOS", weight: 0.25 },
    { ua: "X11; Linux x86_64", platform: "Linux", weight: 0.10 }
  ];
  
  // Selección ponderada
  let rand = Math.random();
  let platform = platforms[0];
  for (const p of platforms) {
    if (rand < p.weight) { platform = p; break; }
    rand -= p.weight;
  }
  
  return {
    "User-Agent": `Mozilla/5.0 (${platform.ua}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8,en-US;q=0.7",
    "Accept-Encoding": "gzip, deflate, br, zstd",
    "Sec-Ch-Ua": `"Not_A Brand";v="8", "Chromium";v="${majorVersion}", "Google Chrome";v="${majorVersion}"`,
    "Sec-Ch-Ua-Mobile": "?0",
    "Sec-Ch-Ua-Platform": `"${platform.platform}"`,
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1",
    "Cache-Control": "max-age=0"
  };
}

/**
 * Keep-alive de sesión con patrones de idle REALISTAS
 * - Micro-movimientos periódicos (simula usuario leyendo/pensando)
 * - Scroll ocasional
 * - Cambios de foco de ventana simulados
 * - Intervalos variables (no periódico exacto)
 */
export function startSessionKeepAlive(tabId, sendCDP, baseIntervalMs = 30000) {
  let isActive = true;
  let lastActivity = Date.now();
  let mousePos = { x: 400 + Math.random() * 400, y: 300 + Math.random() * 300 };
  
  const timer = setInterval(async () => {
    if (!isActive) return;
    
    try {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab || tab.discarded) { 
        clearInterval(timer); 
        return; 
      }
      
      const now = Date.now();
      const timeSinceActivity = now - lastActivity;
      
      // Patrones de comportamiento basados en tiempo de inactividad
      if (timeSinceActivity > 120000) { // > 2 min: usuario "leyendo largamente"
        // Micro-movimiento lento de "re-posicionamiento"
        mousePos.x += gaussianNoise(3);
        mousePos.y += gaussianNoise(3);
        mousePos.x = Math.max(100, Math.min(1200, mousePos.x));
        mousePos.y = Math.max(100, Math.min(800, mousePos.y));
        
        await sendCDP("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: Math.round(mousePos.x),
          y: Math.round(mousePos.y),
          buttons: 0
        });
        
        // 10% probabilidad de scroll lento
        if (Math.random() < 0.1) {
          await humanScroll(tabId, sendCDP, Math.random() < 0.5 ? "down" : "up", 100 + Math.random() * 200);
        }
      } else if (timeSinceActivity > 30000) { // > 30 seg: usuario "pensando"
        // Micro-temblor de mantenimento
        await sendCDP("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: Math.round(mousePos.x + gaussianNoise(0.5)),
          y: Math.round(mousePos.y + gaussianNoise(0.5)),
          buttons: 0
        });
      }
      
      // Intervalo variable (Poisson process approximation)
      const nextInterval = baseIntervalMs * (0.5 + Math.random()) + Math.random() * 15000;
      
    } catch (e) {
      clearInterval(timer);
    }
  }, baseIntervalMs + Math.random() * 15000);
  
  // Exponer para actualizar última actividad
  const updateActivity = () => { lastActivity = Date.now(); };
  
  return { 
    stop: () => { isActive = false; clearInterval(timer); },
    updateActivity
  };
}

/**
 * Simula navegación natural entre elementos (tab, click, hover)
 */
export async function humanNavigate(tabId, sendCDP, actions) {
  // actions: array de { type: 'click'|'hover'|'type'|'scroll', target?, text?, coords? }
  for (const action of actions) {
    switch (action.type) {
      case 'click':
        if (action.coords) {
          await humanClick(tabId, action.coords, sendCDP);
        }
        break;
      case 'hover':
        if (action.coords) {
          await humanHover(tabId, action.coords, sendCDP);
        }
        break;
      case 'type':
        if (action.text) {
          await humanType(tabId, action.text, sendCDP);
        }
        break;
      case 'scroll':
        await humanScroll(tabId, sendCDP, action.direction, action.amount);
        break;
      case 'pause':
        await humanThinkingDelay(action.ms || 500, 2);
        break;
    }
    // Pausa entre acciones (100-500ms)
    await humanDelay(150, 0.4);
  }
}

/**
 * Protección contra fingerprinting (para inyectar via CDP en nueva página)
 * Versión mejorada con más vectores
 */
export const antiFingerprintScript = `
(() => {
  // ===== Canvas Fingerprinting =====
  const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function(type, quality) {
    const ctx = this.getContext('2d');
    if (ctx && this.width > 0 && this.height > 0) {
      const imageData = ctx.getImageData(0, 0, this.width, this.height);
      const data = imageData.data;
      // Ruido determinístico pero único por sesión (seed basado en timestamp)
      const seed = Date.now() % 10000;
      let rng = seed;
      for (let i = 0; i < data.length; i += 4) {
        rng = (rng * 1664525 + 1013904223) % 4294967296;
        const noise = (rng / 4294967296 - 0.5) * 1.5; // ±0.75
        data[i] = Math.min(255, Math.max(0, data[i] + noise));
        data[i+1] = Math.min(255, Math.max(0, data[i+1] + noise));
        data[i+2] = Math.min(255, Math.max(0, data[i+2] + noise));
      }
      ctx.putImageData(imageData, 0, 0);
    }
    return originalToDataURL.call(this, type, quality);
  };

  // ===== WebGL Fingerprinting =====
  const getParameter = WebGLRenderingContext.prototype.getParameter;
  WebGLRenderingContext.prototype.getParameter = function(param) {
    const result = getParameter.call(this, param);
    // Parámetros que revelan hardware específico
    const protectedParams = [
      37445, // MAX_TEXTURE_SIZE
      37446, // MAX_CUBE_MAP_TEXTURE_SIZE
      34024, // MAX_VERTEX_ATTRIBS
      34076, // MAX_VERTEX_UNIFORM_VECTORS
      36347, // MAX_FRAGMENT_UNIFORM_VECTORS
      34075, // MAX_VARYING_VECTORS
      7936,  // VENDOR (strings)
      7937,  // RENDERER
      35724  // VERSION
    ];
    if (protectedParams.includes(param)) {
      if (typeof result === 'number') {
        // Variación pequeña pero determinística
        const variation = Math.floor(Math.sin(param * 0.1) * 3);
        return result + variation;
      }
      if (typeof result === 'string') {
        // Ofuscar vendor/renderer
        return result.replace(/NVIDIA|AMD|Intel|Apple|Mesa/gi, 'Generic');
      }
    }
    return result;
  };

  // ===== Battery API =====
  // Se deja la API nativa: un objeto falso sin addEventListener delata el entorno.

  // ===== Hardware =====
  // No se falsean hardwareConcurrency/deviceMemory: valores aleatorios distintos en cada
  // carga son una señal de automatización y pueden no coincidir con el equipo real.

  // ===== Screen Resolution/Color Depth =====
  // No modificar screen.* directamente (rompe layout), pero podemos ofuscar
  // media queries si se acceden programáticamente

  // ===== WebRTC IP Leak Prevention =====
  // Nota: esto requiere configuración de Chrome, no JS

  // ===== AudioContext Fingerprinting =====
  const AudioCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (AudioCtor?.prototype) {
    const originalCreateOscillator = AudioCtor.prototype.createOscillator;
    AudioCtor.prototype.createOscillator = function() {
      const osc = originalCreateOscillator.call(this);
      const originalStart = osc.start;
      osc.start = function(when) {
        if (osc.frequency && osc.frequency.value) {
          osc.frequency.value *= 1 + (Math.random() - 0.5) * 0.0001;
        }
        return originalStart.call(this, when);
      };
      return osc;
    };
  }

  // ===== Permissions API =====
  // Se deja la implementación nativa: devolver objetos planos rompe addEventListener.

  console.log('[FlowForge] Anti-fingerprinting inyectado');
})();
`;

/**
 * Configuración de comportamiento humano por defecto (tuneable)
 */
export const HUMAN_DEFAULTS = {
  // Delays base (ms)
  clickDelay: 120,
  hoverDelay: 500,
  scrollDelay: 30,
  typeDelay: 180,
  thinkingDelay: 500,

  // Varianza (0-1)
  clickVariance: 0.45,
  hoverVariance: 0.5,
  scrollVariance: 0.3,
  typeVariance: 0.4,
  thinkingVariance: 0.5,

  // Movimiento
  bezierSteps: { min: 15, max: 35 },
  jitterRadius: 3,
  tremorAmplitude: { min: 0.3, max: 0.8 },
  tremorFrequency: { min: 8, max: 12 },

  // Keep-alive
  keepAliveInterval: 30000,
  keepAliveJitter: 15000,

  // Probabilidades de comportamiento natural
  hoverBeforeClick: 0.65,       // 65% hace hover antes de click
  scrollOccasionally: 0.12,     // 12% hace scroll entre acciones
  microMoveChance: 0.35,        // 35% micro-movimientos aleatorios
  deliberateClickChance: 0.7,   // 70% clicks deliberados vs rápidos
  typoRate: 0.015,              // 1.5% typo rate
  correctionChance: 0.95,       // 95% corrige typos

  // Perfiles de velocidad (WPM para typing)
  typingWPM: { min: 40, max: 70 },

  // Timeouts
  clickEffectTimeout: 15000,
  overlayReadyTimeout: 5000,
  buttonEnableTimeout: 8000,
};

/**
 * Utilidad: espera con abort signal
 */
export function waitFor(predicate, timeoutMs, intervalMs = 100) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      let val;
      try { val = predicate(); }
      catch (e) { return reject(e); }
      if (val) return resolve(val);
      if (Date.now() - start >= timeoutMs) return reject(new Error("timeout"));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

/**
 * Genera un perfil de comportamiento único por sesión (para consistencia)
 */
export function generateSessionProfile() {
  return {
    // Velocidad base del usuario (persistente en la sesión)
    baseSpeed: 0.8 + Math.random() * 0.6, // 0.8x - 1.4x
    // Precisión motora (afecta jitter, overshoot)
    motorPrecision: 0.7 + Math.random() * 0.3, // 0.7 - 1.0
    // Tendencia a ser deliberado vs rápido
    deliberateness: 0.5 + Math.random() * 0.4, // 0.5 - 0.9
    // Frecuencia de micro-movimientos
    fidgetiness: Math.random() * 0.5, // 0 - 0.5
    // Estilo de typing
    typingStyle: {
      wpm: 40 + Math.random() * 35,
      typoRate: 0.008 + Math.random() * 0.02,
      burstiness: 0.2 + Math.random() * 0.3
    },
    // Preferencias de navegación
    prefersHover: Math.random() < 0.65,
    prefersKeyboardShortcuts: Math.random() < 0.3
  };
}

/**
 * Aplica perfil de sesión a las funciones de comportamiento
 */
export function applyProfile(profile) {
  // Retorna multiplicadores para delays
  return {
    delayMult: profile.baseSpeed,
    jitterMult: 2 - profile.motorPrecision, // menos precisión = más jitter
    deliberationMult: profile.deliberateness,
    fidgetMult: 1 + profile.fidgetiness
  };
}

// ===== Session Profile Storage =====
// Almacena los multiplicadores del perfil de sesión actual
let sessionMultipliers = {
  delayMult: 1.0,
  jitterMult: 1.0,
  deliberationMult: 1.0,
  fidgetMult: 1.0
};

/**
 * Establece los multiplicadores del perfil de sesión actual
 * Se llama al iniciar el service worker para aplicar el perfil generado
 */
export function setSessionMultipliers(multipliers) {
  sessionMultipliers = { ...sessionMultipliers, ...multipliers };
  console.log("[AntiDetection] Session multipliers set:", sessionMultipliers);
}

/**
 * Obtiene los multiplicadores actuales
 */
export function getSessionMultipliers() {
  return { ...sessionMultipliers };
}

/**
 * Aplica multiplicadores a un delay base
 */
export function applyDelayMult(baseMs, variance = 0.3) {
  return humanDelay(baseMs * sessionMultipliers.delayMult, variance * sessionMultipliers.jitterMult);
}

/**
 * Aplica multiplicadores a un delay de thinking
 */
export function applyThinkingDelayMult(baseMs, shape = 2) {
  return humanThinkingDelay(baseMs * sessionMultipliers.delayMult * sessionMultipliers.deliberationMult, shape);
}

/**
 * Aplica multiplicadores a jitter
 */
export function applyJitterMult(radius) {
  return radius * sessionMultipliers.jitterMult;
}

/**
 * Aplica multiplicadores a probabilidad de fidget
 */
export function applyFidgetChance(baseChance) {
  return Math.min(0.9, baseChance * sessionMultipliers.fidgetMult);
}

// ===== Helper para humanType con perfil =====
/**
 * Versión de humanType que usa automáticamente los multiplicadores de sesión
 */
export async function humanTypeWithProfile(tabId, text, sendCDP, options = {}) {
  const profile = getSessionMultipliers();
  return humanType(tabId, text, sendCDP, {
    ...options,
    wpm: Math.round((options.wpm || 55) * profile.delayMult),
    burstiness: (options.burstiness || 0.3) * profile.fidgetMult,
    typoRate: (options.typoRate || 0.015)
  });
}