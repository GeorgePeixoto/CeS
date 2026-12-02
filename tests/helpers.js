// Test helpers: boot the real app on an in-memory DB and talk to it over HTTP.
import { createApp } from '../src/app.js';
import { createAdminUserRepository } from '../src/modules/admin-auth/repository.js';
import { createAdminUser } from '../src/modules/admin-auth/service.js';

export const silentLogger = { error() {}, warn() {}, info() {}, log() {} };

/** Creates an admin (fast bcrypt cost) and returns a client already logged in. */
export async function loginAsAdmin(ctx, { email = 'equipe@nucleo.local', password = 'senha-forte-1' } = {}) {
  const repo = createAdminUserRepository(ctx.db);
  if (!repo.findByEmail(email)) await createAdminUser(repo, { name: 'Equipe', email, password }, { cost: 4 });
  const client = ctx.client();
  const res = await client.post('/api/admin/login', { email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.text}`);
  return client;
}

export async function startTestApp(options = {}) {
  const app = createApp({
    dbPath: ':memory:', sessionSecret: 'test-secret', logger: silentLogger, ...options,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    app,
    db: app.locals.db,
    baseUrl,
    client: () => createClient(baseUrl),
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

/** Minimal HTTP client that keeps cookies between calls (like a browser session). */
export function createClient(baseUrl) {
  const cookies = new Map();

  async function request(method, path, body, { raw, headers: extraHeaders } = {}) {
    const headers = { ...extraHeaders };
    if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) headers['content-type'] = 'application/json';

    const res = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)),
      redirect: 'manual',
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const index = pair.indexOf('=');
      cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
    return { status: res.status, headers: res.headers, body: json, text };
  }

  return {
    cookies,
    get: (path, opts) => request('GET', path, undefined, opts),
    post: (path, body, opts) => request('POST', path, body, opts),
    put: (path, body) => request('PUT', path, body),
    delete: (path) => request('DELETE', path),
  };
}
