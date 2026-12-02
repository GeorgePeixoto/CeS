// T15/T16: public pre-enrollment (seat locking, rules, privacy) and lookup by protocol.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import { addDays } from '../../src/lib/dates.js';
import { createActivityRepository } from '../../src/modules/activities/repository.js';
import { createEnrollmentRepository } from '../../src/modules/enrollments/repository.js';
import {
  enroll, generateProtocol, LOOKUP_LIMITS, ENROLL_LIMITS,
} from '../../src/modules/enrollments/service.js';
import { ConflictError, ValidationError } from '../../src/lib/errors.js';
import {
  today, yearsAgo, person, setupCatalog, createActivity, RELAXED_LIMITS,
} from './fixtures.js';

const PROTOCOL = /^NMJ-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

describe('public pre-enrollment', () => {
  let ctx;
  let admin;
  let visitor;
  let music;

  const enrollIn = (activityId, body) => visitor.post(`/api/activities/${activityId}/enrollments`, body);
  const seatsOf = async (id) => (await visitor.get(`/api/activities/${id}`)).body.data;
  const participants = async () => (await admin.get('/api/admin/participants')).body.data;

  before(async () => {
    ctx = await startTestApp({ limits: RELAXED_LIMITS });
    admin = await loginAsAdmin(ctx);
    visitor = ctx.client();
    music = await setupCatalog(admin);
  });
  after(() => ctx.close());

  test('criterion 1: valid → 201 NMJ-XXXXXX pending; seatsAvailable drops by 1 (public and admin)', async () => {
    const activity = await createActivity(admin, music.id, { capacity: 5 });
    const res = await enrollIn(activity.id, person());
    assert.equal(res.status, 201, res.text);
    const { data } = res.body;
    assert.match(data.protocol, PROTOCOL);
    assert.equal(data.status, 'pending');
    assert.deepEqual(Object.keys(data).sort(), ['activity', 'protocol', 'status']);
    assert.deepEqual(Object.keys(data.activity).sort(), ['schedules', 'startDate', 'title']);
    assert.equal((await seatsOf(activity.id)).seatsAvailable, 4);
    assert.equal((await admin.get(`/api/admin/activities/${activity.id}`)).body.data.seatsAvailable, 4);
  });

  test('criterion 2: capacity 2 with 2 active → 3rd gets 409 NO_SEATS and the catalog shows soldOut', async () => {
    const activity = await createActivity(admin, music.id, { capacity: 2 });
    assert.equal((await enrollIn(activity.id, person({ name: 'Ana Lima', phone: '88911110001' }))).status, 201);
    assert.equal((await enrollIn(activity.id, person({ name: 'Bia Lima', phone: '88911110002' }))).status, 201);
    const third = await enrollIn(activity.id, person({ name: 'Caio Lima', phone: '88911110003' }));
    assert.equal(third.status, 409);
    assert.equal(third.body.error.code, 'NO_SEATS');
    const detail = await seatsOf(activity.id);
    assert.equal(detail.seatsAvailable, 0);
    assert.equal(detail.soldOut, true);
    const item = (await visitor.get('/api/activities')).body.data.find((a) => a.id === activity.id);
    assert.equal(item.soldOut, true);
  });

  test('criterion 3: 10 simultaneous requests for 3 seats → exactly 3 × 201 and 7 × 409 NO_SEATS', async () => {
    const activity = await createActivity(admin, music.id, { capacity: 3 });
    const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => enrollIn(
      activity.id, person({ name: `Pessoa Concorrente ${i}`, phone: `8892000000${i}` }),
    )));
    const statuses = responses.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 3, statuses.join(','));
    assert.equal(statuses.filter((s) => s === 409).length, 7);
    assert.ok(responses.filter((r) => r.status === 409).every((r) => r.body.error.code === 'NO_SEATS'));
    assert.equal((await seatsOf(activity.id)).seatsAvailable, 0);
  });

  test('criterion 4: same person (accents, case, spaces) → 409 ALREADY_ENROLLED; after cancelling, enrolls again', async () => {
    const activity = await createActivity(admin, music.id);
    const first = await enrollIn(activity.id, person({ name: 'João  Antônio', phone: '88933330000' }));
    assert.equal(first.status, 201);
    const again = await enrollIn(activity.id, person({ name: 'joao antonio ', phone: '(88) 93333-0000' }));
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_ENROLLED');

    const list = (await admin.get(`/api/admin/enrollments?activity=${activity.id}`)).body.data;
    const cancel = await admin.post(`/api/admin/enrollments/${list[0].id}/status`, { status: 'cancelled' });
    assert.equal(cancel.status, 200, cancel.text);
    assert.equal((await enrollIn(activity.id, person({ name: 'João Antônio', phone: '88933330000' }))).status, 201);
  });

  test('criterion 5: minor without guardian → 400 fields; with guardian → 201', async () => {
    const activity = await createActivity(admin, music.id);
    const minor = person({ name: 'Pedro Menor', phone: '88944440000', birthDate: yearsAgo(12) });
    const missing = await enrollIn(activity.id, minor);
    assert.equal(missing.status, 400);
    assert.ok(missing.body.error.fields.guardianName);
    assert.ok(missing.body.error.fields.guardianPhone);
    const ok = await enrollIn(activity.id, { ...minor, guardianName: 'Rita Mãe', guardianPhone: '88944449999' });
    assert.equal(ok.status, 201, ok.text);
  });

  test('criterion 6: consent must be exactly true', async () => {
    const activity = await createActivity(admin, music.id);
    for (const consent of [undefined, false, 'true', 1]) {
      const res = await enrollIn(activity.id, person({ name: 'Sem Aceite', consent }));
      assert.equal(res.status, 400, String(consent));
      assert.ok(res.body.error.fields.consent);
    }
  });

  test('draft, cancelled, unknown or malformed activity → 404', async () => {
    const draft = await createActivity(admin, music.id, { status: 'draft' });
    const cancelled = await createActivity(admin, music.id, { status: 'cancelled' });
    for (const id of [draft.id, cancelled.id, 999999, 'abc', 0]) {
      const res = await enrollIn(id, person());
      assert.equal(res.status, 404, String(id));
    }
  });

  test('ACTIVITY_ENDED when end date is before today; BELOW_MIN_AGE under minAge', async () => {
    const ended = await createActivity(admin, music.id, { startOffset: -20, endOffset: -1 });
    const res = await enrollIn(ended.id, person());
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ACTIVITY_ENDED');

    const teens = await createActivity(admin, music.id, { minAge: 16 });
    const young = person({
      name: 'Lia Nova', phone: '88955550000', birthDate: yearsAgo(15), guardianName: 'Mãe da Lia', guardianPhone: '88955559999',
    });
    const below = await enrollIn(teens.id, young);
    assert.equal(below.status, 400);
    assert.equal(below.body.error.code, 'BELOW_MIN_AGE');
    assert.equal((await enrollIn(teens.id, { ...young, birthDate: yearsAgo(16) })).status, 201);
  });

  test('birth date: not in the future and not over 120 years; name has 3 to 120 characters', async () => {
    const activity = await createActivity(admin, music.id);
    for (const [body, field] of [
      [person({ birthDate: addDays(today, 1) }), 'birthDate'],
      [person({ birthDate: yearsAgo(121) }), 'birthDate'],
      [person({ birthDate: '2010-02-30' }), 'birthDate'],
      [person({ name: 'Al' }), 'name'],
      [person({ phone: '1234' }), 'phone'],
      [person({ email: 'nao-e-email' }), 'email'],
    ]) {
      const res = await enrollIn(activity.id, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.ok(res.body.error.fields[field], `fields.${field}`);
    }
  });

  test('only known fields are read: status, protocol or ids in the body are ignored; adults lose guardian data', async () => {
    const activity = await createActivity(admin, music.id);
    const res = await enrollIn(activity.id, person({
      name: 'Carla Adulta', phone: '88966660000', status: 'confirmed', protocol: 'NMJ-AAAAAA', participantId: 1,
      activityId: 999, guardianName: 'Não Precisa', guardianPhone: '88966669999',
    }));
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'pending');
    assert.notEqual(res.body.data.protocol, 'NMJ-AAAAAA');
    const carla = (await participants()).find((p) => p.name === 'Carla Adulta');
    const detail = (await admin.get(`/api/admin/participants/${carla.id}`)).body.data;
    assert.equal(detail.guardianName, null);
    assert.equal(detail.guardianPhone, null);
  });

  test('decision B: the public form never changes an existing record; a different birth date is another person', async () => {
    const a1 = await createActivity(admin, music.id);
    const a2 = await createActivity(admin, music.id);
    const a3 = await createActivity(admin, music.id);
    const original = person({ name: 'Davi Souza', phone: '88977770000', email: 'davi@exemplo.com', birthDate: yearsAgo(12),
      guardianName: 'Ana Souza', guardianPhone: '88977771111' });
    assert.equal((await enrollIn(a1.id, original)).status, 201);

    // Someone who knows name + phone tries to swap the guardian's contact.
    const attempt = await enrollIn(a2.id, { ...original, email: 'outro@exemplo.com', guardianName: 'Estranho', guardianPhone: '88900000000' });
    assert.equal(attempt.status, 201);
    const davis = (await participants()).filter((p) => p.name === 'Davi Souza');
    assert.equal(davis.length, 1, 'same name + phone + birth date is the same person');
    const detail = (await admin.get(`/api/admin/participants/${davis[0].id}`)).body.data;
    assert.equal(detail.email, 'davi@exemplo.com');
    assert.equal(detail.guardianName, 'Ana Souza');
    assert.equal(detail.guardianPhone, '88977771111');
    assert.equal(detail.enrollments.length, 2);

    const otherBirth = await enrollIn(a3.id, { ...original, birthDate: yearsAgo(13) });
    assert.equal(otherBirth.status, 201);
    assert.equal((await participants()).filter((p) => p.name === 'Davi Souza').length, 2);
  });
});

