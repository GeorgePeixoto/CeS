import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/lib/config.js';

const STRONG_SECRET = 'x'.repeat(32);
const EXAMPLE_SECRET = 'troque-por-um-valor-aleatorio-longo';

describe('loadConfig', () => {
  test('defaults for local development', () => {
    assert.deepEqual(loadConfig({ SESSION_SECRET: 'dev' }), {
      nodeEnv: 'development', port: 3000, dbPath: 'data/nucleo.db', sessionSecret: 'dev', trustProxy: false,
    });
  });

  test('reads every variable', () => {
    const config = loadConfig({
      NODE_ENV: 'production', PORT: '8080', DB_PATH: '/srv/nucleo.db', SESSION_SECRET: STRONG_SECRET, TRUST_PROXY: '1',
    });
    assert.deepEqual(config, {
      nodeEnv: 'production', port: 8080, dbPath: '/srv/nucleo.db', sessionSecret: STRONG_SECRET, trustProxy: 1,
    });
  });

  test('SESSION_SECRET is always required', () => {
    assert.throws(() => loadConfig({}), /SESSION_SECRET não definido/);
    assert.throws(() => loadConfig({ SESSION_SECRET: '' }), /SESSION_SECRET não definido/);
  });

  test('in production, refuses the .env.example secret and secrets shorter than 32 characters', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: EXAMPLE_SECRET }), /SESSION_SECRET/);
    assert.throws(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(31) }), /SESSION_SECRET/);
  });

  test('in development, the .env.example secret is accepted (local use)', () => {
    assert.equal(loadConfig({ SESSION_SECRET: EXAMPLE_SECRET }).sessionSecret, EXAMPLE_SECRET);
  });

  test('NODE_ENV must be development, production or test', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'prod', SESSION_SECRET: 'dev' }), /NODE_ENV/);
    for (const nodeEnv of ['development', 'production', 'test']) {
      assert.equal(loadConfig({ NODE_ENV: nodeEnv, SESSION_SECRET: STRONG_SECRET }).nodeEnv, nodeEnv);
    }
  });

  test('PORT must be an integer from 1 to 65535', () => {
    for (const port of ['0', '65536', 'abc', '3000.5', '-1']) {
      assert.throws(() => loadConfig({ PORT: port, SESSION_SECRET: 'dev' }), /PORT/, port);
    }
    assert.equal(loadConfig({ PORT: '1', SESSION_SECRET: 'dev' }).port, 1);
    assert.equal(loadConfig({ PORT: '65535', SESSION_SECRET: 'dev' }).port, 65535);
  });

  test('PORT=0 (random free port) is accepted only when NODE_ENV=test', () => {
    assert.equal(loadConfig({ NODE_ENV: 'test', PORT: '0', SESSION_SECRET: 'dev' }).port, 0);
    assert.throws(() => loadConfig({ NODE_ENV: 'production', PORT: '0', SESSION_SECRET: STRONG_SECRET }), /PORT/);
  });

  test('DB_PATH cannot be :memory: in production', () => {
    assert.throws(
      () => loadConfig({ NODE_ENV: 'production', DB_PATH: ':memory:', SESSION_SECRET: STRONG_SECRET }),
      /DB_PATH/,
    );
    assert.equal(loadConfig({ DB_PATH: ':memory:', SESSION_SECRET: 'dev' }).dbPath, ':memory:');
  });

  test('reports every problem at once', () => {
    assert.throws(
      () => loadConfig({ NODE_ENV: 'production', PORT: 'abc', DB_PATH: ':memory:' }),
      (err) => ['PORT', 'DB_PATH', 'SESSION_SECRET'].every((name) => err.message.includes(name)),
    );
  });
});
