// T21: GET /api/admin/reports/summary (SPEC-reports criteria 1-4 and 6, decisions L, M, N, O).
// The scenario is written straight to SQLite with fixed dates, so the numbers never depend on "today".
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAsAdmin } from '../helpers.js';

const PEOPLE = [
  ['Participante Sigiloso Um', '88999000001', 'sigilo1@teste.com'],
  ['Participante Sigiloso Dois', '88999000002', 'sigilo2@teste.com'],
  ['Participante Sigiloso Tres', '88999000003', null],
  ['Participante Sigiloso Quatro', '88999000004', null],
  ['Pendente Sigiloso Cinco', '88999000005', null],
  ['Pendente Sigiloso Seis', '88999000006', null],
  ['Cancelado Sigiloso Sete', '88999000007', null],
  ['Aluno Teatro Oito', '88999000008', 'teatro8@teste.com'],
  ['Rascunho Sigiloso Nove', '88999000009', null],
  ['Desistente Sigiloso Dez', '88999000010', null],
];

function seed(db) {
  const category = db.prepare('INSERT INTO categories (name) VALUES (?) RETURNING id');
  const activity = db.prepare(`INSERT INTO activities (title, type, category_id, start_date, end_date, capacity, status)
    VALUES (?, 'workshop', ?, ?, ?, ?, ?) RETURNING id`);
  const participant = db.prepare(`INSERT INTO participants (name, phone, email, birth_date, guardian_name, guardian_phone)
    VALUES (?, ?, ?, '1995-05-05', 'Responsavel Sigiloso', '88977770000') RETURNING id`);
  let protocolSeq = 0;
  const enrollment = db.prepare(`INSERT INTO enrollments (activity_id, participant_id, protocol, status, consent_at)
    VALUES (?, ?, ?, ?, '2026-11-01T10:00:00.000Z') RETURNING id`);
  const attendance = db.prepare('INSERT INTO attendance (enrollment_id, session_date, present) VALUES (?, ?, ?)');
  const enroll = (activityId, personId, status) => enrollment.get(activityId, personId, `NMJ-S${String(++protocolSeq).padStart(5, '0')}`, status).id;

  const music = category.get('Música').id;
  const theater = category.get('Teatro').id;
  category.get('Dança'); // no activities: never listed
  const p = PEOPLE.map(([name, phone, email]) => participant.get(name, phone, email).id);

  // A: 10 seats, 4 confirmed + 2 pending (6 active) + 1 cancelled; 8 attendance records, 6 present.
  const a = activity.get('Oficina de Violão', music, '2026-11-05', '2026-11-25', 10, 'published').id;
  const confirmedA = [0, 1, 2, 3].map((i) => enroll(a, p[i], 'confirmed'));
  enroll(a, p[4], 'pending');
  enroll(a, p[5], 'pending');
  enroll(a, p[6], 'cancelled');
  confirmedA.forEach((id, i) => {
    attendance.run(id, '2026-11-05', i < 3 ? 1 : 0);
    attendance.run(id, '2026-11-12', i < 3 ? 1 : 0);
  });

  // B: 20 seats, 2 active (participant 1 is also in A), no attendance.
  const b = activity.get('Curso de Teatro', theater, '2026-12-10', '2026-12-20', 20, 'published').id;
  enroll(b, p[0], 'confirmed');
  enroll(b, p[7], 'pending');

  // C: draft, never in the report.
  const c = activity.get('Rascunho Secreto', music, '2026-11-10', '2026-11-10', 15, 'draft').id;
  enroll(c, p[8], 'confirmed');

  // D: cancelled activity, 5 seats; its only enrollment was cancelled after 2 records (1 present).
  const d = activity.get('Teatro Cancelado', theater, '2027-01-15', '2027-01-30', 5, 'cancelled').id;
  const late = enroll(d, p[9], 'confirmed');
  attendance.run(late, '2027-01-15', 1);
  attendance.run(late, '2027-01-22', 0);
  db.prepare("UPDATE enrollments SET status = 'cancelled' WHERE id = ?").run(late);

  return { music, theater, a, b, c, d };
}

