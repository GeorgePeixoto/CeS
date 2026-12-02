// T11: public catalog API (only published activities, no instructor contacts, seats).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import { createActivityRepository, toPublicActivity } from '../../src/modules/activities/repository.js';

// 2026-12-07 is a Monday; weekdays 2 and 4 (Tue/Thu) happen in the period.
const activity = (overrides = {}) => ({
  title: 'Oficina de Violão',
  description: 'Acordes básicos para iniciantes.',
  type: 'workshop',
  location: 'Sala 2',
  startDate: '2026-12-07',
  endDate: '2027-02-26',
  capacity: 20,
  minAge: 12,
  schedules: [{ weekday: 2, startTime: '14:00', endTime: '16:00' }],
  ...overrides,
});

/** Wraps a DatabaseSync so every statement execution (all/get/run) is counted. */
function countingDb(db) {
  let executions = 0;
  const wrapStatement = (statement) => new Proxy(statement, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      if (['all', 'get', 'run', 'iterate'].includes(key)) {
        return (...args) => { executions += 1; return value.apply(target, args); };
      }
      return value.bind(target);
    },
  });
  const proxy = new Proxy(db, {
    get(target, key) {
      if (key === 'prepare') return (sql) => wrapStatement(target.prepare(sql));
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { db: proxy, executions: () => executions };
}

describe('public catalog API', () => {
  let ctx;
  let admin;
  let anonymous;
  let music;
  let theater;
  let ana;

  const create = async (overrides) => {
    const res = await admin.post('/api/admin/activities', activity({ categoryId: music.id, ...overrides }));
    assert.equal(res.status, 201, res.text);
    return res.body.data;
  };
  const setStatus = async (id, status) => {
    const res = await admin.post(`/api/admin/activities/${id}/status`, { status });
    assert.equal(res.status, 200, res.text);
  };
  const publish = async (overrides) => {
    const created = await create(overrides);
    await setStatus(created.id, 'published');
    return created;
  };
  const list = async (query = '') => {
    const res = await anonymous.get(`/api/activities${query}`);
    assert.equal(res.status, 200, res.text);
    return res.body.data;
  };

  before(async () => {
    ctx = await startTestApp();
    admin = await loginAsAdmin(ctx);
    anonymous = ctx.client();
    music = (await admin.post('/api/admin/categories', { name: 'Música' })).body.data;
    theater = (await admin.post('/api/admin/categories', { name: 'Teatro' })).body.data;
    ana = (await admin.post('/api/admin/instructors', {
      name: 'Ana Souza', bio: 'Violonista e arte-educadora.', phone: '88999991234', email: 'ana@exemplo.com',
    })).body.data;
  });
  after(() => ctx.close());

  test('criterion 2: draft is hidden (list and 404 detail); published appears; cancelled leaves again', async () => {
    const draft = await create({ title: 'Rascunho de Percussão' });
    assert.equal((await list()).some((a) => a.id === draft.id), false);
    assert.equal((await anonymous.get(`/api/activities/${draft.id}`)).status, 404);

    await setStatus(draft.id, 'published');
    assert.equal((await list()).some((a) => a.id === draft.id), true);
    assert.equal((await anonymous.get(`/api/activities/${draft.id}`)).status, 200);

    await setStatus(draft.id, 'cancelled');
    assert.equal((await list()).some((a) => a.id === draft.id), false);
    const res = await anonymous.get(`/api/activities/${draft.id}`);
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('criterion 3: q ignores case in title and description; category and type filter', async () => {
    const violao = await publish({ title: 'Oficina de VIOLÃO', instructorId: ana.id });
    const palco = await publish({
      title: 'Curso de Palco', description: 'Expressão corporal e violão cênico.',
      type: 'course', categoryId: theater.id,
    });

    const byTitleOrDescription = (await list('?q=viol%C3%A3o')).map((a) => a.id);
    assert.ok(byTitleOrDescription.includes(violao.id));
    assert.ok(byTitleOrDescription.includes(palco.id));

    const onlyTheater = await list(`?category=${theater.id}`);
    assert.ok(onlyTheater.length > 0);
    assert.ok(onlyTheater.every((a) => a.category.id === theater.id));

    const courses = await list('?type=course');
    assert.ok(courses.some((a) => a.id === palco.id));
    assert.ok(courses.every((a) => a.type === 'course'));

    assert.deepEqual((await list(`?q=palco&category=${music.id}`)), []);
    assert.deepEqual(await list('?category=999999'), []);
    assert.deepEqual(await list('?q=inexistente-xyz'), []);
  });

  test('ordered by start date', async () => {
    const later = await publish({ title: 'Mostra de Fim de Ano', startDate: '2026-12-19', endDate: '2026-12-19',
      schedules: [{ weekday: 6, startTime: '18:00', endTime: '21:00' }] });
    const earlier = await publish({ title: 'Roda de Choro', startDate: '2026-12-01', endDate: '2026-12-31' });
    const ids = (await list()).map((a) => a.id);
    assert.ok(ids.indexOf(earlier.id) < ids.indexOf(later.id));
    const dates = (await list()).map((a) => a.startDate);
    assert.deepEqual(dates, [...dates].sort());
  });

  test('criterion 4: instructor phone and e-mail never reach the public API', async () => {
    const created = await publish({ title: 'Violão Popular', instructorId: ana.id });

    const listRes = await anonymous.get('/api/activities');
    const detailRes = await anonymous.get(`/api/activities/${created.id}`);
    for (const res of [listRes, detailRes]) {
      assert.doesNotMatch(res.text, /88999991234|ana@exemplo\.com|"phone"|"email"/);
    }

    const item = listRes.body.data.find((a) => a.id === created.id);
    assert.deepEqual(item.instructor, { name: 'Ana Souza' });
    assert.deepEqual(detailRes.body.data.instructor, { name: 'Ana Souza', bio: 'Violonista e arte-educadora.' });
  });

  test('item shape: only public fields, with seats and schedules', async () => {
    const created = await publish({ title: 'Teatro de Bonecos', categoryId: theater.id });
    const item = (await list()).find((a) => a.id === created.id);
    assert.deepEqual(Object.keys(item).sort(), [
      'capacity', 'category', 'description', 'endDate', 'id', 'instructor', 'location', 'minAge',
      'schedules', 'seatsAvailable', 'soldOut', 'startDate', 'title', 'type',
    ]);
    assert.equal(item.instructor, null);
    assert.deepEqual(item.category, { id: theater.id, name: 'Teatro' });
    assert.deepEqual(item.schedules, [{ weekday: 2, startTime: '14:00', endTime: '16:00' }]);
    assert.equal(item.seatsAvailable, 20);
    assert.equal(item.soldOut, false);

    const detail = (await anonymous.get(`/api/activities/${created.id}`)).body.data;
    assert.deepEqual(detail, item);
  });

  test('invalid filters → 400 VALIDATION_ERROR with fields, never 500', async () => {
    for (const [query, field] of [
      ['?category=abc', 'category'],
      ['?category=0', 'category'],
      ['?category=-1', 'category'],
      ['?category=1.5', 'category'],
      ['?category=99999999999999999999', 'category'],
      ['?category=1&category=2', 'category'],
      ['?type=show', 'type'],
      ['?type=workshop&type=course', 'type'],
      [`?q=${'a'.repeat(101)}`, 'q'],
      ['?q=a&q=b', 'q'],
    ]) {
      const res = await anonymous.get(`/api/activities${query}`);
      assert.equal(res.status, 400, query);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR', query);
      assert.ok(res.body.error.fields[field], `${query} → fields.${field}`);
    }
    for (const query of ['?q=', '?category=', '?type=', '?q=%20%20', '?outro=1']) {
      assert.equal((await anonymous.get(`/api/activities${query}`)).status, 200, query);
    }
  });

  test('unknown or malformed :id → 404', async () => {
    for (const id of ['999999', 'abc', '0', '-1', '1.5', '1e3']) {
      const res = await anonymous.get(`/api/activities/${id}`);
      assert.equal(res.status, 404, id);
    }
  });

  test('no N+1: the list runs the same number of queries for 1 or many activities', async () => {
    const counted = countingDb(ctx.db);
    const repo = createActivityRepository(counted.db);
    const runList = () => {
      const before = counted.executions();
      repo.listPublished({ categoryId: null, type: null });
      return counted.executions() - before;
    };
    const few = runList();
    for (let i = 0; i < 4; i += 1) await publish({ title: `Turma extra ${i + 1}`, instructorId: ana.id });
    assert.equal(runList(), few);
    assert.ok(few <= 3, `list used ${few} queries`);
  });

  test('admin list and detail also carry seatsAvailable (capacity until enrollments exist)', async () => {
    const created = await create({ capacity: 7 });
    assert.equal(created.seatsAvailable, 7);
    const detail = (await admin.get(`/api/admin/activities/${created.id}`)).body.data;
    assert.equal(detail.seatsAvailable, 7);
    const row = (await admin.get('/api/admin/activities')).body.data.find((a) => a.id === created.id);
    assert.equal(row.seatsAvailable, 7);
  });
});

describe('toPublicActivity (pure mapping)', () => {
  const row = {
    id: 1, title: 'Oficina', description: null, type: 'workshop', category_id: 2, category_name: 'Dança',
    instructor_id: 3, instructor_name: 'Bia', instructor_bio: 'Bailarina.', location: null,
    start_date: '2026-12-07', end_date: '2026-12-07', capacity: 10, min_age: null, status: 'published',
  };

  test('soldOut when every seat is taken; seats never go below zero', () => {
    assert.equal(toPublicActivity(row, [], 9).soldOut, false);
    assert.equal(toPublicActivity(row, [], 9).seatsAvailable, 1);
    assert.equal(toPublicActivity(row, [], 10).soldOut, true);
    assert.equal(toPublicActivity(row, [], 12).seatsAvailable, 0);
  });

  test('bio only when asked (detail); never phone or e-mail', () => {
    assert.deepEqual(toPublicActivity(row, [], 0).instructor, { name: 'Bia' });
    assert.deepEqual(toPublicActivity(row, [], 0, { withBio: true }).instructor, { name: 'Bia', bio: 'Bailarina.' });
  });
});
