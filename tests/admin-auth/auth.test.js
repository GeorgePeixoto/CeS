import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers.js';
import { createApp } from '../../src/app.js';
import { createAdminUserRepository } from '../../src/modules/admin-auth/repository.js';
import { createAdminUser, createLoginLimiter } from '../../src/modules/admin-auth/service.js';

const CREDENTIALS = { email: 'equipe@nucleo.local', password: 'senha-forte-1' };

describe('admin auth API', () => {
  let ctx;
  before(async () => {
    ctx = await startTestApp();
    await createAdminUser(
      createAdminUserRepository(ctx.db),
      { name: 'Equipe', ...CREDENTIALS },
      { cost: 4 },
    );
  });
  after(() => ctx.close());

  test('login with valid credentials sets a session cookie and /me returns the user', async () => {
    const client = ctx.client();
    const login = await client.post('/api/admin/login', CREDENTIALS);

    assert.equal(login.status, 200);
    assert.deepEqual(Object.keys(login.body.data).sort(), ['email', 'id', 'name']);
    const cookie = login.headers.getSetCookie().join(';');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);

    const me = await client.get('/api/admin/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.email, CREDENTIALS.email);
  });

  test('login is case-insensitive on e-mail', async () => {
    const res = await ctx.client().post('/api/admin/login', { ...CREDENTIALS, email: 'EQUIPE@nucleo.local' });
    assert.equal(res.status, 200);
  });

  test('wrong password and unknown e-mail get the same 401 message', async () => {
    const wrongPassword = await ctx.client().post('/api/admin/login', { ...CREDENTIALS, password: 'errada-123' });
    const unknownEmail = await ctx.client().post('/api/admin/login', { email: 'x@nucleo.local', password: 'errada-123' });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(wrongPassword.body.error.message, unknownEmail.body.error.message);
  });

  test('missing fields → 400', async () => {
    const res = await ctx.client().post('/api/admin/login', {});
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.email);
    assert.ok(res.body.error.fields.password);
  });

  test('login password over 72 UTF-8 bytes → 400 (37 accented characters)', async () => {
    const res = await ctx.client().post('/api/admin/login', { ...CREDENTIALS, password: 'á'.repeat(37) });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.password);
  });

  test('every /api/admin route requires a session, even unknown ones', async () => {
    const client = ctx.client();
    for (const path of ['/api/admin/me', '/api/admin/qualquer-rota-protegida']) {
      const res = await client.get(path);
      assert.equal(res.status, 401, path);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    }
  });

  test('logged-in user gets 404 (not 401) for unknown admin routes', async () => {
    const client = ctx.client();
    await client.post('/api/admin/login', CREDENTIALS);
    const res = await client.get('/api/admin/qualquer-rota-protegida');
    assert.equal(res.status, 404);
  });

  test('logout ends the session', async () => {
    const client = ctx.client();
    await client.post('/api/admin/login', CREDENTIALS);
    const logout = await client.post('/api/admin/logout');
    assert.equal(logout.status, 204);
    assert.equal((await client.get('/api/admin/me')).status, 401);
  });

  test('session id changes on login (no session fixation)', async () => {
    const client = ctx.client();
    await client.post('/api/admin/login', CREDENTIALS);
    const first = client.cookies.get('nmj.sid');
    await client.post('/api/admin/login', CREDENTIALS);
    assert.notEqual(client.cookies.get('nmj.sid'), first);
  });

  test('password with spaces at the ends is not trimmed on login', async () => {
    const credentials = { email: 'espacos@nucleo.local', password: '  senha com espaços  ' };
    await createAdminUser(createAdminUserRepository(ctx.db), { name: 'Espaços', ...credentials }, { cost: 4 });

    assert.equal((await ctx.client().post('/api/admin/login', credentials)).status, 200);
    const trimmed = await ctx.client().post('/api/admin/login', { ...credentials, password: credentials.password.trim() });
    assert.equal(trimmed.status, 401);
  });

  test('responses never include the password hash', async () => {
    const client = ctx.client();
    const login = await client.post('/api/admin/login', CREDENTIALS);
    const me = await client.get('/api/admin/me');
    assert.doesNotMatch(login.text + me.text, /\$2[aby]\$|password/i);
  });
});

