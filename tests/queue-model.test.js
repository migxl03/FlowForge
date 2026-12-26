import test from "node:test";
import assert from "node:assert/strict";
import {
  parseLine,
  createItem,
  parsePrompts,
  counts,
  nextPending,
  markRunning,
  markDone,
  registerFailure,
  requeueErrors,
  needsEdit,
  editFrameItem,
  releaseRunning,
  startPatch,
  retryPatch,
  downloadRetryAction,
  downloadInterruptedText,
  errorText,
  REF_MISSING,
  MAX_FAIL_ROUNDS,
  MAX_DOWNLOAD_RETRIES,
  batchPauseMessage,
  DIRECT_COMMAND_FAILED,
  COMPOSER_UI_UNKNOWN,
  MODEL_AMBIGUOUS,
  MODEL_PICKER_HIDDEN,
  SETTINGS_NOT_CLOSED,
  AGENT_MODE_ON,
  requeueWithoutAttempt,
} from "../shared/queue-model.js";

const item = (id, extra = {}) => ({
  id,
  prompt: `prompt ${id}`,
  media: "image",
  status: "pending",
  attempts: 0,
  ...extra,
});

test("parseLine separa nombre y prompt con |", () => {
  assert.deepEqual(parseLine("SCENE 1 | una calle"), { name: "SCENE 1", prompt: "una calle" });
  assert.deepEqual(parseLine("solo prompt"), { name: null, prompt: "solo prompt" });
  assert.deepEqual(parseLine("| prompt"), { name: null, prompt: "prompt" });
  assert.deepEqual(parseLine("nombre |"), { name: null, prompt: "nombre" });
});

test("parsePrompts ignora líneas vacías y espacios", () => {
  assert.deepEqual(parsePrompts("uno\r\n  \n dos \n"), ["uno", "dos"]);
  assert.deepEqual(parsePrompts(""), []);
});

test("createItem nace pendiente y en el modo indicado", () => {
  const it = createItem("A | B", "video");
  assert.equal(it.name, "A");
  assert.equal(it.prompt, "B");
  assert.equal(it.media, "video");
  assert.equal(it.status, "pending");
  assert.equal(it.attempts, 0);
  assert.match(it.id, /^[0-9a-f-]{36}$/);
  assert.equal(createItem("x").media, "image");
});

test("counts y nextPending respetan estado y referencias", () => {
  const queue = [
    item("a", { status: "done" }),
    item("b", { status: "error" }),
    item("c", { refs: [{ refId: "r", tag: "hero" }] }),
    item("d"),
  ];
  assert.deepEqual(counts(queue), { pending: 2, running: 0, done: 1, error: 1, total: 4 });
  assert.equal(nextPending(queue).id, "c");
  assert.equal(nextPending(queue, { skipRefs: true }).id, "d");
});

test("markRunning, markDone y releaseRunning", () => {
  let queue = [item("a")];
  queue = markRunning(queue, "a");
  assert.equal(queue[0].status, "running");
  queue = releaseRunning(queue);
  assert.equal(queue[0].status, "pending");
  assert.equal(queue[0].error, null);
  queue = markRunning(queue, "a");
  queue = markDone(queue, "a", "url", "video");
  assert.equal(queue[0].status, "done");
  assert.equal(queue[0].media, "video");
  assert.equal(queue[0].imageUrl, "url");
});

test("registerFailure reintenta hasta maxRetries y luego queda en error", () => {
  let queue = [item("a")];
  queue = registerFailure(queue, "a", 2, "timeout");
  assert.equal(queue[0].status, "pending");
  assert.equal(queue[0].attempts, 1);
  assert.equal(queue[0].error, null);
  queue = registerFailure(queue, "a", 2, "timeout");
  queue = registerFailure(queue, "a", 2, "timeout");
  assert.equal(queue[0].status, "error");
  assert.equal(queue[0].attempts, 3);
  assert.equal(queue[0].error, "timeout");
  queue = requeueErrors(queue);
  assert.equal(queue[0].status, "pending");
  assert.equal(queue[0].attempts, 0);
});

