import test from "node:test";
import assert from "node:assert/strict";
import { normalizeState, makeStore } from "../shared/storage.js";
import { DEFAULT_SETTINGS } from "../shared/messages.js";

function fakeArea(initial = {}) {
  let data = structuredClone(initial);
  return {
    get data() { return data; },
    async get(key) {
      return { [key]: structuredClone(data[key]) };
    },
    async set(patch) {
      data = { ...data, ...structuredClone(patch) };
    },
  };
}

test("normalizeState repara un estado ausente o corrupto", () => {
  const s = normalizeState(null);
  assert.equal(s.schemaVersion, 2);
  assert.deepEqual(s.queue, []);
  assert.deepEqual(s.history, []);
  assert.equal(s.isRunning, false);
  assert.equal(s.currentId, null);
  assert.deepEqual(s.settings, DEFAULT_SETTINGS);

  const bad = normalizeState({ queue: "no-es-array", isRunning: "sí", currentId: 4, history: "x" });
  assert.deepEqual(bad.queue, []);
  assert.equal(bad.isRunning, false);
  assert.equal(bad.currentId, null);
  assert.deepEqual(bad.history, []);
});

test("normalizeState filtra ítems inválidos y normaliza campos", () => {
  const s = normalizeState({
    queue: [
      null,
      { prompt: "   " },
      { id: "", prompt: "ok", status: "raro", media: "otro", attempts: -2, refs: [null, { refId: "r", tag: "t" }] },
    ],
  });
  assert.equal(s.queue.length, 1);
  const it = s.queue[0];
  assert.equal(it.prompt, "ok");
  assert.equal(it.status, "pending");
  assert.equal(it.media, "image");
  assert.equal(it.attempts, 0);
  assert.equal(it.refs.length, 1);
  assert.equal(typeof it.id, "string");
  assert.ok(it.id.length > 0);
});

test("normalizeState acota historial y sanea ajustes", () => {
  const history = Array.from({ length: 105 }, (_, i) => i);
  const s = normalizeState({
    history,
    settings: {
      delayBetween: -1,
      maxRetries: Number.NaN,
      batchSize: 0,
      batchPauseSec: -5,
      mode: "otro",
      downloadFolder: "   ",
      model: "",
      videoModel: "",
      compoundSeparator: 42,
      compoundPrompts: "sí",
      runInBackground: "no",
    },
  });
  assert.deepEqual(s.history, history.slice(-100));
  assert.equal(s.settings.delayBetween, DEFAULT_SETTINGS.delayBetween);
  assert.equal(s.settings.maxRetries, DEFAULT_SETTINGS.maxRetries);
  assert.equal(s.settings.batchSize, 1);
  assert.equal(s.settings.batchPauseSec, DEFAULT_SETTINGS.batchPauseSec);
  assert.equal(s.settings.mode, DEFAULT_SETTINGS.mode);
  assert.equal(s.settings.downloadFolder, DEFAULT_SETTINGS.downloadFolder);
  assert.equal(s.settings.model, DEFAULT_SETTINGS.model);
  assert.equal(s.settings.videoModel, DEFAULT_SETTINGS.videoModel);
  assert.equal(s.settings.compoundSeparator, DEFAULT_SETTINGS.compoundSeparator);
  assert.equal(s.settings.compoundPrompts, DEFAULT_SETTINGS.compoundPrompts);
  assert.equal(s.settings.runInBackground, DEFAULT_SETTINGS.runInBackground);
});

test("makeStore serializa updates concurrentes sin perder cambios", async () => {
  const area = fakeArea();
  const store = makeStore(area);
  await Promise.all([
    store.update((st) => ({ history: [...st.history, "a"] })),
    store.update((st) => ({ history: [...st.history, "b"] })),
    store.update((st) => ({ history: [...st.history, "c"] })),
  ]);
  const state = await store.getState();
  assert.deepEqual(state.history, ["a", "b", "c"]);
});

test("setState es un parche y conserva el resto del estado", async () => {
  const area = fakeArea();
  const store = makeStore(area);
  await store.setState({ queue: [{ id: "1", prompt: "p", media: "image", status: "pending", attempts: 0 }] });
  await store.setState({ lastError: "fallo" });
  const state = await store.getState();
  assert.equal(state.queue.length, 1);
  assert.equal(state.lastError, "fallo");
});
