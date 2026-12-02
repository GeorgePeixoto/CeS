import { createApp } from './app.js';
import { loadConfig } from './lib/config.js';

let app;
let port;
try {
  const config = loadConfig(process.env);
  port = config.port;
  app = createApp({ dbPath: config.dbPath, sessionSecret: config.sessionSecret, trustProxy: config.trustProxy });
} catch (err) {
  console.error(`Não foi possível iniciar: ${err.message}`);
  process.exit(1);
}
const server = app.listen(port, () => {
  console.log(`Núcleo Marcus Jussier rodando em http://localhost:${server.address().port}`);
});

// Graceful shutdown: stop accepting connections, let requests in progress finish,
// then stop the timers and close SQLite. If that takes too long, exit anyway.
const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${reason}: encerrando...`);
  setTimeout(() => {
    console.error(`Encerramento passou de ${SHUTDOWN_TIMEOUT_MS / 1000}s; saindo à força.`);
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  server.close((err) => {
    try {
      app.locals.close();
    } catch (closeErr) {
      console.error(closeErr);
      process.exit(1);
    }
    if (err) {
      console.error(err);
      process.exit(1);
    }
    console.log('Servidor encerrado.');
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => shutdown('SIGTERM recebido'));
process.on('SIGINT', () => shutdown('SIGINT recebido (Ctrl+C)'));
// Windows cannot send signals to another process: PM2 and the tests ask over IPC instead.
if (process.send) process.on('message', (msg) => { if (msg === 'shutdown') shutdown('Pedido de desligamento recebido'); });
