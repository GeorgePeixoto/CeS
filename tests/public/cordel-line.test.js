// Pure physics and selection of the "Varal de Cordel" (public/js/cordel-line.js runs in the browser and in Node).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  breeze, nearestAt, pickVaralItems, springStep, stringY, swingStep,
} from '../../public/js/cordel-line.js';

const close = (actual, expected, label, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} ≠ ${expected}`);

describe('stringY (sagging line: y0 + 4·sag·t·(1−t))', () => {
  test('ends at y0 and sags exactly `sag` in the middle', () => {
    close(stringY(0, 1000, 20, 42), 20, 'left end');
    close(stringY(1000, 1000, 20, 42), 20, 'right end');
    close(stringY(500, 1000, 20, 42), 62, 'middle');
    close(stringY(250, 1000, 20, 42), 20 + 4 * 42 * 0.25 * 0.75, 'quarter');
  });

  test('matches the SVG quadratic curve M0 y0 Q w/2 (y0+2·sag) w y0', () => {
    // Quadratic Bézier with the control point at x = w/2 has x linear in t, so y(t) is the same parabola.
    const [w, y0, sag] = [800, 18, 42];
    for (const t of [0.1, 0.3, 0.5, 0.8]) {
      const bezierY = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * (y0 + 2 * sag) + t ** 2 * y0;
      close(stringY(t * w, w, y0, sag), bezierY, `t=${t}`);
    }
  });

  test('clamps outside the line and survives a zero width', () => {
    close(stringY(-50, 1000, 20, 42), 20, 'before the start');
    close(stringY(5000, 1000, 20, 42), 20, 'after the end');
    close(stringY(10, 0, 20, 42), 20, 'zero width');
  });
});

describe('springStep (critically damped, k = 70, c = 2√k)', () => {
  test('one semi-implicit Euler step: v += (k·(target−x) − c·v)·dt, then x += v·dt', () => {
    const { x, v } = springStep(0, 0, 100, 0.01);
    close(v, 70, 'velocity');
    close(x, 0.7, 'position');
    const k = 40;
    const second = springStep(10, 5, 0, 0.02, k);
    const expectedV = 5 + (-k * 10 - 2 * Math.sqrt(k) * 5) * 0.02;
    close(second.v, expectedV, 'velocity with k=40');
    close(second.x, 10 + expectedV * 0.02, 'position with k=40');
  });

  test('settles on the target at 60 fps without real overshoot', () => {
    let state = { x: 0, v: 0 };
    let highest = 0;
    for (let i = 0; i < 180; i += 1) {
      state = springStep(state.x, state.v, 100, 1 / 60);
      highest = Math.max(highest, state.x);
    }
    assert.ok(Math.abs(state.x - 100) < 0.5, `ends at ${state.x}`);
    assert.ok(highest <= 101, `overshoot ${highest}`);
  });
});

describe('swingStep (pendulum driven by the line velocity)', () => {
  test('one step: nw = w + (−38a − 4.2w + lineVel·0.0034·gain)·dt; a += nw·dt', () => {
    const { a, w } = swingStep(0, 0, 1000, 0.016, 1);
    close(w, 1000 * 0.0034 * 0.016, 'angular velocity');
    close(a, w * 0.016, 'angle');
    const next = swingStep(0.1, 0.5, -200, 0.02, 0.5);
    const nw = 0.5 + (-38 * 0.1 - 4.2 * 0.5 + -200 * 0.0034 * 0.5) * 0.02;
    close(next.w, nw, 'nw');
    close(next.a, 0.1 + nw * 0.02, 'a');
  });

  test('angle is clamped to ±0.6 rad', () => {
    assert.equal(swingStep(0.59, 100, 0, 0.05, 1).a, 0.6);
    assert.equal(swingStep(-0.59, -100, 0, 0.05, 1).a, -0.6);
  });

  test('with gain 0 (reduced motion) a still card never starts swinging', () => {
    let state = { a: 0, w: 0 };
    for (let i = 0; i < 100; i += 1) state = swingStep(state.a, state.w, 5000, 1 / 60, 0);
    assert.equal(state.a, 0);
    assert.equal(state.w, 0);
  });

  test('a swinging card comes back to rest when the line stops', () => {
    let state = { a: 0.4, w: 0 };
    for (let i = 0; i < 600; i += 1) state = swingStep(state.a, state.w, 0, 1 / 60, 1);
    assert.ok(Math.abs(state.a) < 0.001, `angle ${state.a}`);
  });
});

describe('breeze (sin(now/1300 + i·1.7) · 0.0009 · gain)', () => {
  test('formula, amplitude and gain 0', () => {
    close(breeze(2600, 3, 1), Math.sin(2 + 3 * 1.7) * 0.0009, 'value');
    for (let now = 0; now < 20000; now += 333) assert.ok(Math.abs(breeze(now, 1, 1)) <= 0.0009);
    assert.equal(breeze(1234, 2, 0), 0);
  });
});

describe('nearestAt (index of the card closest to an offset)', () => {
  test('rounds offset/spacing and clamps to 0..n−1', () => {
    assert.equal(nearestAt(0, 240, 6), 0);
    assert.equal(nearestAt(119, 240, 6), 0);
    assert.equal(nearestAt(121, 240, 6), 1);
    assert.equal(nearestAt(240 * 4.4, 240, 6), 4);
    assert.equal(nearestAt(-900, 240, 6), 0);
    assert.equal(nearestAt(99999, 240, 6), 5);
  });

  test('degenerate inputs give 0', () => {
    assert.equal(nearestAt(500, 0, 6), 0);
    assert.equal(nearestAt(500, 240, 0), 0);
    assert.equal(nearestAt(Number.NaN, 240, 6), 0);
  });
});

describe('pickVaralItems (up to 6, open activities first)', () => {
  const today = '2026-12-02';
  const make = (id, state) => ({
    id,
    endDate: state === 'ended' ? '2026-11-22' : '2027-01-30',
    soldOut: state === 'sold-out',
  });

  test('open activities come first, keeping the API order inside each group', () => {
    const list = [make(1, 'ended'), make(2, 'open'), make(3, 'sold-out'), make(4, 'open'), make(5, 'open')];
    assert.deepEqual(pickVaralItems(list, today).map((a) => a.id), [2, 4, 5, 3, 1]);
  });

  test('at most 6 items', () => {
    const list = Array.from({ length: 9 }, (_, i) => make(i + 1, i % 3 === 0 ? 'sold-out' : 'open'));
    const picked = pickVaralItems(list, today);
    assert.equal(picked.length, 6);
    assert.deepEqual(picked.map((a) => a.id), [2, 3, 5, 6, 8, 9]);
  });

  test('fewer than 2 published activities → empty (the section stays hidden)', () => {
    assert.deepEqual(pickVaralItems([], today), []);
    assert.deepEqual(pickVaralItems([make(1, 'open')], today), []);
    assert.equal(pickVaralItems([make(1, 'ended'), make(2, 'sold-out')], today).length, 2);
    assert.deepEqual(pickVaralItems(null, today), []);
  });
});
