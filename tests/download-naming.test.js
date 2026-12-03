import test from "node:test";
import assert from "node:assert/strict";
import {
  slugifyPrompt,
  todayStr,
  sanitizeName,
  isReservedName,
  buildFilename,
  normalizeFolder,
  existingDownloadPaths,
  nextIndex,
} from "../shared/download-naming.js";

test("slugifyPrompt normaliza acentos, signos y longitud", () => {
  assert.equal(slugifyPrompt("¡Hola, Mundo! Ñandú 123"), "hola-mundo-nandu-123");
  assert.equal(slugifyPrompt(null), "");
  assert.equal(slugifyPrompt(undefined), "");
  assert.equal(slugifyPrompt("   "), "");
  assert.equal(slugifyPrompt("abcde fgh", 6), "abcde");
});

test("todayStr usa la fecha local con dos dígitos", () => {
  assert.equal(todayStr(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(todayStr(new Date(2026, 11, 31)), "2026-12-31");
});

test("sanitizeName limpia caracteres ilegales y nombres reservados", () => {
  assert.equal(sanitizeName('Nombre: "x"/y'), "Nombre x y");
  assert.equal(sanitizeName("CON"), "CON_");
  assert.equal(sanitizeName("..."), "imagen");
  assert.equal(sanitizeName("  SCENE 1.  "), "SCENE 1");
  assert.equal(sanitizeName("a".repeat(120)).length, 100);
  assert.equal(isReservedName("COM1.txt"), true);
  assert.equal(isReservedName("COM10.txt"), false);
});

test("buildFilename genera nombres automáticos y respeta el nombre manual", () => {
  assert.equal(
    buildFilename("Flow", "2026-01-05", 3, { prompt: "Hola mundo" }, "png", "image"),
    "Flow/2026-01-05/003_hola-mundo.png"
  );
  assert.equal(
    buildFilename("Flow", "2026-01-05", 7, { name: "SCENE 1", prompt: "x" }, "png", "image"),
    "Flow/2026-01-05/SCENE 1.png"
  );
  assert.equal(
    buildFilename("Flow", "2026-01-05", 3, { prompt: "Hola mundo" }, "mp4", "video"),
    "Flow/2026-01-05/videos/video_003_hola-mundo.mp4"
  );
  assert.equal(
    buildFilename("Flow", "2026-01-05", 3, { prompt: "Hola mundo" }, "png", "image", 12),
    "Flow/2026-01-05/012_hola-mundo.png"
  );
});

test("normalizeFolder sanea rutas y rechaza rutas absolutas", () => {
  assert.equal(normalizeFolder("FlowAutomator/"), "FlowAutomator");
  assert.equal(normalizeFolder(""), "FlowAutomator");
  assert.equal(normalizeFolder("a//b/../c"), "a/b/c");
  assert.equal(normalizeFolder("C:\\Users\\Ana\\Pictures\\Flow"), "Flow");
  assert.equal(normalizeFolder(".."), "FlowAutomator");
});

test("existingDownloadPaths descarta archivos borrados e interrumpidos", () => {
  const items = [
    { filename: "C:\\a\\1.png", exists: true, state: "complete" },
    { filename: "C:\\a\\2.png", exists: false, state: "complete" },
    { filename: "C:\\a\\3.png", exists: true, state: "interrupted" },
    { filename: null, exists: true },
  ];
  assert.deepEqual(existingDownloadPaths(items), ["C:\\a\\1.png"]);
});

test("nextIndex cuenta solo la carpeta y el tipo correctos", () => {
  const paths = [
    "C:\\Users\\X\\Downloads\\Flow\\2026-01-05\\004_a.png",
    "C:\\Users\\X\\Downloads\\Flow\\2026-01-05\\009_b.png",
    "C:\\Users\\X\\Downloads\\Flow\\2026-01-04\\100_viejo.png",
    "C:\\Users\\X\\Downloads\\Otra\\2026-01-05\\500_otra.png",
  ];
  assert.equal(nextIndex(paths, "Flow", "2026-01-05", "image"), 10);
  assert.equal(nextIndex([], "Flow", "2026-01-05", "image"), 1);
  assert.equal(
    nextIndex(["C:\\X\\Flow\\2026-01-05\\videos\\video_007_x.mp4"], "Flow", "2026-01-05", "video"),
    8
  );
});
