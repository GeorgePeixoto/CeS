import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTestApp, silentLogger } from '../helpers.js';
import { errorHandler } from '../../src/lib/http.js';
import { createApp } from '../../src/app.js';
import { openDatabase } from '../../src/db/connection.js';
import { ValidationError, ConflictError } from '../../src/lib/errors.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
// Chart.js 4.4.1 from cdnjs; the hash was computed from the downloaded file and matches the one cdnjs publishes.
const CHART_JS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
const CHART_JS_SRI = 'sha512-CQBWl4fJHWbryGE+Pc7UAxWMUMNMWzWxF4SQo9CgkJIN1kx6djDQZjh3Y8SZ1d+6I+1zze6Z7kHXO7q3UyZAWw==';

describe('createApp', () => {
  let ctx;
  before(async () => { ctx = await startTestApp(); });
  after(() => ctx.close());

  test('GET /api/health → 200 ok', async () => {
    const res = await ctx.client().get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { data: { status: 'ok' } });
  });

  test('GET /api/health → 503 DB_UNAVAILABLE when the database fails, logging the cause', async () => {
    const logged = [];
    const broken = await startTestApp({ logger: { ...silentLogger, error: (err) => logged.push(err) } });
    try {
      broken.db.close();
      const res = await broken.client().get('/api/health');

      assert.equal(res.status, 503);
      assert.deepEqual(res.body, { error: { code: 'DB_UNAVAILABLE', message: 'Banco de dados indisponível.' } });
      assert.equal(logged.length, 1, 'the real error must be logged');
      assert.doesNotMatch(res.text, /sqlite|database is not open/i);
    } finally {
      await broken.close();
    }
  });

  test('unknown API route → 404 NOT_FOUND as JSON', async () => {
    const res = await ctx.client().get('/api/nao-existe');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('malformed JSON body → 400, not 500', async () => {
    const res = await ctx.client().post('/api/health', '{"broken":', { raw: true });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('sets basic security headers and hides x-powered-by', async () => {
    const res = await ctx.client().get('/api/health');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('sends a Content-Security-Policy without unsafe-inline or external origins', async () => {
    const csp = (await ctx.client().get('/')).headers.get('content-security-policy');
    assert.ok(csp, 'CSP header missing');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /style-src 'self'(;|$)/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|https?:/);
  });

  test('only /admin/relatorios.html also allows the exact Chart.js 4.4.1 file (decision K)', async () => {
    const scriptSrc = async (path) => {
      const csp = (await ctx.client().get(path)).headers.get('content-security-policy') ?? '';
      assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/, path);
      return csp.split('; ').find((d) => d.startsWith('script-src'));
    };
    for (const path of ['/admin/relatorios.html', '/admin/relatorios.html?from=2026-01-01&category=1']) {
      assert.equal(await scriptSrc(path), `script-src 'self' ${CHART_JS_URL}`, path);
    }
    for (const path of ['/', '/admin/presenca.html', '/admin/relatorios', '/js/admin-reports.js', '/api/health', '/api/admin/reports/summary']) {
      assert.equal(await scriptSrc(path), "script-src 'self'", path);
    }
    // A missing file gets Express's own 404 policy (default-src 'none'): never the CDN either.
    const missing = (await ctx.client().get('/admin/relatorios.htmlx')).headers.get('content-security-policy') ?? '';
    assert.doesNotMatch(missing, /cdnjs/);
  });

  test('external scripts: only the Chart.js file on the reports page, with SHA-512 SRI and crossorigin="anonymous"', () => {
    const htmlFiles = readdirSync(PUBLIC_DIR, { recursive: true }).filter((f) => f.endsWith('.html'));
    let found = 0;
    for (const file of htmlFiles) {
      const html = readFileSync(join(PUBLIC_DIR, file), 'utf8');
      for (const [tag] of html.matchAll(/<script\b[^>]*\ssrc="(?:https?:)?\/\/[^"]*"[^>]*>/g)) {
        found += 1;
        assert.equal(file.replaceAll('\\', '/'), 'admin/relatorios.html', `${file}: script externo fora da página de relatórios`);
        assert.match(tag, new RegExp(`\\ssrc="${CHART_JS_URL.replaceAll('.', '\\.')}"`), tag);
        assert.match(tag, new RegExp(`\\sintegrity="${CHART_JS_SRI.replace(/[+/=]/g, '\\$&')}"`), tag);
        assert.match(tag, /\scrossorigin="anonymous"/, tag);
      }
    }
    assert.equal(found, 1, 'the reports page loads Chart.js exactly once');
  });

  test('sends HSTS only in production', async () => {
    assert.equal((await ctx.client().get('/api/health')).headers.get('strict-transport-security'), null);

    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const hsts = (await ctx.client().get('/api/health')).headers.get('strict-transport-security');
      assert.match(hsts ?? '', /max-age=31536000/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  test('HTML pages have no inline scripts or styles (the CSP would block them)', () => {
    const htmlFiles = readdirSync(PUBLIC_DIR, { recursive: true }).filter((f) => f.endsWith('.html'));
    assert.ok(htmlFiles.length > 0);
    for (const file of htmlFiles) {
      const html = readFileSync(join(PUBLIC_DIR, file), 'utf8');
      const inlineScripts = [...html.matchAll(/<script\b([^>]*)>/g)].filter(([, attrs]) => !/\ssrc=/.test(attrs));
      assert.equal(inlineScripts.length, 0, `${file}: <script> inline`);
      assert.doesNotMatch(html, /<style\b|\sstyle=|\son[a-z]+=/i, `${file}: style ou handler inline`);
    }
  });

  test('serves the public home page', async () => {
    const res = await ctx.client().get('/');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
  });
});

describe('app.locals.close', () => {
  const spyStops = (app) => {
    const stopped = [];
    for (const name of ['sessionStore', 'loginLimiter']) {
      const target = app.locals[name];
      const original = target.stop.bind(target);
      target.stop = () => { stopped.push(name); original(); };
    }
    return stopped;
  };

  test('stops the periodic timers and closes the database the app opened', () => {
    const app = createApp({ dbPath: ':memory:', sessionSecret: 'x', logger: silentLogger });
    const stopped = spyStops(app);
    app.locals.close();
    assert.deepEqual(stopped.sort(), ['loginLimiter', 'sessionStore']);
    assert.equal(app.locals.db.isOpen, false);
  });

  test('leaves a database passed in by the caller open', () => {
    const db = openDatabase(':memory:');
    const app = createApp({ db, sessionSecret: 'x', logger: silentLogger });
    app.locals.close();
    assert.equal(db.isOpen, true);
    db.close();
  });

  test('also stops the enrollment limiters (lookup and public enrollment)', () => {
    const app = createApp({ dbPath: ':memory:', sessionSecret: 'x', logger: silentLogger });
    const stopped = [];
    for (const name of ['lookupLimiter', 'enrollLimiter']) {
      const target = app.locals[name];
      const original = target.stop;
      target.stop = () => { stopped.push(name); original(); };
    }
    app.locals.close();
    assert.deepEqual(stopped.sort(), ['enrollLimiter', 'lookupLimiter']);
  });
});

describe('errorHandler', () => {
  let server;
  let baseUrl;
  before(async () => {
    const app = express();
    app.get('/validation', () => { throw new ValidationError({ name: 'Obrigatório.' }); });
    app.get('/conflict', async () => { throw new ConflictError('NO_SEATS', 'Sem vagas.'); });
    app.get('/boom', async () => { throw new Error('secret internal detail'); });
    app.use(errorHandler({ logger: silentLogger }));
    server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  test('ValidationError → 400 with fields', async () => {
    const res = await fetch(`${baseUrl}/validation`);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(body.error.fields, { name: 'Obrigatório.' });
  });

  test('async HttpError keeps its status and code', async () => {
    const res = await fetch(`${baseUrl}/conflict`);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, 'NO_SEATS');
  });

  test('error after the response started is passed on (no "headers already sent" crash)', () => {
    const err = new Error('late failure');
    const res = {
      headersSent: true,
      status() { throw new Error('must not set the status after headers were sent'); },
    };
    let forwarded;
    errorHandler({ logger: silentLogger })(err, {}, res, (e) => { forwarded = e; });
    assert.equal(forwarded, err);
  });

  test('unexpected error → 500 without leaking details', async () => {
    const res = await fetch(`${baseUrl}/boom`);
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.doesNotMatch(text, /secret internal detail|at .*\.js/);
    assert.equal(JSON.parse(text).error.code, 'INTERNAL_ERROR');
  });
});
