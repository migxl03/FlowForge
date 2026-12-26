// Verificación estática de la extensión (sin dependencias).
// Comprueba sintaxis JS/MJS, imports relativos, manifest MV3, recursos referenciados por el HTML,
// IDs del DOM usados desde el panel, alineación de versión/documentación, empaquetado y restos obsoletos.
// Uso: node scripts/verify.mjs  (o npm run verify)

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const warnings = [];
const skipDirs = new Set(["node_modules", ".git"]);

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT);
const rel = (file) => relative(ROOT, file).replaceAll("\\", "/");
const moduleFiles = files.filter((f) => [".js", ".mjs"].includes(extname(f)));
const textExtensions = new Set([".js", ".mjs", ".html", ".json", ".css", ".md", ".yml", ".yaml"]);
const textFiles = files.filter((f) => textExtensions.has(extname(f)));

// 1) Sintaxis de todos los módulos/scripts (extensión, tests, scripts y QA).
for (const file of moduleFiles) {
  const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (r.status !== 0) {
    fail(`Sintaxis: ${rel(file)}\n${(r.stderr || r.stdout || "").trim()}`);
  }
}

// 2) Codificación: ningún archivo de texto debe contener U+FFFD (síntoma de guardado roto).
for (const file of textFiles) {
  const text = readFileSync(file, "utf8");
  if (text.includes("\uFFFD")) fail(`Codificación: ${rel(file)} contiene el carácter de reemplazo U+FFFD`);
}

// 3) Imports relativos: cada uno debe resolver a un archivo real.
const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?:[^"'`;]*?\s+from\s+)?["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
function checkImports(file, text) {
  for (const re of [STATIC_IMPORT, DYNAMIC_IMPORT]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const spec = m[1];
      if (!spec.startsWith("./") && !spec.startsWith("../")) continue;
      const clean = spec.split(/[?#]/)[0];
      const target = resolve(dirname(file), clean);
      if (existsSync(target) && statSync(target).isFile()) continue;
      if (!extname(target) && (existsSync(target + ".js") || existsSync(target + ".mjs"))) continue;
      fail(`Import no resuelto en ${rel(file)}: ${spec}`);
    }
  }
}
for (const file of moduleFiles) checkImports(file, readFileSync(file, "utf8"));

// 4) Manifest MV3 y alineación de versión.
const manifestPath = join(ROOT, "manifest.json");
let manifest = null;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (e) {
  fail(`manifest.json no es JSON válido: ${e.message}`);
}
if (manifest) {
  const version = String(manifest.version || "");
  if (manifest.manifest_version !== 3) fail("manifest.json: manifest_version debe ser 3");
  if (!/^\d+\.\d+\.\d+$/.test(version)) fail("manifest.json: version inválida");
  if (String(manifest.description || "").length > 132) fail("manifest.json: description supera 132 caracteres");
  const allowedPermissions = new Set(["storage", "unlimitedStorage", "downloads", "scripting", "sidePanel", "debugger", "alarms"]);
  for (const p of manifest.permissions || []) {
    if (!allowedPermissions.has(p)) fail(`manifest.json: permiso no previsto «${p}»`);
  }
  for (const p of ["storage", "downloads", "scripting", "sidePanel", "debugger"]) {
    if (!(manifest.permissions || []).includes(p)) fail(`manifest.json: falta el permiso necesario «${p}»`);
  }
  for (const host of manifest.host_permissions || []) {
    if (host !== "https://flow.google.com/*") fail(`manifest.json: host_permission no previsto «${host}»`);
  }
  const filesToCheck = [];
  const push = (p) => { if (p) filesToCheck.push(p); };
  push(manifest.background?.service_worker);
  push(manifest.side_panel?.default_path);
  for (const icon of Object.values(manifest.icons || {})) push(icon);
  for (const icon of Object.values(manifest.action?.default_icon || {})) push(icon);
  for (const cs of manifest.content_scripts || []) {
    if (cs.matches?.some((m) => m !== "https://flow.google.com/*")) fail("manifest.json: content_scripts tiene matches no previstos");
    for (const js of cs.js || []) push(js);
  }
  for (const war of manifest.web_accessible_resources || []) {
    if (war.matches?.some((m) => m !== "https://flow.google.com/*")) fail("manifest.json: web_accessible_resources tiene matches no previstos");
    for (const r of war.resources || []) push(r);
  }
  for (const f of filesToCheck) {
    if (!existsSync(join(ROOT, f))) fail(`manifest.json: recurso inexistente «${f}»`);
  }
  for (const f of ["background.js", "story-runner.js", "content/loader.js", "content/flow-agent.js", "content/flow-controls.js", "content/flow-dom.js", "content/flow-settings.js", "content/flow-refs.js", "content/flow-frames.js", "content/selectors.js", "sidepanel/panel.html", "scripts/package-release.mjs", "scripts/verify.mjs", "qa/browser/run-all.mjs"]) {
    if (!existsSync(join(ROOT, f))) fail(`Falta archivo clave del proyecto: ${f}`);
  }
  const whatsNew = readFileSync(join(ROOT, "shared/whats-new.js"), "utf8");
  const wnVersion = /WHATS_NEW_VERSION\s*=\s*"([^"]+)"/.exec(whatsNew)?.[1];
  if (wnVersion !== version) {
    fail(`Versión desalineada: manifest ${version} vs whats-new ${wnVersion ?? "?"}`);
  }
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    if (pkg.version !== version) fail(`Versión desalineada: manifest ${version} vs package.json ${pkg.version}`);
    for (const script of ["verify", "test", "qa:browser", "package", "qa"]) {
      if (!pkg.scripts?.[script]) fail(`package.json: falta el script «${script}»`);
    }
  } catch (e) {
    fail(`package.json no es JSON válido: ${e.message}`);
  }
  const zipAsset = `FlowForge-${version}.zip`;
  const downloadUrl = `https://github.com/migxl03/FlowForge/releases/download/v${version}/${zipAsset}`;
  for (const doc of ["README.md", "INSTALAR.md"]) {
    const p = join(ROOT, doc);
    if (!existsSync(p)) {
      fail(`Falta ${doc}`);
      continue;
    }
    const text = readFileSync(p, "utf8");
    if (!text.includes(version)) fail(`${doc}: no menciona la versión ${version}`);
    if (!text.includes(downloadUrl)) fail(`${doc}: falta el enlace de descarga directa ${downloadUrl}`);
  }
}

