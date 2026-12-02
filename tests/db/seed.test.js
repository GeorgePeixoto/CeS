// T14 + Checkpoint 6: demo seed (dates relative to today in Fortaleza, strict idempotency,
// refused in production, every business rule respected) and the report numbers it produces,
// checked against values computed by hand (not with the report's SQL).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import { openDatabase } from '../../src/db/connection.js';
import { migrateDatabase } from '../../src/db/migrate.js';
import { seedDatabase } from '../../src/db/seed.js';
import { todayInFortaleza, addDays, ageOn } from '../../src/lib/dates.js';
import { listSessionDates } from '../../src/modules/attendance/sessions.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SEED_CLI = join(ROOT, 'scripts', 'seed.js');
const today = todayInFortaleza();

const EXPECTED_CREATED = {
  categories: 4, instructors: 4, activities: 9, participants: 20, enrollments: 37, attendance: 49,
};
const NOTHING = Object.fromEntries(Object.keys(EXPECTED_CREATED).map((k) => [k, 0]));

const countRows = (db) => Object.fromEntries(
  ['categories', 'instructors', 'activities', 'activity_schedules', 'participants', 'enrollments', 'attendance']
    .map((table) => [table, db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n]),
);

const freshDb = () => {
  const db = openDatabase(':memory:');
  migrateDatabase(db);
  return db;
};

describe('seedDatabase', () => {
  test('creates the demo data and running it again (same day or a month later) adds or changes nothing', () => {
    const db = freshDb();
    try {
      assert.deepEqual(seedDatabase(db), EXPECTED_CREATED);
      const snapshot = db.prepare('SELECT * FROM activities ORDER BY id').all();
      const counts = countRows(db);
      assert.equal(counts.activity_schedules, 9);

      assert.deepEqual(seedDatabase(db), NOTHING);
      const later = new Date(Date.now() + 30 * 86_400_000);
      assert.deepEqual(seedDatabase(db, { now: later }), NOTHING, 'another day: still nothing new');
      assert.deepEqual(countRows(db), counts);
      assert.deepEqual(db.prepare('SELECT * FROM activities ORDER BY id').all(), snapshot, 'existing rows are never changed');
    } finally {
      db.close();
    }
  });

  test('dates follow "today" in Fortaleza: open activities stay open and past meetings have rolls', () => {
    const db = freshDb();
    try {
      const now = new Date('2027-03-10T02:00:00Z'); // still 09/03 in Fortaleza
      seedDatabase(db, { now });
      const day = '2027-03-09';
      const violao = db.prepare("SELECT start_date, end_date FROM activities WHERE title = 'Oficina de Violão Popular'").get();
      assert.deepEqual({ ...violao }, { start_date: addDays(day, -21), end_date: addDays(day, 35) });
      const ended = db.prepare("SELECT end_date FROM activities WHERE title = 'Desenho de Observação e Aquarela'").get();
      assert.ok(ended.end_date < day);
      const rolls = db.prepare('SELECT MAX(session_date) AS last FROM attendance').get();
      assert.ok(rolls.last < day);
    } finally {
      db.close();
    }
  });

  test('every seeded row respects the business rules', () => {
    const db = freshDb();
    try {
      seedDatabase(db);
      const activities = db.prepare('SELECT * FROM activities').all();
      const schedules = db.prepare('SELECT activity_id, weekday FROM activity_schedules').all();
      const byId = new Map(activities.map((a) => [a.id, {
        ...a, startDate: a.start_date, endDate: a.end_date, schedules: schedules.filter((s) => s.activity_id === a.id),
      }]));

      for (const a of byId.values()) {
        assert.ok(a.start_date <= a.end_date, a.title);
        assert.ok(a.schedules.length > 0, a.title);
        const active = db.prepare("SELECT COUNT(*) AS n FROM enrollments WHERE activity_id = ? AND status <> 'cancelled'").get(a.id).n;
        assert.ok(active <= a.capacity, `${a.title}: ${active} > ${a.capacity}`);
        if (a.status === 'draft') assert.equal(active, 0, 'drafts have no enrollments');
      }

      const people = db.prepare('SELECT * FROM participants').all();
      for (const p of people) {
        assert.match(p.phone, /^889000\d{5}$/, p.name);
        assert.ok(!p.email || p.email.endsWith('@example.com'), p.email);
        const age = ageOn(p.birth_date, today);
        if (age < 18) {
          assert.ok(p.guardian_name && /^889000\d{5}$/.test(p.guardian_phone), `${p.name}: menor sem responsável`);
        } else {
          assert.equal(p.guardian_name, null, `${p.name}: adulto com responsável`);
        }
      }

      const enrollments = db.prepare(`SELECT e.*, p.birth_date FROM enrollments e JOIN participants p ON p.id = e.participant_id`).all();
      const protocols = new Set();
      for (const e of enrollments) {
        assert.match(e.protocol, /^NMJ-[A-Z0-9]{6}$/);
        assert.ok(!protocols.has(e.protocol));
        protocols.add(e.protocol);
        const a = byId.get(e.activity_id);
        if (a.min_age !== null) assert.ok(ageOn(e.birth_date, a.start_date) >= a.min_age || ageOn(e.birth_date, today) >= a.min_age, a.title);
      }

      for (const r of db.prepare('SELECT att.session_date, e.activity_id, e.status FROM attendance att JOIN enrollments e ON e.id = att.enrollment_id').all()) {
        const a = byId.get(r.activity_id);
        assert.notEqual(r.status, 'pending', 'no roll call for pending enrollments');
        assert.ok(r.session_date <= today, 'no roll call in the future');
        assert.ok(listSessionDates(a).includes(r.session_date), `${a.title}: ${r.session_date} is not a meeting`);
      }
    } finally {
      db.close();
    }
  });
});