test("Foto→Vídeo: 3 rondas y Editar resetea", () => {
  let queue = [item("a", { frame: { imageKey: "k" }, failRounds: 0 })];
  for (let i = 0; i < MAX_FAIL_ROUNDS; i++) queue = registerFailure(queue, "a", 0, "fallo");
  assert.equal(queue[0].status, "error");
  assert.equal(queue[0].failRounds, MAX_FAIL_ROUNDS);
  assert.equal(needsEdit(queue[0]), true);
  assert.equal(requeueErrors(queue)[0].status, "error");
  queue = editFrameItem(queue, "a", { prompt: "nuevo", name: "N", frame: { imageKey: "k2" } });
  assert.equal(queue[0].status, "pending");
  assert.equal(queue[0].attempts, 0);
  assert.equal(queue[0].failRounds, 0);
  assert.equal(queue[0].prompt, "nuevo");
  assert.equal(queue[0].frame.imageKey, "k2");
});

test("downloadRetryAction distingue fallos pasajeros y permanentes", () => {
  assert.equal(downloadRetryAction({ error: "NETWORK_FAILED", attempts: 0 }), "redownload");
  assert.equal(downloadRetryAction({ error: "NETWORK_TIMEOUT", attempts: 0, canResume: true }), "resume");
  assert.equal(downloadRetryAction({ error: "NETWORK_FAILED", attempts: MAX_DOWNLOAD_RETRIES }), "fail");
  assert.equal(downloadRetryAction({ error: "USER_CANCELED", attempts: 0 }), "fail");
  assert.equal(downloadRetryAction({ error: "SERVER_FORBIDDEN", attempts: 0 }), "fail");
});

test("downloadInterruptedText explica la cancelación de Chrome", () => {
  assert.match(downloadInterruptedText("USER_CANCELED"), /Preguntar|preguntar/);
  assert.match(downloadInterruptedText("NETWORK_FAILED"), /NETWORK_FAILED/);
});

test("errorText traduce los códigos de referencia", () => {
  assert.match(errorText(`${REF_MISSING}:hero`), /hero/);
  assert.match(errorText("timeout"), /tiempo de espera/);
  assert.equal(errorText(null), "");
  assert.equal(errorText("texto libre"), "texto libre");
});

test("startPatch y retryPatch no pisan la cola de un bucle vivo", () => {
  const state = { queue: [item("a", { status: "running" })], currentId: "a", streak: { count: 2 } };
  const live = startPatch(state, true);
  assert.equal(live.isRunning, true);
  assert.equal(live.queue, undefined);
  assert.equal(live.currentId, undefined);
  const stopped = startPatch(state, false);
  assert.equal(stopped.queue[0].status, "pending");
  assert.equal(stopped.currentId, null);
  assert.equal(stopped.starting, true);
  assert.equal(stopped.streak, undefined); // startPatch no toca la racha

  const retried = retryPatch({ ...state, queue: [item("a", { status: "error" })] }, false);
  assert.equal(retried.isRunning, true);
  assert.equal(retried.queue[0].status, "pending");
  const noErrors = retryPatch({ queue: [item("a")] }, false);
  assert.deepEqual(noErrors, { queue: [item("a")] });
});

test("errores 0.8.26: textos claros y pausa por código base antes de «:»", () => {
  assert.match(errorText(`${DIRECT_COMMAND_FAILED}:motion_blur`), /comando directo/i);
  assert.match(errorText(COMPOSER_UI_UNKNOWN), /compositor|caja de prompt/i);
  assert.match(errorText(`${MODEL_AMBIGUOUS}:Nano Banana Pro`), /Nano Banana Pro/);
  assert.match(errorText(MODEL_PICKER_HIDDEN), /selector de modelo/i);
  assert.match(errorText(SETTINGS_NOT_CLOSED), /panel de ajustes/i);
  assert.match(batchPauseMessage(AGENT_MODE_ON), /Flow agent|panel de agente/i);

  for (const code of [DIRECT_COMMAND_FAILED, COMPOSER_UI_UNKNOWN, MODEL_AMBIGUOUS, MODEL_PICKER_HIDDEN, SETTINGS_NOT_CLOSED]) {
    assert.ok(batchPauseMessage(code), `debe pausar: ${code}`);
    assert.equal(batchPauseMessage(`${code}:detalle`), batchPauseMessage(code), `pausa con prefijo: ${code}`);
  }
  assert.equal(batchPauseMessage("timeout"), null);
  assert.equal(batchPauseMessage("otro:detalle"), null);
  const queue = [item("a", { status: "running", attempts: 1 })];
  const paused = requeueWithoutAttempt(queue, "a");
  assert.equal(paused[0].status, "pending");
  assert.equal(paused[0].attempts, 1);
});
