import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, createClient } from '../helpers.js';
import { openDatabase } from '../../src/db/connection.js';
import { migrateDatabase } from '../../src/db/migrate.js';
import { parseTrustProxy } from '../../src/lib/config.js';
import { createAdminUserRepository, createSessionRepository } from '../../src/modules/admin-auth/repository.js';
import { createAdminUser } from '../../src/modules/admin-auth/service.js';
import { SqliteSessionStore } from '../../src/modules/admin-auth/session-store.js';

const CREDENTIALS = { email: 'equipe@nucleo.local', password: 'senha-forte-1' };
const HOUR = 60 * 60 * 1000;

/** Wraps the callback-style store methods in promises. */
const call = (store, method, ...args) => new Promise((resolve, reject) => {
  store[method](...args, (err, value) => (err ? reject(err) : resolve(value)));
});

describe('SqliteSessionStore', () => {
  let db;
  let now;
  let store;
  beforeEach(() => {
    db = openDatabase(':memory:');
    migrateDatabase(db);
    now = 1_000_000;
    store = new SqliteSessionStore({ repo: createSessionRepository(db), sweepMs: 0, now: () => now });
  });
  afterEach(() => store.stop());

  const sessionData = (expiresAt) => ({ cookie: { expires: new Date(expiresAt).toISOString() }, adminUserId: 7 });

  test('set then get returns the session; destroy removes it', async () => {
    await call(store, 'set', 'abc', sessionData(now + HOUR));
    assert.equal((await call(store, 'get', 'abc')).adminUserId, 7);

    await call(store, 'destroy', 'abc');
    assert.equal(await call(store, 'get', 'abc'), null);
  });

  test('set overwrites an existing session', async () => {
    await call(store, 'set', 'abc', sessionData(now + HOUR));
    await call(store, 'set', 'abc', { ...sessionData(now + HOUR), adminUserId: 9 });
    assert.equal((await call(store, 'get', 'abc')).adminUserId, 9);
  });

  test('an expired session is not returned and is removed by sweep', async () => {
    await call(store, 'set', 'old', sessionData(now + HOUR));
    await call(store, 'set', 'new', sessionData(now + 3 * HOUR));

    now += 2 * HOUR;
    assert.equal(await call(store, 'get', 'old'), null);
    assert.equal(store.sweep(), 1);
    assert.equal((await call(store, 'get', 'new')).adminUserId, 7);
  });

  test('touch extends the expiry', async () => {
    await call(store, 'set', 'abc', sessionData(now + HOUR));
    await call(store, 'touch', 'abc', sessionData(now + 3 * HOUR));
    now += 2 * HOUR;
    assert.equal((await call(store, 'get', 'abc')).adminUserId, 7);
  });

  test('database errors go to the callback instead of throwing', async () => {
    db.close();
    await assert.rejects(call(store, 'get', 'abc'));
  });
});

describe('sessions in the app', () => {
  test('a logged-in session survives an app restart on the same database', async () => {
    const db = openDatabase(':memory:');
    const first = await startTestApp({ db });
    await createAdminUser(createAdminUserRepository(db), { name: 'Equipe', ...CREDENTIALS }, { cost: 4 });
    const client = first.client();
    assert.equal((await client.post('/api/admin/login', CREDENTIALS)).status, 200);
    await first.close();

    const second = await startTestApp({ db });
    try {
      const restarted = createClient(second.baseUrl);
      for (const [name, value] of client.cookies) restarted.cookies.set(name, value);
      assert.equal((await restarted.get('/api/admin/me')).status, 200);
    } finally {
      await second.close();
    }
  });

  test('logout deletes the session row', async () => {
    const ctx = await startTestApp();
    try {
      await createAdminUser(createAdminUserRepository(ctx.db), { name: 'Equipe', ...CREDENTIALS }, { cost: 4 });
      const client = ctx.client();
      await client.post('/api/admin/login', CREDENTIALS);
      const count = () => ctx.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
      assert.equal(count(), 1);
      await client.post('/api/admin/logout');
      assert.equal(count(), 0);
    } finally {
      await ctx.close();
    }
  });
});

describe('TRUST_PROXY', () => {
  test('parseTrustProxy', () => {
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy(''), false);
    assert.equal(parseTrustProxy('false'), false);
    assert.equal(parseTrustProxy('true'), true);
    assert.equal(parseTrustProxy(' 1 '), 1);
    assert.equal(parseTrustProxy('loopback'), 'loopback');
  });

  /** Logs in through a fake TLS-terminating proxy, with NODE_ENV=production (secure cookie). */
  async function loginBehindProxy(trustProxy) {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let ctx;
    try {
      ctx = await startTestApp({ trustProxy });
    } finally {
      process.env.NODE_ENV = previous;
    }
    try {
      await createAdminUser(createAdminUserRepository(ctx.db), { name: 'Equipe', ...CREDENTIALS }, { cost: 4 });
      const res = await ctx.client().post('/api/admin/login', CREDENTIALS, {
        headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9' },
      });
      return res.headers.getSetCookie().join(';');
    } finally {
      await ctx.close();
    }
  }

  test('behind a trusted proxy, the secure session cookie is sent', async () => {
    assert.match(await loginBehindProxy(1), /nmj\.sid=.*Secure/i);
  });

  test('without TRUST_PROXY, the secure cookie is withheld (why the setting is needed)', async () => {
    assert.equal(await loginBehindProxy(false), '');
  });

  test('the login limit uses the client IP from X-Forwarded-For when the proxy is trusted', async () => {
    const ctx = await startTestApp({ trustProxy: 1 });
    try {
      await createAdminUser(createAdminUserRepository(ctx.db), { name: 'Equipe', ...CREDENTIALS }, { cost: 4 });
      const attempt = (ip) => ctx.client().post('/api/admin/login', { ...CREDENTIALS, password: 'errada-123' }, {
        headers: { 'x-forwarded-for': ip },
      });
      for (let i = 0; i < 5; i += 1) await attempt('198.51.100.1');
      assert.equal((await attempt('198.51.100.1')).status, 429);
      assert.equal((await attempt('198.51.100.2')).status, 401); // another client is not blocked
    } finally {
      await ctx.close();
    }
  });
});