describe('seeded app (catalog, enrollment rules and Checkpoint 6)', () => {
  let ctx;
  let admin;
  before(async () => {
    ctx = await startTestApp();
    seedDatabase(ctx.db);
    admin = await loginAsAdmin(ctx);
  });
  after(() => ctx.close());

  const publicActivity = async (title) => {
    const list = (await ctx.client().get('/api/activities')).body.data;
    return list.find((a) => a.title === title);
  };

  test('catalog: 7 open/ended published activities; draft and cancelled are hidden; sold-out and almost full', async () => {
    const list = (await ctx.client().get('/api/activities')).body.data;
    assert.equal(list.length, 7);
    const titles = list.map((a) => a.title);
    assert.ok(!titles.includes('Laboratório de Dramaturgia e Cena Curta'));
    assert.ok(!titles.includes('Fotografia com Celular'));
    assert.deepEqual(new Set(list.map((a) => a.category.name)), new Set(['Música', 'Teatro', 'Dança', 'Artes Visuais']));
    const xilo = await publicActivity('Xilogravura e Gravura em Relevo');
    assert.equal(xilo.soldOut, true);
    assert.equal((await publicActivity('Canto Coral Juvenil')).seatsAvailable, 2);
    const sarau = await publicActivity('Sarau Aberto: Poesia, Viola e Cordel');
    assert.equal(sarau.type, 'event');
    assert.equal(sarau.startDate, sarau.endDate);
  });

  test('enrollment rules hold on the seeded data (NO_SEATS, ACTIVITY_ENDED, BELOW_MIN_AGE, open activity accepts)', async () => {
    const visitor = ctx.client();
    const person = (overrides) => ({
      name: 'Visitante da Demo', phone: '88900009999', birthDate: addDays(today, -30 * 365), consent: true, ...overrides,
    });
    const enroll = async (title, body) => visitor.post(`/api/activities/${(await publicActivity(title)).id}/enrollments`, body);

    assert.equal((await enroll('Xilogravura e Gravura em Relevo', person())).body.error.code, 'NO_SEATS');
    assert.equal((await enroll('Desenho de Observação e Aquarela', person())).body.error.code, 'ACTIVITY_ENDED');
    const young = person({ birthDate: addDays(today, -10 * 366), guardianName: 'Responsável Demo', guardianPhone: '88900009998' });
    assert.equal((await enroll('Dança Popular e Coco do Cariri', young)).body.error.code, 'BELOW_MIN_AGE');
    assert.equal((await enroll('Oficina de Violão Popular', person())).status, 201);
  });

  test('attendance page data: past meetings of the running workshop already have a roll', async () => {
    const violao = await publicActivity('Oficina de Violão Popular');
    const sessions = (await admin.get(`/api/admin/activities/${violao.id}/sessions`)).body.data;
    assert.deepEqual(sessions.filter((s) => s.recorded).map((s) => s.date), [-21, -14, -7].map((d) => addDays(today, d)));
  });
});