describe('lookup by protocol + phone (criterion 7)', () => {
  let ctx;
  let visitor;
  let protocol;

  before(async () => {
    ctx = await startTestApp({ limits: RELAXED_LIMITS });
    const admin = await loginAsAdmin(ctx);
    visitor = ctx.client();
    const music = await setupCatalog(admin);
    const activity = await createActivity(admin, music.id);
    const res = await visitor.post(`/api/activities/${activity.id}/enrollments`, person({
      name: 'Rafa Menor', phone: '88912345678', email: 'rafa@exemplo.com', birthDate: yearsAgo(10),
      guardianName: 'Guarda Responsável', guardianPhone: '88987654321',
    }));
    assert.equal(res.status, 201, res.text);
    protocol = res.body.data.protocol;
  });
  after(() => ctx.close());

  const lookup = (query) => visitor.get(`/api/enrollments/lookup?${new URLSearchParams(query)}`);

  test('protocol and phone match → 200 with only protocol, status, participant name and activity', async () => {
    const res = await lookup({ protocol: protocol.toLowerCase(), phone: '(88) 91234-5678' });
    assert.equal(res.status, 200, res.text);
    const { data } = res.body;
    assert.deepEqual(Object.keys(data).sort(), ['activity', 'participantName', 'protocol', 'status']);
    assert.equal(data.protocol, protocol);
    assert.equal(data.participantName, 'Rafa Menor');
    assert.deepEqual(Object.keys(data.activity).sort(), ['category', 'endDate', 'id', 'location', 'schedules', 'startDate', 'title', 'type']);
    assert.doesNotMatch(res.text, /rafa@exemplo|88987654321|Guarda|birth|guardian|email|88912345678/i);
  });

  test('wrong phone, wrong protocol or missing data → the same generic 404', async () => {
    for (const query of [
      { protocol, phone: '88900000000' },
      { protocol: 'NMJ-ZZZZZZ', phone: '88912345678' },
      { protocol },
      { phone: '88912345678' },
      {},
      { protocol: 'x'.repeat(500), phone: '88912345678' },
    ]) {
      const res = await lookup(query);
      assert.equal(res.status, 404, JSON.stringify(query));
      assert.equal(res.body.error.message, 'Inscrição não encontrada.');
    }
    const repeated = await visitor.get(`/api/enrollments/lookup?protocol=${protocol}&protocol=${protocol}&phone=88912345678`);
    assert.equal(repeated.status, 404);
  });
});

