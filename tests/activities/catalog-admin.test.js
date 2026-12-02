// T9: categories and instructors (admin API + public category list) and migration 004.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import { createCategoryRepository } from '../../src/modules/activities/repository.js';
import { createCategory, updateCategory } from '../../src/modules/activities/service.js';
import { ConflictError } from '../../src/lib/errors.js';

const INSTRUCTOR = {
  name: 'Ana Souza', bio: 'Violonista.', phone: '(88) 99999-1234', email: 'Ana@Exemplo.com',
};

describe('migration 004_activities', () => {
  let ctx;
  before(async () => { ctx = await startTestApp(); });
  after(() => ctx.close());

  test('creates the four tables and the indexes', () => {
    const names = (type) => ctx.db.prepare('SELECT name FROM sqlite_master WHERE type = ?')
      .all(type).map((r) => r.name);
    for (const table of ['categories', 'instructors', 'activities', 'activity_schedules']) {
      assert.ok(names('table').includes(table), table);
    }
    const indexed = ctx.db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL")
      .all().map(({ name, tbl_name: table }) => {
        const columns = ctx.db.prepare(`PRAGMA index_info('${name}')`).all().map((c) => c.name);
        return `${table}(${columns.join(',')})`;
      });
    for (const expected of [
      'activities(category_id)', 'activities(instructor_id)',
      'activities(status,start_date)', 'activity_schedules(activity_id)',
    ]) {
      assert.ok(indexed.includes(expected), `missing index ${expected}: ${indexed}`);
    }
  });

  test('foreign keys reject an activity with a missing category', () => {
    assert.throws(() => ctx.db.prepare(`INSERT INTO activities
      (title, type, category_id, start_date, end_date, capacity) VALUES ('X', 'event', 999, '2026-12-01', '2026-12-01', 10)`).run(),
    /FOREIGN KEY/);
  });
});