describe('Checkpoint 6: report numbers vs. the seed, computed by hand', () => {
  let ctx;
  let admin;
  before(async () => {
    ctx = await startTestApp();
    seedDatabase(ctx.db);
    admin = await loginAsAdmin(ctx);
  });
  after(() => ctx.close());

  // capacity, enrolled (pending + confirmed), confirmed, occupancy %, attendance % — see README "Números do seed".
  const EXPECTED = {
    'Oficina de Violão Popular': [15, 7, 5, 47, 73], // 7/15 = 46.7%; 11 present of 15 records = 73.3%
    'Iniciação ao Teatro Contemporâneo': [20, 5, 4, 25, 75], // 6/8
    'Dança Popular e Coco do Cariri': [25, 3, 1, 12, null],
    'Xilogravura e Gravura em Relevo': [3, 3, 2, 100, null],
    'Canto Coral Juvenil': [10, 8, 4, 80, null],
    'Sarau Aberto: Poesia, Viola e Cordel': [60, 2, 1, 3, null], // 2/60 = 3.3%
    'Desenho de Observação e Aquarela': [14, 3, 3, 21, 77], // 3/14 = 21.4%; 20/26 = 76.9% (2 records of a later cancellation)
    'Fotografia com Celular': [12, 0, 0, 0, null], // cancelled activity
  };

  test('byActivity: every number matches the hand-made table; the draft is left out', async () => {
    const { byActivity } = (await admin.get('/api/admin/reports/summary')).body.data;
    assert.equal(byActivity.length, 8);
    for (const row of byActivity) {
      assert.ok(EXPECTED[row.title], `unexpected ${row.title}`);
      assert.deepEqual([row.capacity, row.enrolled, row.confirmed, row.occupancy, row.attendanceRate], EXPECTED[row.title], row.title);
    }
  });

  test('totals and byCategory', async () => {
    const { totals, byCategory } = (await admin.get('/api/admin/reports/summary')).body.data;
    assert.deepEqual(totals, {
      activities: 8,
      enrollments: 31, // 7 + 5 + 3 + 3 + 8 + 2 + 3 + 0
      participants: 20, // every seeded person has at least one active enrollment
      avgOccupancy: 19, // 31 / 159 seats = 19.5% → 19
      avgAttendance: 76, // (11 + 6 + 20) / (15 + 8 + 26) = 37/49 = 75.5% → 76
    });
    assert.deepEqual(byCategory.map(({ category, enrolled }) => [category, enrolled]), [
      ['Artes Visuais', 6], ['Dança', 3], ['Música', 17], ['Teatro', 5],
    ]);
  });
});

describe('scripts/seed.js (CLI)', () => {
  let dir;
  before(() => { dir = mkdtempSync(join(tmpdir(), 'nmj-seed-')); });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (env) => spawnSync(process.execPath, [SEED_CLI], {
    cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TZ: 'America/Fortaleza', ...env },
  });

  test('decision Q: refuses NODE_ENV=production with a clear message, exit code ≠ 0 and no database file', () => {
    const dbPath = join(dir, 'prod.db');
    const res = run({ NODE_ENV: 'production', DB_PATH: dbPath });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /produção/i);
    assert.equal(existsSync(dbPath), false);
  });

  test('decision U: migrates and seeds a new file; the second run creates nothing', () => {
    const dbPath = join(dir, 'demo.db');
    const first = run({ NODE_ENV: 'development', DB_PATH: dbPath });
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /\+9 atividades/);
    const second = run({ NODE_ENV: 'development', DB_PATH: dbPath });
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /nada novo/i);
    const db = openDatabase(dbPath);
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM admin_users').get().n, 0, 'decision R: no admin user');
      assert.equal(countRows(db).activities, 9);
    } finally {
      db.close();
    }
  });
});
