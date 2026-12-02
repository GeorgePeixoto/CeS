// Shared setup for the enrollments tests: dates relative to "today" in Fortaleza, so the
// suite keeps passing on any day, plus helpers that create data through the admin API.
import assert from 'node:assert/strict';
import { todayInFortaleza, addDays, weekdayOf } from '../../src/lib/dates.js';

export const today = todayInFortaleza();

/** A date `years` years before today (same month/day), e.g. for an exact age. */
export function yearsAgo(years, from = today) {
  const [y, m, d] = from.split('-');
  return `${Number(y) - years}-${m}-${m === '02' && d === '29' ? '28' : d}`;
}

/** Valid activity body that runs from `startOffset` to `endOffset` days from today. */
export function activityBody(categoryId, { startOffset = 0, endOffset = 60, ...overrides } = {}) {
  const startDate = addDays(today, startOffset);
  return {
    title: 'Oficina de Violão',
    type: 'workshop',
    categoryId,
    startDate,
    endDate: addDays(today, endOffset),
    capacity: 20,
    schedules: [{ weekday: weekdayOf(startDate), startTime: '14:00', endTime: '16:00' }],
    ...overrides,
  };
}

/** Adult with valid data; pass overrides for minors, other names, etc. */
export function person(overrides = {}) {
  return {
    name: 'Maria da Silva',
    phone: '(88) 99876-5432',
    email: 'maria@exemplo.com',
    birthDate: yearsAgo(30),
    consent: true,
    ...overrides,
  };
}

export async function setupCatalog(admin) {
  const res = await admin.post('/api/admin/categories', { name: 'Música' });
  assert.equal(res.status, 201, res.text);
  return res.body.data;
}

/** Creates an activity through the admin API and (by default) publishes it. */
export async function createActivity(admin, categoryId, { status = 'published', ...options } = {}) {
  const res = await admin.post('/api/admin/activities', activityBody(categoryId, options));
  assert.equal(res.status, 201, res.text);
  const activity = res.body.data;
  if (status !== 'draft') {
    assert.equal((await admin.post(`/api/admin/activities/${activity.id}/status`, { status: 'published' })).status, 200);
  }
  if (status === 'cancelled') {
    assert.equal((await admin.post(`/api/admin/activities/${activity.id}/status`, { status: 'cancelled' })).status, 200);
  }
  return activity;
}

/** Generous limits so suites with many enrollments from 127.0.0.1 are not throttled. */
export const RELAXED_LIMITS = {
  enroll: { max: 10_000, ipMax: 10_000 },
  lookup: { max: 10_000, ipMax: 10_000 },
};