// 5) panel.html: IDs duplicados, scripts/CSS, manejadores inline y CSP.
const panelPath = join(ROOT, "sidepanel/panel.html");
if (!existsSync(panelPath)) {
  fail("Falta sidepanel/panel.html");
} else {
  const html = readFileSync(panelPath, "utf8");
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) fail(`panel.html: id duplicado «${id}»`);
    seen.add(id);
  }
  for (const [tag] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = tag;
    const src = /\bsrc="([^"]+)"/i.exec(attrs)?.[1];
    if (src) {
      if (!existsSync(join(ROOT, "sidepanel", src))) fail(`panel.html: script inexistente «${src}»`);
      if (!/\btype="module"/i.test(attrs)) fail(`panel.html: el script «${src}» debe ser type="module"`);
    } else {
      fail("panel.html: script inline (CSP de MV3 lo bloquea)");
    }
  }
  for (const [, href] of html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/gi)) {
    if (!/^(https?:|data:)/i.test(href) && !existsSync(join(ROOT, "sidepanel", href))) {
      fail(`panel.html: recurso inexistente «${href}»`);
    }
  }
  if (/\son[a-z]+\s*=/i.test(html)) fail("panel.html: manejador de evento inline (CSP de MV3 lo bloquea)");
  if (/javascript:/i.test(html)) fail("panel.html: URL javascript: detectada");

  // IDs usados desde el JS del panel ($("id") / getElementById("id")) deben existir en el HTML.
  // Los creados dinámicamente se permiten explícitamente.
  const dynamicIds = new Set(["refsAdd", "flowTabWarning"]);
  const referenced = new Set();
  for (const file of readdirSync(join(ROOT, "sidepanel")).filter((f) => f.endsWith(".js"))) {
    const code = readFileSync(join(ROOT, "sidepanel", file), "utf8");
    for (const m of code.matchAll(/\$\(\s*"([A-Za-z][\w:-]*)"\s*\)|getElementById\(\s*"([^"]+)"\s*\)/g)) {
      const id = m[1] || m[2];
      if (id) referenced.add(id);
    }
  }
  for (const id of referenced) {
    if (!seen.has(id) && !dynamicIds.has(id)) fail(`panel.html: falta el id «${id}» usado desde sidepanel/*.js`);
  }
}

// 6) Restos de funciones/ajustes eliminados (solo código; la documentación puede mencionarlos).
const stalePatterns = [
  "realBatchMode",
  "sequentialNaming",
  "compoundInstruction",
  "compoundBatchSize",
  "sidepanel/security.js",
  "shared/pin-core.js",
];
for (const file of files.filter((f) => [".js", ".html", ".json", ".css"].includes(extname(f)) && !rel(f).startsWith("qa/") && !rel(f).startsWith("tests/"))) {
  const text = readFileSync(file, "utf8");
  for (const pattern of stalePatterns) {
    if (text.includes(pattern)) fail(`Referencia obsoleta «${pattern}» en ${rel(file)}`);
  }
}
for (const deleted of ["sidepanel/security.js", "shared/pin-core.js"]) {
  if (existsSync(join(ROOT, deleted))) fail(`Archivo eliminado que sigue presente: ${deleted}`);
}

// Resultado
if (warnings.length) {
  console.warn(`Avisos (${warnings.length}):`);
  for (const w of warnings) console.warn("  - " + w);
}
if (failures.length) {
  console.error(`\nVerificación FALLIDA (${failures.length} problema${failures.length === 1 ? "" : "s"}):`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`Verificación OK: ${moduleFiles.length} archivos JS/MJS, ${files.length} archivos revisados.`);