describe('admin categories and instructors', () => {
  let ctx;
  let admin;
  before(async () => {
    ctx = await startTestApp();
    admin = await loginAsAdmin(ctx);
  });
  after(() => ctx.close());

  test('every admin route answers 401 without a session', async () => {
    const anonymous = ctx.client();
    const calls = [
      ['get', '/api/admin/categories'],
      ['post', '/api/admin/categories', { name: 'Música' }],
      ['put', '/api/admin/categories/1', { name: 'Música' }],
      ['get', '/api/admin/instructors'],
      ['post', '/api/admin/instructors', INSTRUCTOR],
      ['get', '/api/admin/instructors/1'],
      ['put', '/api/admin/instructors/1', { ...INSTRUCTOR, active: true }],
    ];
    for (const [method, path, body] of calls) {
      const res = await anonymous[method](path, body);
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    }
  });

  describe('categories', () => {
    test('create → 201, then listed in the admin and in the public list (sorted by name)', async () => {
      const teatro = await admin.post('/api/admin/categories', { name: '  Teatro  ' });
      assert.equal(teatro.status, 201);
      assert.deepEqual(Object.keys(teatro.body.data).sort(), ['id', 'name']);
      assert.equal(teatro.body.data.name, 'Teatro');
      await admin.post('/api/admin/categories', { name: 'Dança' });

      const adminList = await admin.get('/api/admin/categories');
      assert.equal(adminList.status, 200);
      const pub = await ctx.client().get('/api/categories');
      assert.equal(pub.status, 200);
      assert.deepEqual(pub.body.data.map((c) => c.name), ['Dança', 'Teatro']);
      assert.deepEqual(adminList.body.data, pub.body.data);
    });

    test('update → 200; keeping its own name is not a conflict', async () => {
      const { body } = await admin.post('/api/admin/categories', { name: 'Artes' });
      const renamed = await admin.put(`/api/admin/categories/${body.data.id}`, { name: 'Artes Visuais' });
      assert.equal(renamed.status, 200);
      assert.deepEqual(renamed.body.data, { id: body.data.id, name: 'Artes Visuais' });
      const same = await admin.put(`/api/admin/categories/${body.data.id}`, { name: 'ARTES VISUAIS' });
      assert.equal(same.status, 200);
      assert.equal(same.body.data.name, 'ARTES VISUAIS');
    });

    test('duplicate names → 409 CATEGORY_NAME_TAKEN, ignoring case even on accented letters', async () => {
      assert.equal((await admin.post('/api/admin/categories', { name: 'Música' })).status, 201);
      for (const name of ['música', 'MÚSICA']) {
        const res = await admin.post('/api/admin/categories', { name });
        assert.equal(res.status, 409, name);
        assert.equal(res.body.error.code, 'CATEGORY_NAME_TAKEN');
      }
      // accents are not ignored: "Musica" is a different name
      assert.equal((await admin.post('/api/admin/categories', { name: 'Musica' })).status, 201);

      const { body } = await admin.post('/api/admin/categories', { name: 'Circo' });
      const clash = await admin.put(`/api/admin/categories/${body.data.id}`, { name: 'teatro' });
      assert.equal(clash.status, 409);
      assert.equal(clash.body.error.code, 'CATEGORY_NAME_TAKEN');
    });

    test('a UNIQUE error from SQLite also becomes 409 CATEGORY_NAME_TAKEN', async () => {
      const repo = createCategoryRepository(ctx.db);
      repo.create('Cinema');
      const blind = { ...repo, list: () => [] }; // skips the service check, so SQLite has to refuse
      await assert.rejects(
        async () => createCategory(blind, { name: 'cinema' }),
        (err) => err instanceof ConflictError && err.code === 'CATEGORY_NAME_TAKEN',
      );
      const other = repo.create('Fotografia');
      await assert.rejects(
        async () => updateCategory(blind, other.id, { name: 'CINEMA' }),
        (err) => err instanceof ConflictError && err.code === 'CATEGORY_NAME_TAKEN',
      );
    });

    test('invalid names → 400 with fields.name', async () => {
      for (const name of [undefined, '', '   ', 'A', 'x'.repeat(61), 42]) {
        const res = await admin.post('/api/admin/categories', { name });
        assert.equal(res.status, 400, String(name));
        assert.equal(res.body.error.code, 'VALIDATION_ERROR');
        assert.equal(typeof res.body.error.fields.name, 'string');
      }
      assert.equal((await admin.post('/api/admin/categories', { name: 'x'.repeat(60) })).status, 201);
    });

    test('unknown or malformed :id → 404', async () => {
      for (const id of ['999999', 'abc', '0', '1.5', '99999999999999999999']) {
        const res = await admin.put(`/api/admin/categories/${id}`, { name: 'Nova' });
        assert.equal(res.status, 404, id);
        assert.equal(res.body.error.code, 'NOT_FOUND');
      }
    });

    test('there is no DELETE', async () => {
      const { body } = await admin.post('/api/admin/categories', { name: 'Poesia' });
      assert.equal((await admin.delete(`/api/admin/categories/${body.data.id}`)).status, 404);
    });
  });

  describe('instructors', () => {
    test('create → 201 active, phone stored as digits and e-mail lowercased', async () => {
      const res = await admin.post('/api/admin/instructors', INSTRUCTOR);
      assert.equal(res.status, 201);
      assert.deepEqual(res.body.data, {
        id: res.body.data.id, name: 'Ana Souza', bio: 'Violonista.',
        phone: '88999991234', email: 'ana@exemplo.com', active: true,
      });
      const one = await admin.get(`/api/admin/instructors/${res.body.data.id}`);
      assert.equal(one.status, 200);
      assert.deepEqual(one.body.data, res.body.data);
    });

    test('optional fields may be omitted (null)', async () => {
      const res = await admin.post('/api/admin/instructors', { name: 'Bia Lima' });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.bio, null);
      assert.equal(res.body.data.phone, null);
      assert.equal(res.body.data.email, null);
    });

    test('ignores fields outside the schema (no mass assignment)', async () => {
      const res = await admin.post('/api/admin/instructors', {
        ...INSTRUCTOR, id: 999, active: false, extra: 'x',
      });
      assert.equal(res.status, 201);
      assert.notEqual(res.body.data.id, 999);
      assert.equal(res.body.data.active, true);
      assert.equal('extra' in res.body.data, false);
    });

    test('invalid input → 400 with fields', async () => {
      const res = await admin.post('/api/admin/instructors', {
        name: 'Al', phone: '1234', email: 'ana@', bio: 'x'.repeat(1001),
      });
      assert.equal(res.status, 400);
      assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['bio', 'email', 'name', 'phone']);
      assert.equal((await admin.post('/api/admin/instructors', { name: 'x'.repeat(121) })).status, 400);
      assert.equal((await admin.post('/api/admin/instructors', [])).status, 400);
    });

    test('same name twice is allowed', async () => {
      assert.equal((await admin.post('/api/admin/instructors', { name: 'Carlos Melo' })).status, 201);
      assert.equal((await admin.post('/api/admin/instructors', { name: 'Carlos Melo' })).status, 201);
    });

    test('PUT replaces everything; empty bio/phone/email ("" or null) become null', async () => {
      const { body } = await admin.post('/api/admin/instructors', INSTRUCTOR);
      const id = body.data.id;
      const res = await admin.put(`/api/admin/instructors/${id}`, {
        name: 'Ana S.', bio: '', phone: null, email: '   ', active: true,
      });
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, { id, name: 'Ana S.', bio: null, phone: null, email: null, active: true });
      assert.deepEqual((await admin.get(`/api/admin/instructors/${id}`)).body.data, res.body.data);

      const omitted = await admin.put(`/api/admin/instructors/${id}`, { name: 'Ana S.', active: true });
      assert.equal(omitted.status, 200);
    });

    test('PUT requires active as a real boolean', async () => {
      const { body } = await admin.post('/api/admin/instructors', { name: 'Davi Rocha' });
      for (const active of [undefined, 'false', 0, 1, null]) {
        const res = await admin.put(`/api/admin/instructors/${body.data.id}`, { name: 'Davi Rocha', active });
        assert.equal(res.status, 400, String(active));
        assert.equal(typeof res.body.error.fields.active, 'string');
      }
    });

    test('deactivating keeps the instructor in the admin list, active ones first then by name', async () => {
      const zeca = (await admin.post('/api/admin/instructors', { name: 'Aaron Inativo' })).body.data;
      const res = await admin.put(`/api/admin/instructors/${zeca.id}`, { name: 'Aaron Inativo', active: false });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.active, false);

      const list = (await admin.get('/api/admin/instructors')).body.data;
      assert.ok(list.some((i) => i.id === zeca.id && i.active === false));
      const firstInactive = list.findIndex((i) => !i.active);
      assert.ok(list.slice(firstInactive).every((i) => !i.active), 'inactive instructors come last');
      const activeNames = list.filter((i) => i.active).map((i) => i.name);
      assert.deepEqual(activeNames, [...activeNames].sort((a, b) => a.localeCompare(b, 'pt-BR')));
    });

    test('unknown or malformed :id → 404', async () => {
      for (const id of ['999999', 'abc', '0', '-1']) {
        assert.equal((await admin.get(`/api/admin/instructors/${id}`)).status, 404, id);
        const res = await admin.put(`/api/admin/instructors/${id}`, { name: 'Nome Ok', active: true });
        assert.equal(res.status, 404, id);
      }
    });
  });
});