describe('login rate limit', () => {
  let ctx;
  beforeEach(async () => {
    ctx?.close();
    ctx = await startTestApp();
    await createAdminUser(createAdminUserRepository(ctx.db), { name: 'Equipe', ...CREDENTIALS }, { cost: 4 });
  });
  after(() => ctx.close());

  test('6th attempt after 5 failures in the window → 429, even with the right password', async () => {
    const client = ctx.client();
    for (let i = 0; i < 5; i += 1) {
      const res = await client.post('/api/admin/login', { ...CREDENTIALS, password: 'errada-123' });
      assert.equal(res.status, 401);
    }
    const blocked = await client.post('/api/admin/login', CREDENTIALS);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  });

  test('simultaneous wrong logins cannot get past the limit (attempt is reserved before bcrypt)', async () => {
    const attempts = Array.from({ length: 10 }, () => ctx.client().post('/api/admin/login', { ...CREDENTIALS, password: 'errada-123' }));
    const statuses = (await Promise.all(attempts)).map((res) => res.status);

    assert.equal(statuses.filter((s) => s === 401).length, 5);
    assert.equal(statuses.filter((s) => s === 429).length, 5);
  });

  test('a successful login resets the failure count', async () => {
    const client = ctx.client();
    for (let i = 0; i < 4; i += 1) await client.post('/api/admin/login', { ...CREDENTIALS, password: 'errada-123' });
    assert.equal((await client.post('/api/admin/login', CREDENTIALS)).status, 200);
    for (let i = 0; i < 4; i += 1) await client.post('/api/admin/login', { ...CREDENTIALS, password: 'errada-123' });
    assert.equal((await client.post('/api/admin/login', CREDENTIALS)).status, 200);
  });
});

describe('createLoginLimiter', () => {
  const WINDOW = 15 * 60_000;
  let now;
  let limiter;
  const make = (options) => {
    now = 0;
    limiter = createLoginLimiter({ max: 5, ipMax: 20, windowMs: WINDOW, now: () => now, ...options });
    return limiter;
  };
  afterEach(() => limiter.stop());

  test('blocks a key after max attempts and unblocks when the window passes', () => {
    make();
    for (let i = 0; i < 5; i += 1) assert.equal(limiter.tryAcquire('k', '1.1.1.1'), true);
    assert.equal(limiter.tryAcquire('k', '1.1.1.1'), false);
    assert.equal(limiter.tryAcquire('other', '1.1.1.1'), true);

    now = WINDOW + 1;
    assert.equal(limiter.tryAcquire('k', '1.1.1.1'), true);
  });

  test('blocks an IP after ipMax attempts across different e-mails (password spraying)', () => {
    make();
    for (let i = 0; i < 20; i += 1) assert.equal(limiter.tryAcquire(`user${i}`, '6.6.6.6'), true);
    assert.equal(limiter.tryAcquire('user-new', '6.6.6.6'), false);
    assert.equal(limiter.tryAcquire('user-new', '7.7.7.7'), true);
  });

  test('release clears the key and gives the attempt back to the IP', () => {
    make({ ipMax: 2 });
    limiter.tryAcquire('a', '1.1.1.1');
    limiter.tryAcquire('b', '1.1.1.1');
    assert.equal(limiter.tryAcquire('c', '1.1.1.1'), false);
    limiter.release('b', '1.1.1.1');
    assert.equal(limiter.tryAcquire('c', '1.1.1.1'), true);
  });

  test('sweep drops expired entries', () => {
    make();
    limiter.tryAcquire('k', '1.1.1.1');
    assert.equal(limiter.size, 2);
    now = WINDOW + 1;
    limiter.sweep();
    assert.equal(limiter.size, 0);
  });

  test('never holds more than maxEntries (oldest entries are evicted)', () => {
    make({ maxEntries: 10, ipMax: Infinity });
    for (let i = 0; i < 100; i += 1) limiter.tryAcquire(`user${i}`, '1.1.1.1');
    assert.ok(limiter.size <= 10, `size ${limiter.size}`);
  });
});

describe('configuration', () => {
  test('createApp refuses to start without a session secret', () => {
    assert.throws(() => createApp({ dbPath: ':memory:', sessionSecret: '' }), /SESSION_SECRET/);
  });

  test('createApp requires dbPath or db (no silent in-memory fallback)', () => {
    assert.throws(() => createApp({ sessionSecret: 'x' }), /dbPath/);
  });
});
