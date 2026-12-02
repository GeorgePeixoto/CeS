// T19: attendance API (SPEC-attendance criteria 2-6 plus decisions F, G, H and I).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import { addDays } from '../../src/lib/dates.js';
import { createActivityRepository } from '../../src/modules/activities/repository.js';
import { createAttendanceRepository } from '../../src/modules/attendance/repository.js';
import { saveAttendance } from '../../src/modules/attendance/service.js';
import {
  today, person, setupCatalog, createActivity, RELAXED_LIMITS,
} from '../enrollments/fixtures.js';

// Started 14 days ago, meets on today's weekday: sessions at -14, -7, today, +7 ...
const PAST = addDays(today, -14);
const LAST_WEEK = addDays(today, -7);
const NEXT_WEEK = addDays(today, 7);

describe('attendance API', () => {
  let ctx;
  let admin;
  let visitor;
  let music;
  let phoneSeq = 0;

  const nextPhone = () => `8891${String(++phoneSeq).padStart(7, '0')}`;
  const sessionsOf = (id) => admin.get(`/api/admin/activities/${id}/sessions`);
  const rollOf = (id, date) => admin.get(`/api/admin/activities/${id}/attendance?date=${date}`);
  const save = (id, date, records) => admin.put(`/api/admin/activities/${id}/attendance?date=${date}`, { records });

  /** Confirmed enrollment (in-person, by the staff); returns the admin row. */
  const confirmed = async (activityId, name) => {
    const res = await admin.post(`/api/admin/activities/${activityId}/enrollments`, person({ name, phone: nextPhone() }));
    assert.equal(res.status, 201, res.text);
    return res.body.data;
  };
  /** Pending enrollment (public form); returns the admin row. */
  const pending = async (activityId, name) => {
    const res = await visitor.post(`/api/activities/${activityId}/enrollments`, person({ name, phone: nextPhone() }));
    assert.equal(res.status, 201, res.text);
    const rows = (await admin.get(`/api/admin/enrollments?activity=${activityId}&q=${encodeURIComponent(res.body.data.protocol)}`)).body.data;
    return rows[0];
  };
  const pastActivity = (title = 'Turma da Chamada') => createActivity(admin, music.id, { title, startOffset: -14, endOffset: 30 });
  const presentOf = (roll) => Object.fromEntries(roll.records.map((r) => [r.participant.name, r.present]));

  before(async () => {
    ctx = await startTestApp({ limits: RELAXED_LIMITS });
    admin = await loginAsAdmin(ctx);
    visitor = ctx.client();
    music = await setupCatalog(admin);
  });
  after(() => ctx.close());

  test('criterion 6: every attendance route → 401 without a session', async () => {
    const anonymous = ctx.client();
    for (const [method, path, payload] of [
      ['get', '/api/admin/activities/1/sessions'],
      ['get', `/api/admin/activities/1/attendance?date=${today}`],
      ['put', `/api/admin/activities/1/attendance?date=${today}`, { records: [{ enrollmentId: 1, present: true }] }],
    ]) {
      const res = await anonymous[method](path, payload);
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    }
  });

  test('sessions: computed dates with the recorded flag; unknown or invalid activity → 404', async () => {
    const activity = await pastActivity('Turma das Datas');
    const sessions = (await sessionsOf(activity.id)).body.data;
    assert.deepEqual(sessions.slice(0, 4), [
      { date: PAST, recorded: false }, { date: LAST_WEEK, recorded: false },
      { date: today, recorded: false }, { date: NEXT_WEEK, recorded: false },
    ]);
    const a = await confirmed(activity.id, 'Ana Datas');
    assert.equal((await save(activity.id, LAST_WEEK, [{ enrollmentId: a.id, present: true }])).status, 200);
    const after = (await sessionsOf(activity.id)).body.data;
    assert.equal(after.find((s) => s.date === LAST_WEEK).recorded, true);
    assert.equal(after.find((s) => s.date === PAST).recorded, false);
    for (const id of ['999999', 'abc', '0']) assert.equal((await sessionsOf(id)).status, 404, id);
  });

  test('criterion 2: 3 present + 1 absent come back the same; saving again overwrites without duplicating', async () => {
    const activity = await pastActivity();
    const people = [];
    for (const name of ['Bruno Chamada', 'Carla Chamada', 'Davi Chamada', 'Elisa Chamada']) people.push(await confirmed(activity.id, name));

    const before = (await rollOf(activity.id, LAST_WEEK)).body.data;
    assert.equal(before.records.length, 4);
    assert.ok(before.records.every((r) => r.present === null), 'no record yet → null');

    const records = people.map((p, i) => ({ enrollmentId: p.id, present: i < 3 }));
    const saved = await save(activity.id, LAST_WEEK, records);
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.body.data.presentCount, 3);
    assert.equal(saved.body.data.absentCount, 1);
    assert.equal(saved.body.data.total, 4);
    assert.deepEqual(presentOf((await rollOf(activity.id, LAST_WEEK)).body.data), {
      'Bruno Chamada': true, 'Carla Chamada': true, 'Davi Chamada': true, 'Elisa Chamada': false,
    });

    await save(activity.id, LAST_WEEK, people.map((p) => ({ enrollmentId: p.id, present: false })));
    assert.ok((await rollOf(activity.id, LAST_WEEK)).body.data.records.every((r) => r.present === false));
    const rows = ctx.db.prepare(`SELECT COUNT(*) AS n FROM attendance WHERE enrollment_id IN (${people.map((p) => p.id).join(',')})`).get();
    assert.equal(rows.n, 4, 'upsert: one row per person and date');

    // Other dates are independent.
    assert.ok((await rollOf(activity.id, PAST)).body.data.records.every((r) => r.present === null));
  });

  test('G: the roll has only enrollmentId, protocol, participant {id, name} and present (no phone)', async () => {
    const activity = await pastActivity('Turma Mínima');
    await confirmed(activity.id, 'Fábio Minimo');
    const res = await rollOf(activity.id, today);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body.data).sort(), ['date', 'pendingCount', 'readOnly', 'records']);
    const [row] = res.body.data.records;
    assert.deepEqual(Object.keys(row).sort(), ['enrollmentId', 'participant', 'present', 'protocol']);
    assert.deepEqual(Object.keys(row.participant).sort(), ['id', 'name']);
    assert.doesNotMatch(res.text, /phone|8891/);
  });

  test('pending enrollments stay out of the roll and show up as a count', async () => {
    const activity = await pastActivity('Turma Pendente');
    await confirmed(activity.id, 'Gabi Confirmada');
    await pending(activity.id, 'Hugo Pendente');
    await pending(activity.id, 'Iara Pendente');
    const roll = (await rollOf(activity.id, today)).body.data;
    assert.deepEqual(roll.records.map((r) => r.participant.name), ['Gabi Confirmada']);
    assert.equal(roll.pendingCount, 2);
    assert.equal(roll.readOnly, false);
  });

  test('criterion 3: a date that is not a meeting, a future meeting or a malformed date → 400 INVALID_SESSION_DATE', async () => {
    const activity = await pastActivity('Turma das Datas Erradas');
    const a = await confirmed(activity.id, 'João Datas');
    for (const date of [addDays(today, -1), NEXT_WEEK, addDays(PAST, -7), '2026-13-01', 'abc', '', `${today}&date=${today}`]) {
      for (const res of [await rollOf(activity.id, date), await save(activity.id, date, [{ enrollmentId: a.id, present: true }])]) {
        assert.equal(res.status, 400, `date=${date}`);
        assert.equal(res.body.error.code, 'INVALID_SESSION_DATE', `date=${date}`);
      }
    }
    assert.equal((await admin.get(`/api/admin/activities/${activity.id}/attendance`)).body.error.code, 'INVALID_SESSION_DATE');
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM attendance WHERE enrollment_id = ?').get(a.id).n, 0);
  });

  test('criterion 4: another activity, pending, cancelled, unknown or repeated enrollmentId → 400 and nothing is saved', async () => {
    const activity = await pastActivity('Turma do Rollback');
    const other = await pastActivity('Outra Turma');
    const ok = await confirmed(activity.id, 'Karla Valida');
    const foreign = await confirmed(other.id, 'Lucas Outra');
    const waiting = await pending(activity.id, 'Marta Pendente');
    const gone = await confirmed(activity.id, 'Nina Cancelada');
    assert.equal((await admin.post(`/api/admin/enrollments/${gone.id}/status`, { status: 'cancelled' })).status, 200);

    for (const [label, bad] of [
      ['other activity', { enrollmentId: foreign.id, present: true }],
      ['pending', { enrollmentId: waiting.id, present: true }],
      ['cancelled', { enrollmentId: gone.id, present: true }],
      ['unknown', { enrollmentId: 999999, present: true }],
      ['repeated', { enrollmentId: ok.id, present: false }],
    ]) {
      const res = await save(activity.id, LAST_WEEK, [{ enrollmentId: ok.id, present: true }, bad]);
      assert.equal(res.status, 400, label);
      assert.equal(res.body.error.code, 'INVALID_ENROLLMENT', label);
    }
    assert.equal((await rollOf(activity.id, LAST_WEEK)).body.data.records.find((r) => r.enrollmentId === ok.id).present, null,
      'the valid record in the same request was rolled back');
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n > 0, true); // other tests saved data
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM attendance WHERE enrollment_id = ?').get(ok.id).n, 0);
  });

  test('records: present must be a JSON boolean, enrollmentId a positive integer; [] and over 500 items → 400; extra fields ignored', async () => {
    const activity = await pastActivity('Turma da Validação');
    const a = await confirmed(activity.id, 'Otto Valida');

    const fieldsOf = async (records) => {
      const res = await save(activity.id, today, records);
      assert.equal(res.status, 400, String(JSON.stringify(records)).slice(0, 80));
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      return res.body.error.fields;
    };
    assert.ok((await fieldsOf([])).records);
    assert.ok((await fieldsOf(undefined)).records);
    assert.ok((await fieldsOf({ enrollmentId: a.id, present: true })).records);
    assert.ok((await fieldsOf(Array.from({ length: 501 }, (_, i) => ({ enrollmentId: i + 1, present: true })))).records);
    for (const present of ['true', 1, null, undefined]) {
      assert.ok((await fieldsOf([{ enrollmentId: a.id, present }]))['records.0.present'], String(present));
    }
    for (const enrollmentId of ['x', 0, -1, 1.5, null]) {
      assert.ok((await fieldsOf([{ enrollmentId, present: true }]))['records.0.enrollmentId'], String(enrollmentId));
    }
    assert.ok((await fieldsOf([{ enrollmentId: a.id, present: true }, 'x']))['records.1']);

    const res = await save(activity.id, today, [{ enrollmentId: a.id, present: true, sessionDate: '2000-01-01', id: 99, recordedAt: 'x' }]);
    assert.equal(res.status, 200, res.text);
    const row = ctx.db.prepare('SELECT session_date, present FROM attendance WHERE enrollment_id = ?').get(a.id);
    assert.deepEqual({ ...row }, { session_date: today, present: 1 });
  });

  test('H: a partial list saves only the ids sent; the others stay without a record', async () => {
    const activity = await pastActivity('Turma Parcial');
    const p = await confirmed(activity.id, 'Paula Parcial');
    await confirmed(activity.id, 'Quito Parcial');
    const res = await save(activity.id, PAST, [{ enrollmentId: p.id, present: true }]);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(presentOf(res.body.data), { 'Paula Parcial': true, 'Quito Parcial': null });
    assert.equal(res.body.data.presentCount, 1);
    assert.equal(res.body.data.absentCount, 0);
  });

  test('criterion 5: cancelling after attendance keeps the history but leaves the next rolls', async () => {
    const activity = await pastActivity('Turma do Histórico');
    const r = await confirmed(activity.id, 'Rui Historico');
    await confirmed(activity.id, 'Sara Fica');
    assert.equal((await save(activity.id, PAST, [{ enrollmentId: r.id, present: true }])).status, 200);
    assert.equal((await admin.post(`/api/admin/enrollments/${r.id}/status`, { status: 'cancelled' })).status, 200);

    for (const date of [LAST_WEEK, today, PAST]) {
      const names = (await rollOf(activity.id, date)).body.data.records.map((x) => x.participant.name);
      assert.deepEqual(names, ['Sara Fica'], date);
    }
    const kept = ctx.db.prepare('SELECT session_date, present FROM attendance WHERE enrollment_id = ?').all(r.id);
    assert.deepEqual(kept.map((x) => ({ ...x })), [{ session_date: PAST, present: 1 }]);
    assert.equal((await sessionsOf(activity.id)).body.data.find((s) => s.date === PAST).recorded, true);
  });

  test('F: draft and cancelled activities are read-only (GET works, PUT → 409 ACTIVITY_NOT_ACTIVE, nothing saved)', async () => {
    for (const status of ['draft', 'cancelled']) {
      const activity = await pastActivity(`Turma ${status}`);
      const t = await confirmed(activity.id, `Tina ${status}`);
      assert.equal((await save(activity.id, PAST, [{ enrollmentId: t.id, present: true }])).status, 200);
      assert.equal((await admin.post(`/api/admin/activities/${activity.id}/status`, { status })).status, 200);

      assert.equal((await sessionsOf(activity.id)).status, 200, status);
      const roll = await rollOf(activity.id, PAST);
      assert.equal(roll.status, 200, status);
      assert.equal(roll.body.data.readOnly, true);
      assert.equal(roll.body.data.records[0].present, true, 'history still visible');

      const res = await save(activity.id, PAST, [{ enrollmentId: t.id, present: false }]);
      assert.equal(res.status, 409, status);
      assert.equal(res.body.error.code, 'ACTIVITY_NOT_ACTIVE');
      assert.equal((await rollOf(activity.id, PAST)).body.data.records[0].present, true, `${status}: unchanged`);
    }
  });

  test('"today" is the date in Fortaleza: today\'s meeting is still future at 22h30 of the day before (01:30 UTC)', async () => {
    const activity = await pastActivity('Turma do Fuso');
    const u = await confirmed(activity.id, 'Ulisses Fuso');
    const repos = { attendance: createAttendanceRepository(ctx.db), activities: createActivityRepository(ctx.db) };
    const body = { records: [{ enrollmentId: u.id, present: true }] };

    assert.throws(
      () => saveAttendance(repos, activity.id, { date: today }, body, { now: new Date(`${today}T01:30:00Z`) }),
      (err) => err.code === 'INVALID_SESSION_DATE',
    );
    const ok = saveAttendance(repos, activity.id, { date: today }, body, { now: new Date(`${today}T03:01:00Z`) });
    assert.equal(ok.presentCount, 1);
  });
});
