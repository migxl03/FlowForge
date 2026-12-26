# QA de navegador de FlowForge

Pruebas reales en Chrome/Edge headless mediante CDP, sin dependencias externas ni cuenta de Google.

## Uso

```powershell
npm.cmd run qa:browser
# o directamente:
node qa/browser/run-all.mjs
```

El runner detecta Chrome o Edge instalado (Windows y Linux), levanta un servidor HTTP local y sirve la extensión y los fixtures de `qa/browser/`. No usa red externa ni tu sesión de Flow.

## Suites

| Suite | Qué cubre |
| --- | --- |
| `run-qa-1.mjs` | Compositor agent-centric de referencia: comandos directos `/image`, `/video`, `/animate`, ajustes migrados, modelo, aspecto, cantidad, duración, fotogramas y fallos seguros. |
| `run-qa-2.mjs` | Superficie ampliada: panel de ajustes migrado, subida desde popover, caché, teclas de confianza, referencias y caminos de error sin clics a Generar. |
| `run-qa-3.mjs` | Popover «+» de subida, `clearPromptBox` y ranuras de fotogramas de `/animate` con el selector de activos vivo. |
| `run-qa-4.mjs` | Compositor clásico: imagen, vídeo, cambio de modo que cierra el overlay, errores y modo por etiqueta sin toggles. |
| `run-qa-5.mjs` | Modo agente: cierre de panel (`right_panel_close`/`close`), chip y switch «Flow agent», cierres ambiguos, panel/interruptor atascados, solo-agente, desconocido y verificación final de `generateOnce`. |

Cada suite imprime `PASS`/`FAIL` por comprobación y termina con `RESULT pass=N fail=N`. `run-all.mjs` agrega el total y devuelve código de salida 1 si alguna suite falla.

## Fixtures

- `ff-qa-lib.mjs`: servidor local y cliente CDP.
- `base-fixture.mjs`, `extended-fixture.mjs`, `classic-fixture.mjs`, `agent-fixture.mjs`: páginas que reproducen el DOM de cada variante de Flow (compositor agent-centric, panel de agente, panel de ajustes migrado, clásico).
- Los fixtures interceptan `chrome.runtime`/`chrome.storage` en memoria; `TRUSTED_CLICK`/`TRUSTED_KEY` se registran como mensajes al background simulado, que responde `no-bg`. Por eso los caminos exitosos llegan hasta el clic de confianza y los fallos comprueban que no se envía ninguno.

> Estas pruebas no sustituyen la comprobación manual con una cuenta real de Google Flow; ver el checklist del `README.md`.
