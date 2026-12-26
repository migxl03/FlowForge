// Empaqueta SOLO lo esencial de la extensión en dist/FlowForge-<versión>.zip.
// Sin dependencias externas: escribe el ZIP (deflate + CRC32) directamente en Node.
// Uso: node scripts/package-release.mjs [--out ruta.zip]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const whatsNew = /WHATS_NEW_VERSION\s*=\s*"([^"]+)"/.exec(readFileSync(join(ROOT, "shared/whats-new.js"), "utf8"))?.[1];
const version = String(manifest.version || "");

if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Versión inválida en manifest.json: " + version);
  process.exit(1);
}
if (pkg.version !== version || whatsNew !== version) {
  console.error(`Versiones desalineadas: manifest ${version}, package.json ${pkg.version}, whats-new ${whatsNew}`);
  process.exit(1);
}

// Solo lo que Chrome necesita para ejecutar la extensión (sin tests, qa, animation, docs ni scripts).
const TOP_FILES = ["manifest.json", "background.js", "story-runner.js"];
const RUNTIME_DIRS = ["content", "shared", "sidepanel", "icons"];

function collect(dir, out) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) collect(full, out);
    else if (st.isFile()) out.push(full);
  }
}
const files = [];
for (const f of TOP_FILES) {
  const full = join(ROOT, f);
  if (!existsSync(full)) {
    console.error("Falta archivo de runtime: " + f);
    process.exit(1);
  }
  files.push(full);
}
for (const d of RUNTIME_DIRS) {
  const full = join(ROOT, d);
  if (!existsSync(full)) {
    console.error("Falta carpeta de runtime: " + d);
    process.exit(1);
  }
  collect(full, files);
}
const entries = files.map((full) => ({
  rel: relative(ROOT, full).replaceAll("\\", "/"),
  data: readFileSync(full),
})).sort((a, b) => a.rel.localeCompare(b.rel));

// --- ZIP mínimo (método 8: deflate; nombres UTF-8; sin carpetas explícitas) -----------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const now = new Date();
const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((Math.floor(now.getSeconds() / 2)) & 0x1f);
const dosDate = (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0xf) << 5) | (now.getDate() & 0x1f);

const localParts = [];
const centralParts = [];
let offset = 0;
for (const e of entries) {
  const name = "flowforge/" + e.rel;
  const nameBuf = Buffer.from(name, "utf8");
  const comp = deflateRawSync(e.data, { level: 9 });
  const crc = crc32(e.data);

  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4);           // versión necesaria
  lh.writeUInt16LE(0x0800, 6);       // flag: nombres UTF-8
  lh.writeUInt16LE(8, 8);            // método: deflate
  lh.writeUInt16LE(dosTime, 10);
  lh.writeUInt16LE(dosDate, 12);
  lh.writeUInt32LE(crc, 14);
  lh.writeUInt32LE(comp.length, 18);
  lh.writeUInt32LE(e.data.length, 22);
  lh.writeUInt16LE(nameBuf.length, 26);
  lh.writeUInt16LE(0, 28);
  localParts.push(lh, nameBuf, comp);

  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0);
  ch.writeUInt16LE(0x031e, 4);       // creado por Unix, versión 3.0
  ch.writeUInt16LE(20, 6);
  ch.writeUInt16LE(0x0800, 8);
  ch.writeUInt16LE(8, 10);
  ch.writeUInt16LE(dosTime, 12);
  ch.writeUInt16LE(dosDate, 14);
  ch.writeUInt32LE(crc, 16);
  ch.writeUInt32LE(comp.length, 20);
  ch.writeUInt32LE(e.data.length, 24);
  ch.writeUInt16LE(nameBuf.length, 28);
  ch.writeUInt16LE(0, 30);           // extra
  ch.writeUInt16LE(0, 32);           // comentario
  ch.writeUInt16LE(0, 34);           // disco
  ch.writeUInt16LE(0, 36);           // atributos internos
  ch.writeUInt32LE((0o100644 << 16) >>> 0, 38); // permisos -rw-r--r--
  ch.writeUInt32LE(offset, 42);
  centralParts.push(ch, nameBuf);

  offset += lh.length + nameBuf.length + comp.length;
}
const central = Buffer.concat(centralParts);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(entries.length, 8);
eocd.writeUInt16LE(entries.length, 10);
eocd.writeUInt32LE(central.length, 12);
eocd.writeUInt32LE(offset, 16);
eocd.writeUInt16LE(0, 20);
const zip = Buffer.concat([...localParts, central, eocd]);

const outIdx = process.argv.indexOf("--out");
const defaultOut = join(ROOT, "dist", `FlowForge-${version}.zip`);
const outPath = outIdx >= 0 && process.argv[outIdx + 1] ? resolve(process.argv[outIdx + 1]) : defaultOut;
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, zip);

console.log(`ZIP: ${outPath}`);
console.log(`Versión: ${version}`);
console.log(`Archivos: ${entries.length} (${(zip.length / 1024).toFixed(1)} KB)`);
console.log(`SHA-256: ${createHash("sha256").update(zip).digest("hex")}`);