describe('rate limits (decision C)', () => {
  test('defaults: lookup 10 errors per phone and 30 per IP; enrollment 30 per IP; 15 minutes', () => {
    assert.deepEqual(LOOKUP_LIMITS, { max: 10, ipMax: 30, windowMs: 15 * 60_000 });
    assert.deepEqual(ENROLL_LIMITS, { max: 30, ipMax: 30, windowMs: 15 * 60_000 });
  });

  test('lookup: errors count per phone and per IP; a successful lookup does not count', async () => {
    const ctx = await startTestApp({ limits: { lookup: { max: 3, ipMax: 5 }, enroll: RELAXED_LIMITS.enroll } });
    try {
      const admin = await loginAsAdmin(ctx);
      const visitor = ctx.client();
      const music = await setupCatalog(admin);
      const activity = await createActivity(admin, music.id);
      const { protocol } = (await visitor.post(`/api/activities/${activity.id}/enrollments`, person({ phone: '88911112222' }))).body.data;
      const lookup = (phone, p = 'NMJ-ZZZZZZ') => visitor.get(`/api/enrollments/lookup?protocol=${p}&phone=${phone}`);

      for (let i = 0; i < 5; i += 1) assert.equal((await lookup('88911112222', protocol)).status, 200, 'successes never count');
      for (let i = 0; i < 3; i += 1) assert.equal((await lookup('88911112222')).status, 404);
      const blocked = await lookup('88911112222', protocol);
      assert.equal(blocked.status, 429, 'phone over its limit is blocked, even with the right protocol');
      assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');

      assert.equal((await lookup('88933334444')).status, 404);
      assert.equal((await lookup('88955556666')).status, 404);
      assert.equal((await lookup('88977778888')).status, 429, 'IP over its limit (5) across phones');
    } finally {
      await ctx.close();
    }
  });

  test('enrollment: every request counts per IP, including 201s (no release)', async () => {
    const ctx = await startTestApp({ limits: { enroll: { max: 3, ipMax: 3 }, lookup: RELAXED_LIMITS.lookup } });
    try {
      const admin = await loginAsAdmin(ctx);
      const visitor = ctx.client();
      const music = await setupCatalog(admin);
      const activity = await createActivity(admin, music.id);
      for (let i = 0; i < 3; i += 1) {
        const res = await visitor.post(`/api/activities/${activity.id}/enrollments`, person({ name: `Spam Valido ${i}`, phone: `8890000000${i}` }));
        assert.equal(res.status, 201, res.text);
      }
      const fourth = await visitor.post(`/api/activities/${activity.id}/enrollments`, person({ name: 'Spam Valido 9', phone: '88900000009' }));
      assert.equal(fourth.status, 429);
      assert.equal((await visitor.get(`/api/activities/${activity.id}`)).body.data.seatsAvailable, 17);
      const manual = await admin.post(`/api/admin/activities/${activity.id}/enrollments`, person({ name: 'Presencial Ok', phone: '88900000010' }));
      assert.equal(manual.status, 201, 'the staff form is not limited');
    } finally {
      await ctx.close();
    }
  });
});

