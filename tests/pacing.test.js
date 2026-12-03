import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_DELAY_SEC,
  PRO_MIN_DELAY_SEC,
  JITTER_SEC,
  REST_EVERY,
  REST_MS,
  restDelayMs,
  countStreak,
  restLabel,
  isHeavyModel,
  pacingDelayMs,
} from "../shared/pacing.js";

test("restDelayMs descansa cada REST_EVERY generaciones", () => {
  assert.equal(restDelayMs(0), 0);
  assert.equal(restDelayMs(1), 0);
  assert.equal(restDelayMs(REST_EVERY - 1), 0);
  assert.equal(restDelayMs(REST_EVERY), REST_MS);
  assert.equal(restDelayMs(REST_EVERY * 2), REST_MS);
  assert.equal(restDelayMs("20"), REST_MS);
});

test("countStreak reinicia si el usuario ya descansó", () => {
  const now = 1_000_000_000_000;
  assert.deepEqual(countStreak(undefined, now), { count: 1, lastAt: now });
  assert.deepEqual(countStreak({ count: 4, lastAt: now - 1000 }, now), { count: 5, lastAt: now });
  assert.deepEqual(countStreak({ count: 4, lastAt: now - REST_MS }, now), { count: 1, lastAt: now });
  assert.deepEqual(countStreak({ count: 4, lastAt: now + 5000 }, now), { count: 5, lastAt: now });
});

test("restLabel muestra una cuenta atrás válida", () => {
  const now = 1_000_000;
  assert.equal(restLabel(null, now), "");
  assert.equal(restLabel(now - 1, now), "");
  assert.equal(restLabel(now + 65_000, now), "Descansando… sigue en 1:05");
  assert.equal(restLabel(now + 125_000, now), "Descansando… sigue en 2:05");
});

test("isHeavyModel detecta Nano Banana Pro", () => {
  assert.equal(isHeavyModel("Nano Banana Pro"), true);
  assert.equal(isHeavyModel("nano banana pro"), true);
  assert.equal(isHeavyModel("Nano Banana 2.1"), false);
  assert.equal(isHeavyModel(null), false);
});

test("pacingDelayMs aplica mínimos, azar y modelo pesado", () => {
  assert.equal(pacingDelayMs(0, 0), MIN_DELAY_SEC * 1000);
  assert.equal(pacingDelayMs(5, 1), (MIN_DELAY_SEC + JITTER_SEC) * 1000);
  assert.equal(pacingDelayMs(12, 0), 12_000);
  assert.equal(pacingDelayMs(0, 0, "Nano Banana Pro"), PRO_MIN_DELAY_SEC * 1000);
  assert.equal(pacingDelayMs(5, 0, "Nano Banana Pro"), PRO_MIN_DELAY_SEC * 1000);
  assert.equal(pacingDelayMs(5, 2), (MIN_DELAY_SEC + JITTER_SEC) * 1000); // rand se limita a 1
  assert.equal(pacingDelayMs("no-numero", 0), MIN_DELAY_SEC * 1000);
});
