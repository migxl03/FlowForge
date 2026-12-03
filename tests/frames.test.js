import test from "node:test";
import assert from "node:assert/strict";
import {
  naturalCompare,
  sortFilesByName,
  pairStatus,
  buildPairs,
  moveInList,
  frameQuotaWarning,
  FRAME_VIDEO_DAILY_LIMIT,
} from "../shared/frames.js";

test("naturalCompare ordena números como un humano", () => {
  assert.ok(naturalCompare("img2", "img10") < 0);
  assert.ok(naturalCompare("IMG2", "img2") === 0);
  assert.ok(naturalCompare("b", "a") > 0);
});

test("sortFilesByName no muta la lista original", () => {
  const files = [{ name: "10.png" }, { name: "2.png" }];
  const sorted = sortFilesByName(files);
  assert.deepEqual(sorted.map((f) => f.name), ["2.png", "10.png"]);
  assert.deepEqual(files.map((f) => f.name), ["10.png", "2.png"]);
});

test("pairStatus exige una imagen y un prompt por imagen", () => {
  assert.equal(pairStatus(0, "").ok, false);
  assert.match(pairStatus(0, "").message, /imagen/i);
  assert.equal(pairStatus(1, "").ok, false);
  assert.match(pairStatus(1, "").message, /prompt/i);
  const mismatch = pairStatus(2, "uno");
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.message, /Necesitas/);
  const ok = pairStatus(2, "uno\ndos");
  assert.equal(ok.ok, true);
  assert.equal(ok.images, 2);
  assert.equal(ok.prompts, 2);
});

test("buildPairs asigna una línea a cada imagen", () => {
  const images = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(buildPairs(images, "uno\ndos"), [
    { index: 1, image: { id: "a" }, line: "uno" },
    { index: 2, image: { id: "b" }, line: "dos" },
  ]);
});

test("moveInList intercambia y respeta los límites", () => {
  assert.deepEqual(moveInList([1, 2, 3], 1, -1), [2, 1, 3]);
  assert.deepEqual(moveInList([1, 2, 3], 2, 1), [1, 2, 3]);
  assert.deepEqual(moveInList([1, 2, 3], 0, -1), [1, 2, 3]);
});

test("frameQuotaWarning avisa cuando no caben todos los vídeos", () => {
  assert.equal(frameQuotaWarning(2, 5), null);
  assert.equal(frameQuotaWarning(2, null), null);
  assert.match(frameQuotaWarning(2, 1), /1 vídeo/);
  assert.match(frameQuotaWarning(3, 0), new RegExp(String(FRAME_VIDEO_DAILY_LIMIT)));
});