describe('service rules without HTTP', () => {
  let ctx;
  let admin;
  let music;
  let repos;
  before(async () => {
    ctx = await startTestApp({ limits: RELAXED_LIMITS });
    admin = await loginAsAdmin(ctx);
    music = await setupCatalog(admin);
    repos = { enrollments: createEnrollmentRepository(ctx.db), activities: createActivityRepository(ctx.db) };
  });
  after(() => ctx.close());

  test('"today" is Fortaleza time: 22:30 local (01:30 UTC next day) still counts as the same day', async () => {
    // Activity that ends on 2026-12-09 (2026-12-01 is a Tuesday, weekday 2).
    const created = await admin.post('/api/admin/activities', {
      title: 'Último Dia', type: 'event', categoryId: music.id, startDate: '2026-12-01', endDate: '2026-12-09',
      capacity: 10, schedules: [{ weekday: 2, startTime: '18:00', endTime: '20:00' }],
    });
    assert.equal(created.status, 201, created.text);
    const id = created.body.data.id;
    await admin.post(`/api/admin/activities/${id}/status`, { status: 'published' });
    const body = { name: 'Hora Local', phone: '88912120000', birthDate: '1990-01-01', consent: true };

    // 2026-12-10T01:30Z is 2026-12-09 22:30 in Fortaleza (UTC-3): still the last day.
    const lateEvening = new Date('2026-12-10T01:30:00Z');
    assert.match(enroll(repos, id, body, { status: 'pending', now: lateEvening }).protocol, PROTOCOL);
    // 03:01Z is already 00:01 of the 10th in Fortaleza: ended.
    assert.throws(
      () => enroll(repos, id, { ...body, name: 'Hora Local Dois', phone: '88912120001' },
        { status: 'pending', now: new Date('2026-12-10T03:01:00Z') }),
      (err) => err instanceof ConflictError && err.code === 'ACTIVITY_ENDED',
    );
    // Turns 18 on 2026-12-10: at 22:30 of the 9th in Fortaleza still 17 → guardian required.
    assert.throws(
      () => enroll(repos, id, { ...body, name: 'Quase Adulto', phone: '88912120002', birthDate: '2008-12-10' },
        { status: 'pending', now: lateEvening }),
      (err) => err instanceof ValidationError && Boolean(err.fields.guardianName),
    );
  });

  test('protocol: node:crypto alphabet, retries on collision, gives up after a few tries', () => {
    let calls = 0;
    const protocol = generateProtocol(() => { calls += 1; return calls < 3; });
    assert.match(protocol, PROTOCOL);
    assert.equal(calls, 3);
    assert.throws(() => generateProtocol(() => true), /protocolo/i);
  });
});