describe('reports summary API', () => {
  let ctx;
  let admin;
  let ids;
  const summary = async (query = '') => {
    const res = await admin.get(`/api/admin/reports/summary${query}`);
    assert.equal(res.status, 200, res.text);
    return res.body.data;
  };

  before(async () => {
    ctx = await startTestApp();
    admin = await loginAsAdmin(ctx);
    ids = seed(ctx.db);
  });
  after(() => ctx.close());

  test('criterion 6: → 401 without a session', async () => {
    const res = await ctx.client().get('/api/admin/reports/summary');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHORIZED');
  });

  test('criteria 1-3: A has enrolled 6, occupancy 60, attendance 75; B without records → null; no JOIN fan-out', async () => {
    const data = await summary();
    const byId = new Map(data.byActivity.map((row) => [row.id, row]));
    assert.deepEqual(byId.get(ids.a), {
      id: ids.a, title: 'Oficina de Violão', category: 'Música', startDate: '2026-11-05', status: 'published',
      capacity: 10, enrolled: 6, confirmed: 4, occupancy: 60, attendanceRate: 75,
    });
    const b = byId.get(ids.b);
    assert.equal(b.enrolled, 2);
    assert.equal(b.confirmed, 1);
    assert.equal(b.occupancy, 10);
    assert.equal(b.attendanceRate, null);
  });

  test('drafts never appear; cancelled activities do (decision N: startDate and status)', async () => {
    const data = await summary();
    assert.deepEqual(data.byActivity.map((row) => row.id), [ids.a, ids.b, ids.d], 'ordered by start date');
    assert.ok(!JSON.stringify(data).includes('Rascunho Secreto'));
    assert.equal(data.byActivity.find((row) => row.id === ids.d).status, 'cancelled');
  });

  test('decision O: attendance of an enrollment cancelled later still counts in the history', async () => {
    const d = (await summary()).byActivity.find((row) => row.id === ids.d);
    assert.equal(d.enrolled, 0);
    assert.equal(d.occupancy, 0);
    assert.equal(d.attendanceRate, 50);
  });

  test('decision L: weighted totals (sum enrolled ÷ sum capacity; present ÷ records); distinct participants', async () => {
    const { totals } = await summary();
    assert.deepEqual(totals, {
      activities: 3,
      enrollments: 8, // 6 (A) + 2 (B) + 0 (D)
      participants: 7, // participant 1 is in A and B; cancelled and draft enrollments do not count
      avgOccupancy: 23, // 8 ÷ 35 = 22.86%
      avgAttendance: 70, // (6 + 1) ÷ (8 + 2)
    });
  });

  test('decision N: byCategory by id → { id, category, enrolled }; categories without activities are left out', async () => {
    const { byCategory } = await summary();
    assert.deepEqual(byCategory, [
      { id: ids.music, category: 'Música', enrolled: 6 },
      { id: ids.theater, category: 'Teatro', enrolled: 2 },
    ]);
  });

  test('criterion 4: from/to (inclusive, on start_date) and category filter everything', async () => {
    const titles = async (query) => (await summary(query)).byActivity.map((row) => row.title);
    assert.deepEqual(await titles('?from=2026-12-01'), ['Curso de Teatro', 'Teatro Cancelado']);
    assert.deepEqual(await titles('?to=2026-11-30'), ['Oficina de Violão']);
    assert.deepEqual(await titles('?from=2026-11-05&to=2026-11-05'), ['Oficina de Violão']);
    assert.deepEqual(await titles(`?category=${ids.theater}`), ['Curso de Teatro', 'Teatro Cancelado']);
    assert.deepEqual(await titles(`?category=${ids.music}&from=2026-12-01`), []);

    const theater = await summary(`?category=${ids.theater}`);
    assert.deepEqual(theater.totals, { activities: 2, enrollments: 2, participants: 2, avgOccupancy: 8, avgAttendance: 50 });
    assert.deepEqual(theater.byCategory, [{ id: ids.theater, category: 'Teatro', enrolled: 2 }]);
  });

  test('a filter with no match gives zeros and null averages (never 0% or NaN)', async () => {
    for (const query of ['?category=999999', '?from=2030-01-01']) {
      const data = await summary(query);
      assert.deepEqual(data, {
        totals: { activities: 0, enrollments: 0, participants: 0, avgOccupancy: null, avgAttendance: null },
        byActivity: [],
        byCategory: [],
      }, query);
    }
  });

  test('invalid filters → 400 with the field, never 500 (decision M: from after to → field "to")', async () => {
    for (const [query, field] of [
      ['?from=abc', 'from'], ['?to=2026-02-30', 'to'], ['?from=2026-1-5', 'from'],
      ['?category=abc', 'category'], ['?category=0', 'category'], ['?category=1.5', 'category'],
      ['?from=2026-12-01&to=2026-11-01', 'to'], ['?from=2026-11-01&from=2026-12-01', 'from'], ['?category=1&category=2', 'category'],
    ]) {
      const res = await admin.get(`/api/admin/reports/summary${query}`);
      assert.equal(res.status, 400, query);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR', query);
      assert.ok(res.body.error.fields[field], `${query} → ${JSON.stringify(res.body.error.fields)}`);
    }
  });

  test('no personal data: no names, phones, e-mails, birth dates, guardians or protocols; only the listed keys', async () => {
    const res = await admin.get('/api/admin/reports/summary');
    for (const [name, phone, email] of PEOPLE) {
      for (const value of [name, phone, email].filter(Boolean)) assert.ok(!res.text.includes(value), value);
    }
    for (const value of ['1995-05-05', 'Responsavel Sigiloso', '88977770000', 'NMJ-', 'phone', 'email', 'protocol', 'birth']) {
      assert.ok(!res.text.includes(value), value);
    }
    const data = res.body.data;
    assert.deepEqual(Object.keys(data).sort(), ['byActivity', 'byCategory', 'totals']);
    for (const row of data.byActivity) {
      assert.deepEqual(Object.keys(row).sort(), [
        'attendanceRate', 'capacity', 'category', 'confirmed', 'enrolled', 'id', 'occupancy', 'startDate', 'status', 'title',
      ]);
    }
  });
});

describe('reports summary on an empty database', () => {
  let ctx;
  before(async () => { ctx = await startTestApp(); });
  after(() => ctx.close());

  test('zeros, null averages and empty lists', async () => {
    const admin = await loginAsAdmin(ctx);
    const res = await admin.get('/api/admin/reports/summary');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.data, {
      totals: { activities: 0, enrollments: 0, participants: 0, avgOccupancy: null, avgAttendance: null },
      byActivity: [],
      byCategory: [],
    });
  });
});
