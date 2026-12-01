import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers.js';
import { safeNextPath } from '../../public/js/admin-guard.js';

describe('safeNextPath (post-login redirect)', () => {
  test('keeps paths inside /admin/', () => {
    assert.equal(safeNextPath('/admin/atividades.html'), '/admin/atividades.html');
    assert.equal(safeNextPath('/admin/inscricoes.html?activity=3'), '/admin/inscricoes.html?activity=3');
  });

  test('falls back to the dashboard for anything else (no open redirect)', () => {
    for (const bad of [null, '', '/', '/index.html', 'https://evil.example/admin/',
      '//evil.example/admin/', '/admin/../index.html', '/admin\\..\\x', 'javascript:alert(1)',
      '/admin/login.html']) {
      assert.equal(safeNextPath(bad), '/admin/', String(bad));
    }
  });
});

describe('admin pages are served', () => {
  let ctx;
  before(async () => { ctx = await startTestApp(); });
  after(() => ctx.close());

  for (const path of ['/admin/login.html', '/admin/', '/js/admin-guard.js', '/js/login.js']) {
    test(`GET ${path} → 200`, async () => {
      const res = await ctx.client().get(path);
      assert.equal(res.status, 200);
    });
  }
});
