// T10: activities in the admin (create, full-replacement PUT, status) + validation rules.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import {
  createActivityRepository, createCategoryRepository, createInstructorRepository,
} from '../../src/modules/activities/repository.js';
import { createActivity, updateActivity } from '../../src/modules/activities/service.js';
import { parseActivityInput, weekdaysBetween } from '../../src/modules/activities/validation.js';
import { ConflictError, ValidationError } from '../../src/lib/errors.js';

// 2026-12-05 is a Saturday (weekday 6); 2026-12-07 is a Monday.
const base = (overrides = {}) => ({
  title: 'Oficina de Violão',
  description: 'Para iniciantes.',
  type: 'workshop',
  location: 'Sala 2',
  startDate: '2026-12-07',
  endDate: '2027-02-26',
  capacity: 20,
  minAge: 12,
  schedules: [
    { weekday: 4, startTime: '14:00', endTime: '16:00' },
    { weekday: 2, startTime: '14:00', endTime: '16:00' },
  ],
  ...overrides,
});

const fieldsOf = (fn) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof ValidationError) return err.fields;
    throw err;
  }
  return {};
};

describe('parseActivityInput (pure validation)', () => {
  const input = (overrides) => ({ categoryId: 1, ...base(overrides) });

  test('accepts a valid body and ignores fields outside the schema', () => {
    const parsed = parseActivityInput({ ...input(), id: 9, status: 'published', createdAt: 'x' });
    assert.deepEqual(Object.keys(parsed).sort(), [
      'capacity', 'categoryId', 'description', 'endDate', 'instructorId', 'location',
      'minAge', 'schedules', 'startDate', 'title', 'type',
    ]);
    assert.equal(parsed.instructorId, null);
    assert.deepEqual(parsed.schedules[0], { weekday: 4, startTime: '14:00', endTime: '16:00' });
  });

  test('criterion 5: end before start, capacity 0, schedule ending before it starts → fields', () => {
    const fields = fieldsOf(() => parseActivityInput(input({
      startDate: '2026-12-10', endDate: '2026-12-09', capacity: 0,
      schedules: [{ weekday: 4, startTime: '16:00', endTime: '14:00' }],
    })));
    assert.ok(fields.endDate);
    assert.ok(fields.capacity);
    assert.ok(fields['schedules.0.endTime']);
  });

  test('collects every field error at once', () => {
    const fields = fieldsOf(() => parseActivityInput({
      title: 'Ab', type: 'show', categoryId: 'x', startDate: '2026-02-30', endDate: '',
      capacity: 501, minAge: 121, schedules: [],
    }));
    for (const key of ['title', 'type', 'categoryId', 'startDate', 'endDate', 'capacity', 'minAge', 'schedules']) {
      assert.ok(fields[key], `missing ${key}`);
    }
  });

  test('minAge is optional, 0..120', () => {
    assert.equal(parseActivityInput(input({ minAge: undefined })).minAge, null);
    assert.equal(parseActivityInput(input({ minAge: '' })).minAge, null);
    assert.equal(parseActivityInput(input({ minAge: 0 })).minAge, 0);
    assert.equal(parseActivityInput(input({ minAge: 120 })).minAge, 120);
    for (const minAge of [-1, 121, 'abc', 1.5]) {
      assert.ok(fieldsOf(() => parseActivityInput(input({ minAge }))).minAge, String(minAge));
    }
  });

  test('schedules: required list with 1 to 14 valid items', () => {
    for (const schedules of [undefined, null, [], 'seg 14h', {}]) {
      assert.ok(fieldsOf(() => parseActivityInput(input({ schedules }))).schedules, JSON.stringify(schedules));
    }
    const fifteen = Array.from({ length: 15 }, (_, i) => ({
      weekday: 1, startTime: `${String(i + 6).padStart(2, '0')}:00`, endTime: `${String(i + 6).padStart(2, '0')}:30`,
    }));
    assert.ok(fieldsOf(() => parseActivityInput(input({ schedules: fifteen }))).schedules);

    const fields = fieldsOf(() => parseActivityInput(input({
      schedules: [
        { weekday: 7, startTime: '14:00', endTime: '15:00' },
        { weekday: 2, startTime: '8:00', endTime: '24:00' },
        { weekday: 2, startTime: '10:00', endTime: '10:00' },
        'x',
      ],
    })));
    assert.ok(fields['schedules.0.weekday']);
    assert.ok(fields['schedules.1.startTime']);
    assert.ok(fields['schedules.1.endTime']);
    assert.ok(fields['schedules.2.endTime'], 'end equal to start');
    assert.ok(fields['schedules.3']);
  });

  test('D5: overlapping schedules on the same weekday are refused; back-to-back ones are fine', () => {
    const backToBack = parseActivityInput(input({
      schedules: [
        { weekday: 2, startTime: '14:00', endTime: '16:00' },
        { weekday: 2, startTime: '16:00', endTime: '18:00' },
        { weekday: 4, startTime: '15:00', endTime: '17:00' },
      ],
    }));
    assert.equal(backToBack.schedules.length, 3);

    const fields = fieldsOf(() => parseActivityInput(input({
      schedules: [
        { weekday: 2, startTime: '14:00', endTime: '16:00' },
        { weekday: 4, startTime: '14:00', endTime: '16:00' },
        { weekday: 2, startTime: '15:00', endTime: '17:00' },
      ],
    })));
    assert.deepEqual(Object.keys(fields), ['schedules.2.startTime']);
  });

  test('D1: single-day event on a Saturday accepts Saturday and refuses Friday', () => {
    const saturday = { startDate: '2026-12-05', endDate: '2026-12-05' };
    assert.equal(parseActivityInput(input({
      ...saturday, schedules: [{ weekday: 6, startTime: '19:00', endTime: '21:00' }],
    })).schedules[0].weekday, 6);
    const fields = fieldsOf(() => parseActivityInput(input({
      ...saturday, schedules: [{ weekday: 5, startTime: '19:00', endTime: '21:00' }],
    })));
    assert.ok(fields['schedules.0.weekday']);
  });

  test('D1: weekdaysBetween uses UTC, so the machine time zone never shifts the day', () => {
    const previous = process.env.TZ;
    try {
      for (const tz of ['America/Fortaleza', 'America/Sao_Paulo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
        process.env.TZ = tz;
        assert.deepEqual([...weekdaysBetween('2026-12-05', '2026-12-05')], [6], tz);
        assert.deepEqual([...weekdaysBetween('2026-12-04', '2026-12-07')].sort(), [0, 1, 5, 6], tz);
      }
    } finally {
      if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
    }
    assert.equal(weekdaysBetween('2026-12-01', '2027-01-30').size, 7);
  });
});

describe('admin activities API', () => {
  let ctx;
  let admin;
  let music;
  let theater;
  let ana;
  let inactive;
  before(async () => {
    ctx = await startTestApp();
    admin = await loginAsAdmin(ctx);
    music = (await admin.post('/api/admin/categories', { name: 'Música' })).body.data;
    theater = (await admin.post('/api/admin/categories', { name: 'Teatro' })).body.data;
    ana = (await admin.post('/api/admin/instructors', { name: 'Ana Souza', phone: '88999991234' })).body.data;
    inactive = (await admin.post('/api/admin/instructors', { name: 'Bruno Inativo' })).body.data;
    await admin.put(`/api/admin/instructors/${inactive.id}`, { name: 'Bruno Inativo', active: false });
  });
  after(() => ctx.close());

  const body = (overrides) => ({ ...base({ categoryId: music.id, instructorId: ana.id }), ...overrides });
  const create = async (overrides) => {
    const res = await admin.post('/api/admin/activities', body(overrides));
    assert.equal(res.status, 201, res.text);
    return res.body.data;
  };

  test('criterion 6: every admin activity route answers 401 without a session', async () => {
    const anonymous = ctx.client();
    for (const [method, path, payload] of [
      ['get', '/api/admin/activities'],
      ['get', '/api/admin/activities/1'],
      ['post', '/api/admin/activities', body()],
      ['put', '/api/admin/activities/1', body()],
      ['post', '/api/admin/activities/1/status', { status: 'published' }],
    ]) {
      const res = await anonymous[method](path, payload);
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    }
  });

  test('criterion 1: create with 2 schedules → 201 draft; the detail returns both, sorted', async () => {
    const res = await admin.post('/api/admin/activities', { ...body(), status: 'published', id: 999 });
    assert.equal(res.status, 201);
    const created = res.body.data;
    assert.equal(created.status, 'draft');
    assert.notEqual(created.id, 999);

    const detail = await admin.get(`/api/admin/activities/${created.id}`);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.data, created);
    assert.deepEqual(created.schedules, [
      { weekday: 2, startTime: '14:00', endTime: '16:00' },
      { weekday: 4, startTime: '14:00', endTime: '16:00' },
    ]);
    assert.deepEqual(created.category, { id: music.id, name: 'Música' });
    assert.deepEqual(created.instructor, { id: ana.id, name: 'Ana Souza' });
    assert.equal('phone' in created.instructor, false);
    for (const key of ['title', 'description', 'type', 'location', 'startDate', 'endDate', 'capacity', 'minAge']) {
      assert.equal(created[key], body()[key], key);
    }
    assert.match(created.createdAt, /^\d{4}-\d{2}-\d{2}T/);
  });

  test('a single-day event (start = end) without instructor or optional fields', async () => {
    const created = await create({
      type: 'event', startDate: '2026-12-05', endDate: '2026-12-05', instructorId: null,
      description: '', location: null, minAge: undefined,
      schedules: [{ weekday: 6, startTime: '19:00', endTime: '21:00' }],
    });
    assert.equal(created.instructor, null);
    assert.equal(created.description, null);
    assert.equal(created.location, null);
    assert.equal(created.minAge, null);
  });

  test('validation errors → 400 VALIDATION_ERROR with fields, nothing saved', async () => {
    const before = (await admin.get('/api/admin/activities')).body.data.length;
    const res = await admin.post('/api/admin/activities', body({ endDate: '2026-12-01', capacity: 0, schedules: [] }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['capacity', 'endDate', 'schedules']);
    assert.equal((await admin.get('/api/admin/activities')).body.data.length, before);
  });

  test('unknown category, unknown instructor and inactive instructor → 400 with the field', async () => {
    let res = await admin.post('/api/admin/activities', body({ categoryId: 9999 }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.categoryId);
    res = await admin.post('/api/admin/activities', body({ instructorId: 9999 }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.instructorId);
    res = await admin.post('/api/admin/activities', body({ instructorId: inactive.id }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.instructorId);
  });

  test('list returns every status ordered by start date', async () => {
    const later = await create({ title: 'Curso Tardio', startDate: '2027-03-01', endDate: '2027-03-31' });
    const earlier = await create({ title: 'Curso Cedo', startDate: '2026-12-01', endDate: '2026-12-31' });
    await admin.post(`/api/admin/activities/${earlier.id}/status`, { status: 'cancelled' });
    const list = (await admin.get('/api/admin/activities')).body.data;
    const dates = list.map((a) => a.startDate);
    assert.deepEqual(dates, [...dates].sort());
    assert.ok(list.some((a) => a.id === earlier.id && a.status === 'cancelled'));
    assert.ok(list.some((a) => a.id === later.id && a.status === 'draft'));
    assert.ok(list.every((a) => Array.isArray(a.schedules) && a.schedules.length > 0));
  });

  describe('PUT (full replacement)', () => {
    test('replaces the schedules and every field, and bumps updatedAt', async () => {
      const created = await create();
      await sleep(5);
      const res = await admin.put(`/api/admin/activities/${created.id}`, body({
        title: 'Violão Avançado', categoryId: theater.id, capacity: 10,
        schedules: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }],
      }));
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.title, 'Violão Avançado');
      assert.equal(res.body.data.category.name, 'Teatro');
      assert.deepEqual(res.body.data.schedules, [{ weekday: 1, startTime: '09:00', endTime: '11:00' }]);
      assert.equal(res.body.data.createdAt, created.createdAt);
      assert.ok(res.body.data.updatedAt > created.updatedAt);
      assert.deepEqual((await admin.get(`/api/admin/activities/${created.id}`)).body.data, res.body.data);
    });

    test('clears description, location, instructorId and minAge (null or empty string → null)', async () => {
      const created = await create();
      const res = await admin.put(`/api/admin/activities/${created.id}`, body({
        description: '', location: '   ', instructorId: null, minAge: null,
      }));
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.description, null);
      assert.equal(res.body.data.location, null);
      assert.equal(res.body.data.instructor, null);
      assert.equal(res.body.data.minAge, null);
      const again = await admin.put(`/api/admin/activities/${created.id}`, body({ instructorId: '', minAge: '' }));
      assert.equal(again.status, 200, again.text);
      assert.equal(again.body.data.instructor, null);
      assert.equal(again.body.data.minAge, null);
    });

    test('D2: keeps an instructor deactivated after being linked, but refuses linking a new inactive one', async () => {
      const carla = (await admin.post('/api/admin/instructors', { name: 'Carla Lima' })).body.data;
      const created = await create({ instructorId: carla.id });
      await admin.put(`/api/admin/instructors/${carla.id}`, { name: 'Carla Lima', active: false });

      const keep = await admin.put(`/api/admin/activities/${created.id}`, body({ instructorId: carla.id, capacity: 15 }));
      assert.equal(keep.status, 200, keep.text);
      assert.equal(keep.body.data.instructor.id, carla.id);

      const other = await create();
      const link = await admin.put(`/api/admin/activities/${other.id}`, body({ instructorId: carla.id }));
      assert.equal(link.status, 400);
      assert.ok(link.body.error.fields.instructorId);
    });

    test('status is not changed by PUT', async () => {
      const created = await create();
      const res = await admin.put(`/api/admin/activities/${created.id}`, body({ status: 'published' }));
      assert.equal(res.body.data.status, 'draft');
    });

    test('D4: PUT on a cancelled activity → 409 ACTIVITY_CANCELLED', async () => {
      const created = await create();
      await admin.post(`/api/admin/activities/${created.id}/status`, { status: 'cancelled' });
      const res = await admin.put(`/api/admin/activities/${created.id}`, body());
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'ACTIVITY_CANCELLED');
    });

    test('unknown or malformed :id → 404', async () => {
      for (const id of ['999999', 'abc', '0']) {
        assert.equal((await admin.get(`/api/admin/activities/${id}`)).status, 404, id);
        assert.equal((await admin.put(`/api/admin/activities/${id}`, body())).status, 404, id);
        assert.equal((await admin.post(`/api/admin/activities/${id}/status`, { status: 'draft' })).status, 404, id);
      }
    });
  });

  describe('capacity and transactions', () => {
    const repos = () => ({
      activities: createActivityRepository(ctx.db),
      categories: createCategoryRepository(ctx.db),
      instructors: createInstructorRepository(ctx.db),
    });

    test('countActiveEnrollments is 0 until the enrollments module exists', async () => {
      const created = await create();
      assert.equal(repos().activities.countActiveEnrollments(created.id), 0);
    });

    test('CAPACITY_BELOW_ENROLLED when the new capacity is below the active enrollments', async () => {
      const created = await create({ capacity: 20 });
      const r = repos();
      const withFive = { ...r, activities: { ...r.activities, countActiveEnrollments: () => 5 } };
      assert.throws(
        () => updateActivity(withFive, created.id, body({ capacity: 4 })),
        (err) => err instanceof ConflictError && err.code === 'CAPACITY_BELOW_ENROLLED',
      );
      assert.equal(updateActivity(withFive, created.id, body({ capacity: 5 })).capacity, 5);
    });

    test('a failure while saving schedules rolls back the whole create', () => {
      const r = repos();
      const countRows = () => ctx.db.prepare('SELECT count(*) AS n FROM activities').get().n;
      const before = countRows();
      let calls = 0;
      const failing = {
        ...r,
        activities: {
          ...r.activities,
          insertSchedule: (...args) => {
            calls += 1;
            if (calls === 2) throw new Error('disk full');
            return r.activities.insertSchedule(...args);
          },
        },
      };
      assert.throws(() => createActivity(failing, body()), /disk full/);
      assert.equal(countRows(), before);
      assert.equal(ctx.db.isTransaction, false);
    });

    test('a failure while saving schedules rolls back the whole update', async () => {
      const created = await create();
      const r = repos();
      let calls = 0;
      const failing = {
        ...r,
        activities: {
          ...r.activities,
          insertSchedule: (...args) => {
            calls += 1;
            if (calls === 2) throw new Error('disk full');
            return r.activities.insertSchedule(...args);
          },
        },
      };
      assert.throws(() => updateActivity(failing, created.id, body({
        title: 'Não deve gravar',
        schedules: [
          { weekday: 1, startTime: '08:00', endTime: '09:00' },
          { weekday: 3, startTime: '08:00', endTime: '09:00' },
        ],
      })), /disk full/);
      const after = (await admin.get(`/api/admin/activities/${created.id}`)).body.data;
      assert.deepEqual(after, created);
    });
  });

  describe('status (D3)', () => {
    const setStatus = (id, status) => admin.post(`/api/admin/activities/${id}/status`, { status });

    test('draft → published → draft → cancelled', async () => {
      const { id } = await create();
      for (const status of ['published', 'draft', 'published', 'cancelled']) {
        const res = await setStatus(id, status);
        assert.equal(res.status, 200, `${status}: ${res.text}`);
        assert.equal(res.body.data.status, status);
      }
    });

    test('draft → cancelled', async () => {
      const { id } = await create();
      assert.equal((await setStatus(id, 'cancelled')).body.data.status, 'cancelled');
    });

    test('same status → 200 without change', async () => {
      const created = await create();
      const res = await setStatus(created.id, 'draft');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, created);
      await setStatus(created.id, 'cancelled');
      assert.equal((await setStatus(created.id, 'cancelled')).status, 200);
    });

    test('cancelled is final → 409 INVALID_STATUS_TRANSITION', async () => {
      const { id } = await create();
      await setStatus(id, 'cancelled');
      for (const status of ['draft', 'published']) {
        const res = await setStatus(id, status);
        assert.equal(res.status, 409, status);
        assert.equal(res.body.error.code, 'INVALID_STATUS_TRANSITION');
      }
    });

    test('invalid status → 400 with fields.status', async () => {
      const { id } = await create();
      for (const status of ['foo', undefined, 'PUBLISHED']) {
        const res = await setStatus(id, status);
        assert.equal(res.status, 400, String(status));
        assert.ok(res.body.error.fields.status);
      }
    });
  });
});
