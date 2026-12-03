import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTag,
  validateTag,
  findTags,
  resolveRefs,
  autoTagQueue,
  queueRefsSummary,
  refsSourceText,
  splitPromptSegments,
} from "../shared/references.js";

const lib = {
  id: "lib1",
  name: "Principal",
  refs: [
    { id: "r1", tag: "hero" },
    { id: "r2", tag: "fondo" },
    { id: "r3", tag: "niña" },
  ],
};

test("normalizeTag quita @, espacios y pasa a minúsculas", () => {
  assert.equal(normalizeTag(" @Héro "), "héro");
  assert.equal(normalizeTag(null), "");
});

test("validateTag acepta letras/números/_ y rechaza duplicados", () => {
  assert.equal(validateTag(" @Hero ").ok, true);
  assert.equal(validateTag(" @Hero ").tag, "hero");
  assert.equal(validateTag("").ok, false);
  assert.equal(validateTag("dos palabras").ok, false);
  assert.equal(validateTag("hero", ["HERO"]).ok, false);
  assert.equal(validateTag("x".repeat(31)).ok, false);
});

test("findTags detecta etiquetas completas y no correos ni prefijos", () => {
  assert.deepEqual(findTags("usa @hero y @fondo, luego @hero otra vez"), ["hero", "fondo"]);
  assert.deepEqual(findTags("escribe a@b.com y @Niña"), ["niña"]);
  assert.deepEqual(findTags("mira @heroína"), ["heroína"]);
  assert.deepEqual(findTags("sin etiquetas"), []);
});

test("resolveRefs separa encontradas y ausentes", () => {
  const r = resolveRefs("con @hero y @fantasma", lib);
  assert.deepEqual(r.refs, [{ refId: "r1", tag: "hero" }]);
  assert.deepEqual(r.missingTags, ["fantasma"]);
  assert.deepEqual(resolveRefs("nada", null), { refs: [], missingTags: [] });
});

test("refsSourceText incluye escena e indicaciones", () => {
  const text = refsSourceText({ prompt: "escena @hero", instr: { text: "tono @fondo" } });
  assert.match(text, /@hero/);
  assert.match(text, /@fondo/);
});

test("autoTagQueue mapea etiquetas y respeta el mapeo manual", () => {
  const queue = [
    { id: "a", prompt: "con @hero", refs: [], status: "pending" },
    { id: "b", prompt: "con @fondo", refs: [{ refId: "r1", tag: "hero" }], refsManual: true, status: "pending" },
    { id: "c", prompt: "sin etiquetas", refs: [], status: "pending" },
  ];
  const { queue: out, summary } = autoTagQueue(queue, lib);
  assert.deepEqual(out[0].refs, [{ refId: "r1", tag: "hero" }]);
  assert.deepEqual(out[1].refs, [{ refId: "r1", tag: "hero" }]); // manual intacto
  assert.deepEqual(out[2].refs, []);
  assert.equal(summary.analyzed, 2);
  assert.equal(summary.withRefs, 1);
  assert.equal(summary.withoutRefs, 1);
  assert.equal(summary.skippedManual, 1);
});

test("queueRefsSummary cuenta ítems con referencias y avisos", () => {
  const queues = [
    { id: "a", prompt: "x", refs: [{ refId: "r1", tag: "hero" }], refsLibraryId: "lib1", status: "pending" },
    { id: "b", prompt: "y", refs: [{ refId: "borrada", tag: "vieja" }], refsLibraryId: "lib1", status: "pending" },
    { id: "c", prompt: "z", missingTags: ["noexiste"], refsLibraryId: "lib1", status: "pending" },
    { id: "d", prompt: "w", refs: [], status: "pending" },
  ];
  const s = queueRefsSummary(queues, [lib]);
  assert.equal(s.withRefs, 2);
  assert.equal(s.without, 2);
  assert.equal(s.warnings, 2);
});

test("splitPromptSegments conserva las etiquetas junto a su texto", () => {
  const segs = splitPromptSegments("primero @hero. segundo @fondo!", ["hero", "fondo"]);
  assert.deepEqual(segs.filter((s) => s.ref), [{ ref: "hero" }, { ref: "fondo" }]);
  const text = segs.map((s) => (s.text ?? "@" + s.ref)).join("");
  assert.match(text, /@hero/);
  assert.match(text, /@fondo/);
  assert.match(text, /primero/);
  assert.match(text, /segundo/);
});
