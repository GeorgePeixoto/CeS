// Runs the real src/server.js in a child process. Windows cannot deliver SIGTERM/SIGINT
// to another process, so the shutdown is requested over IPC (the same path PM2 uses);
// Ctrl+C is checked by hand.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'server.js');

function startServer(dbPath) {
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, NODE_ENV: 'test', PORT: '0', DB_PATH: dbPath, SESSION_SECRET: 'test-secret' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const listening = new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      const match = /http:\/\/localhost:(\d+)/.exec(output);
      if (match) { clearInterval(timer); resolve(`http://127.0.0.1:${match[1]}`); }
    }, 20);
    exited.then((code) => { clearInterval(timer); reject(new Error(`server exited (${code}): ${output}`)); });
  });
  return { child, listening, exited, output: () => output };
}

describe('server shutdown', () => {
  let dir;
  before(() => { dir = mkdtempSync(join(tmpdir(), 'nucleo-shutdown-')); });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('a shutdown request closes the server and the database, exiting with code 0', async () => {
    const dbPath = join(dir, 'nucleo.db');
    const server = startServer(dbPath);
    const baseUrl = await server.listening;
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);

    server.child.send('shutdown');
    const code = await server.exited;

    assert.equal(code, 0, server.output());
    assert.match(server.output(), /Servidor encerrado/);
    const wal = `${dbPath}-wal`;
    assert.ok(!existsSync(wal) || statSync(wal).size === 0, 'WAL should be checkpointed on close');
    await assert.rejects(fetch(`${baseUrl}/api/health`)); // no longer listening
  });
});
