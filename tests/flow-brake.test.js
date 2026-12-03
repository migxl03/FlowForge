import test from "node:test";
import assert from "node:assert/strict";
import {
  RECOVERED_SHOW_MS,
  brakeWaits,
  recordUnusual,
  recordSuccess,
  markIgnored,
  brakePhase,
  brakeText,
  confirmText,
} from "../shared/flow-brake.js";

const waits = { waitMin: [30, 120], dayAfter: 3 };

test("brakeWaits valida la configuración y cae a los valores de serie", () => {
  assert.deepEqual(brakeWaits(null), waits);
  assert.deepEqual(brakeWaits({ flow_brake: { wait_min: [10, 40], day_after: 4 } }), { waitMin: [10, 40], dayAfter: 4 });
  assert.deepEqual(brakeWaits({ flow_brake: { wait_min: [1, 40], day_after: 4 } }), waits);
  assert.deepEqual(brakeWaits({ flow_brake: { wait_min: [10, 40], day_after: 1 } }), waits);
});

test("recordUnusual acumula avisos del día y crece el castigo", () => {
  const now = new Date(2026, 0, 5, 12, 0, 0).getTime();
  const first = recordUnusual(null, now, waits);
  assert.equal(first.hits, 1);
  assert.equal(first.until, now + 30 * 60 * 1000);
  assert.equal(first.ignored, false);

  const second = recordUnusual(first, now + 1000, waits);
  assert.equal(second.hits, 2);
  assert.equal(second.until, now + 1000 + 120 * 60 * 1000);

  const third = recordUnusual(second, now + 2000, waits);
  assert.equal(third.hits, 3);
  assert.ok(third.until > now + 2000);
  assert.ok(third.until <= now + 2000 + 24 * 60 * 60 * 1000);
});

test("brakePhase: espera, listo, recuperado y reloj atrasado", () => {
  const now = new Date(2026, 0, 5, 12).getTime();
  const state = recordUnusual(null, now, waits);
  assert.equal(brakePhase(state, now + 1000).phase, "wait");
  assert.equal(brakePhase(state, state.until).phase, "ready");
  const recovered = recordSuccess(state, now + 60_000);
  assert.equal(recovered.recoveredAt, now + 60_000);
  assert.equal(brakePhase(recovered, now + 60_000 + RECOVERED_SHOW_MS - 1).phase, "recovered");
  assert.equal(brakePhase(recovered, now + 60_000 + RECOVERED_SHOW_MS), null);
  assert.equal(brakePhase(state, now - 1).phase, "ready");
  assert.equal(brakePhase({}, now), null);
});

test("recordSuccess no guarda nada sin aviso previo ni dos veces", () => {
  const state = recordUnusual(null, 1000, waits);
  assert.equal(recordSuccess(null, 2000), null);
  const once = recordSuccess(state, 2000);
  assert.equal(recordSuccess(once, 3000), null);
});

test("markIgnored marca el aviso y no toca un estado inválido", () => {
  const state = recordUnusual(null, 1000, waits);
  const ignored = markIgnored(state, 2000);
  assert.equal(ignored.ignored, true);
  assert.equal(ignored.ignoredAt, 2000);
  assert.deepEqual(markIgnored(null, 2000), null);
});

test("brakeText y confirmText explican la espera", () => {
  assert.equal(brakeText(null), "");
  assert.match(brakeText({ phase: "ready" }), /Ya puedes/);
  assert.match(brakeText({ phase: "recovered" }), /vuelve a funcionar/);
  const wait = { phase: "wait", level: 1, remainingMs: 29 * 60_000, sinceMs: 1000 };
  assert.match(brakeText(wait), /29 min/);
  assert.match(confirmText(wait), /esperar/);
  assert.equal(confirmText({ phase: "ready" }), "");
});
