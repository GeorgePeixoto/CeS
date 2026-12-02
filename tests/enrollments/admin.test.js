// T17: admin API for enrollments and participants, plus the real seat count in activities.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAsAdmin } from '../helpers.js';
import {
  yearsAgo, person, setupCatalog, createActivity, activityBody, RELAXED_LIMITS,
} from './fixtures.js';

describe('admin enrollments and participants API', () => {
  let ctx;
  let admin;
  let visitor;
  let music;

  const enrollIn = async (activityId, body) => {
    const res = await visitor.post(`/api/activities/${activityId}/enrollments`, body);
    assert.equal(res.status, 201, res.text);
    return res.body.data;
  };
  const listFor = async (query) => {
    const res = await admin.get(`/api/admin/enrollments${query}`);
    assert.equal(res.status, 200, res.text);
    return res.body.data;
  };
  const setStatus = (id, status) => admin.post(`/api/admin/enrollments/${id}/status`, { status });

  before(async () => {
    ctx = await startTestApp({ limits: RELAXED_LIMITS });
    admin = await loginAsAdmin(ctx);
    visitor = ctx.client();
    music = await setupCatalog(admin);
  });
  after(() => ctx.close());

  test('criterion 9: every /api/admin/enrollments* and /api/admin/participants* route → 401 without a session', async () => {
    const anonymous = ctx.client();
    for (const [method, path, payload] of [
      ['get', '/api/admin/enrollments'],
      ['post', '/api/admin/enrollments/1/status', { status: 'confirmed' }],
      ['post', '/api/admin/activities/1/enrollments', person()],
      ['get', '/api/admin/participants'],
      ['get', '/api/admin/participants/1'],
      ['put', '/api/admin/participants/1', person()],
    ]) {
      const res = await anonymous[method](path, payload);
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    }
  });

  test('list: filters by activity, status and q (name, protocol or phone); only the fields the SPEC lists', async () => {
    const a = await createActivity(admin, music.id, { title: 'Turma de Filtro A' });
    const b = await createActivity(admin, music.id, { title: 'Turma de Filtro B' });
    const first = await enrollIn(a.id, person({ name: 'Helena Filtro', phone: '88910101010' }));
    await enrollIn(a.id, person({ name: 'Igor Filtro', phone: '88920202020' }));
    await enrollIn(b.id, person({ name: 'Helena Filtro', phone: '88910101010' }));

    const ofA = await listFor(`?activity=${a.id}`);
    assert.equal(ofA.length, 2);
    assert.ok(ofA.every((e) => e.activity.id === a.id));

    const row = ofA.find((e) => e.protocol === first.protocol);
    assert.deepEqual(Object.keys(row).sort(), ['activity', 'createdAt', 'id', 'participant', 'protocol', 'status', 'updatedAt']);
    assert.deepEqual(Object.keys(row.participant).sort(), ['age', 'guardianName', 'guardianPhone', 'id', 'name', 'phone']);
    assert.equal(row.participant.age, 30);

    assert.equal((await listFor(`?activity=${a.id}&q=helena`)).length, 1);
    assert.equal((await listFor(`?q=${first.protocol.toLowerCase()}`)).length, 1);
    assert.equal((await listFor('?q=(88) 92020')).length, 1);
    assert.equal((await listFor(`?activity=${a.id}&status=confirmed`)).length, 0);
    assert.equal((await listFor(`?activity=${a.id}&status=pending`)).length, 2);
  });

  test('list: invalid filters → 400 with fields, never 500', async () => {
    for (const [query, field] of [
      ['?activity=abc', 'activity'], ['?activity=0', 'activity'], ['?status=open', 'status'],
      ['?status=pending&status=cancelled', 'status'], [`?q=${'a'.repeat(101)}`, 'q'], ['?q=a&q=b', 'q'],
    ]) {
      const res = await admin.get(`/api/admin/enrollments${query}`);
      assert.equal(res.status, 400, query);
      assert.ok(res.body.error.fields[field], query);
    }
  });

  test('status: pending → confirmed → cancelled; cancelled is final; confirmed cannot go back; same status is a no-op', async () => {
    const activity = await createActivity(admin, music.id);
    await enrollIn(activity.id, person({ name: 'Status Teste', phone: '88930303030' }));
    const [row] = await listFor(`?activity=${activity.id}`);

    assert.equal((await setStatus(row.id, 'confirmed')).body.data.status, 'confirmed');
    assert.equal((await setStatus(row.id, 'confirmed')).status, 200);
    const back = await setStatus(row.id, 'pending');
    assert.equal(back.status, 409);
    assert.equal(back.body.error.code, 'INVALID_STATUS_TRANSITION');
    assert.equal((await setStatus(row.id, 'cancelled')).body.data.status, 'cancelled');
    for (const status of ['pending', 'confirmed']) {
      const res = await setStatus(row.id, status);
      assert.equal(res.status, 409, status);
      assert.equal(res.body.error.code, 'INVALID_STATUS_TRANSITION');
    }
    const invalid = await setStatus(row.id, 'aprovada');
    assert.equal(invalid.status, 400);
    assert.ok(invalid.body.error.fields.status);
    for (const id of ['999999', 'abc', '0']) assert.equal((await setStatus(id, 'confirmed')).status, 404, id);
  });

  test('criterion 8: cancelling gives the seat back in the catalog', async () => {
    const activity = await createActivity(admin, music.id, { capacity: 1 });
    await enrollIn(activity.id, person({ name: 'Vaga Unica', phone: '88940404040' }));
    assert.equal((await visitor.get(`/api/activities/${activity.id}`)).body.data.soldOut, true);
    const [row] = await listFor(`?activity=${activity.id}`);
    await setStatus(row.id, 'cancelled');
    const detail = (await visitor.get(`/api/activities/${activity.id}`)).body.data;
    assert.equal(detail.seatsAvailable, 1);
    assert.equal(detail.soldOut, false);
  });

  test('CAPACITY_BELOW_ENROLLED now uses the real count', async () => {
    const activity = await createActivity(admin, music.id, { capacity: 5 });
    await enrollIn(activity.id, person({ name: 'Cap Um', phone: '88950505001' }));
    await enrollIn(activity.id, person({ name: 'Cap Dois', phone: '88950505002' }));
    const body = activityBody(music.id, { startOffset: 0 });
    const tooSmall = await admin.put(`/api/admin/activities/${activity.id}`, { ...body, startDate: activity.startDate, endDate: activity.endDate, schedules: activity.schedules, capacity: 1 });
    assert.equal(tooSmall.status, 409);
    assert.equal(tooSmall.body.error.code, 'CAPACITY_BELOW_ENROLLED');
    const enough = await admin.put(`/api/admin/activities/${activity.id}`, { ...body, startDate: activity.startDate, endDate: activity.endDate, schedules: activity.schedules, capacity: 2 });
    assert.equal(enough.status, 200, enough.text);
    assert.equal(enough.body.data.seatsAvailable, 0);
  });

  test('manual enrollment (staff): confirmed right away, explicit consent required, same seat and activity rules', async () => {
    const activity = await createActivity(admin, music.id, { capacity: 1 });
    const noConsent = await admin.post(`/api/admin/activities/${activity.id}/enrollments`, person({ name: 'Presencial Sem', consent: undefined }));
    assert.equal(noConsent.status, 400);
    assert.ok(noConsent.body.error.fields.consent);

    const ok = await admin.post(`/api/admin/activities/${activity.id}/enrollments`, person({ name: 'Presencial Com', phone: '88960606060', status: 'pending' }));
    assert.equal(ok.status, 201, ok.text);
    assert.equal(ok.body.data.status, 'confirmed');
    assert.equal(ok.body.data.participant.name, 'Presencial Com');

    const full = await admin.post(`/api/admin/activities/${activity.id}/enrollments`, person({ name: 'Presencial Lotado', phone: '88960606061' }));
    assert.equal(full.status, 409);
    assert.equal(full.body.error.code, 'NO_SEATS');

    const draft = await createActivity(admin, music.id, { status: 'draft' });
    assert.equal((await admin.post(`/api/admin/activities/${draft.id}/enrollments`, person())).status, 404);
  });

  describe('participants', () => {
    let participantId;
    before(async () => {
      const activity = await createActivity(admin, music.id, { title: 'Turma do Histórico' });
      await enrollIn(activity.id, person({
        name: 'Otávio Participante', phone: '88970707070', email: 'otavio@exemplo.com', birthDate: yearsAgo(14),
        guardianName: 'Mãe do Otávio', guardianPhone: '88970707071',
      }));
      const list = (await admin.get('/api/admin/participants?q=otavio')).body.data;
      assert.equal(list.length, 1);
      participantId = list[0].id;
    });

    test('list with q (name without accents or phone digits) and enrollment counts', async () => {
      const [row] = (await admin.get('/api/admin/participants?q=OTÁVIO')).body.data;
      assert.equal(row.name, 'Otávio Participante');
      assert.equal(row.totalEnrollments, 1);
      assert.equal(row.activeEnrollments, 1);
      assert.equal((await admin.get('/api/admin/participants?q=70707070')).body.data.length, 1);
      assert.equal((await admin.get(`/api/admin/participants?q=${'a'.repeat(101)}`)).status, 400);
    });

    test('detail has contact data and the enrollment history', async () => {
      const res = await admin.get(`/api/admin/participants/${participantId}`);
      assert.equal(res.status, 200);
      const p = res.body.data;
      assert.equal(p.email, 'otavio@exemplo.com');
      assert.equal(p.birthDate, yearsAgo(14));
      assert.equal(p.age, 14);
      assert.equal(p.enrollments.length, 1);
      assert.equal(p.enrollments[0].activity.title, 'Turma do Histórico');
      for (const id of ['999999', 'abc']) assert.equal((await admin.get(`/api/admin/participants/${id}`)).status, 404);
    });

    test('PUT replaces the record with the same rules; extra fields are ignored', async () => {
      const base = {
        name: 'Otávio Corrigido', phone: '(88) 97070-7070', email: '', birthDate: yearsAgo(14),
        guardianName: 'Mãe do Otávio', guardianPhone: '88970707072',
      };
      const res = await admin.put(`/api/admin/participants/${participantId}`, { ...base, id: 1, createdAt: 'x' });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.name, 'Otávio Corrigido');
      assert.equal(res.body.data.email, null);
      assert.equal(res.body.data.guardianPhone, '88970707072');
      assert.equal(res.body.data.id, participantId);

      const noGuardian = await admin.put(`/api/admin/participants/${participantId}`, { ...base, guardianName: '', guardianPhone: '' });
      assert.equal(noGuardian.status, 400);
      assert.ok(noGuardian.body.error.fields.guardianName);

      const adult = await admin.put(`/api/admin/participants/${participantId}`, { ...base, birthDate: yearsAgo(20) });
      assert.equal(adult.body.data.guardianName, null, 'adults keep no guardian data');

      assert.equal((await admin.put(`/api/admin/participants/${participantId}`, { ...base, name: 'Ot' })).status, 400);
      assert.equal((await admin.put('/api/admin/participants/999999', base)).status, 404);
    });
  });
});
