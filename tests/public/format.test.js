// Display helpers of the catalog cards (public/js/format.js runs in the browser and in Node).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryClass, dateBlock, enrollmentState, occupancyMeter } from '../../public/js/format.js';

describe('categoryClass', () => {
  test('maps the four categories ignoring case, accents and extra spaces', () => {
    assert.equal(categoryClass('Música'), 'cat-musica');
    assert.equal(categoryClass('musica'), 'cat-musica');
    assert.equal(categoryClass('  MÚSICA '), 'cat-musica');
    assert.equal(categoryClass('Teatro'), 'cat-teatro');
    assert.equal(categoryClass('Dança'), 'cat-danca');
    assert.equal(categoryClass('DANCA'), 'cat-danca');
    assert.equal(categoryClass('Artes Visuais'), 'cat-artes-visuais');
    assert.equal(categoryClass('artes   visuais'), 'cat-artes-visuais');
  });

  test('any other name (or nothing) gets the neutral class, never raw text', () => {
    for (const name of ['Literatura', 'Música Erudita', '"><script>', '', null, undefined, 42]) {
      assert.equal(categoryClass(name), 'cat-outra', String(name));
    }
  });
});

describe('dateBlock', () => {
  test('splits an ISO date into day and short pt-BR month', () => {
    assert.deepEqual(dateBlock('2026-12-07'), { day: '07', month: 'dez' });
    assert.deepEqual(dateBlock('2027-01-31'), { day: '31', month: 'jan' });
    assert.deepEqual(dateBlock('2026-03-01'), { day: '01', month: 'mar' });
  });

  test('invalid input gives null', () => {
    for (const bad of [null, undefined, '', '2026-13-01', '07/12/2026', 'abc']) {
      assert.equal(dateBlock(bad), null, String(bad));
    }
  });
});

describe('occupancyMeter', () => {
  test('filled seats with warning thresholds at 60% and 85% of the capacity', () => {
    assert.deepEqual(occupancyMeter(7, 15), { value: 8, max: 15, low: 9, high: 12.75 });
    assert.deepEqual(occupancyMeter(0, 3), { value: 3, max: 3, low: 1.8, high: 2.55 });
    assert.deepEqual(occupancyMeter(60, 60), { value: 0, max: 60, low: 36, high: 51 });
  });

  test('never outside 0..capacity, and null without a valid capacity', () => {
    assert.equal(occupancyMeter(-2, 10).value, 10);
    assert.equal(occupancyMeter(12, 10).value, 0);
    for (const capacity of [0, -1, null, undefined, Number.NaN]) {
      assert.equal(occupancyMeter(1, capacity), null, String(capacity));
    }
  });
});

describe('enrollmentState', () => {
  const today = '2026-12-02';
  test('ended when the end date is before today (same rule as the server), even if sold out', () => {
    assert.equal(enrollmentState({ endDate: '2026-12-01', soldOut: false }, today), 'ended');
    assert.equal(enrollmentState({ endDate: '2026-11-22', soldOut: true }, today), 'ended');
  });

  test('the last day still accepts enrollments', () => {
    assert.equal(enrollmentState({ endDate: today, soldOut: false }, today), 'open');
  });

  test('sold out or open otherwise', () => {
    assert.equal(enrollmentState({ endDate: '2026-12-28', soldOut: true }, today), 'sold-out');
    assert.equal(enrollmentState({ endDate: '2027-01-06', soldOut: false }, today), 'open');
  });
});
