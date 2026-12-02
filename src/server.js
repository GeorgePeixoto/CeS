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
app.listen(port, () => {
  console.log(`Núcleo Marcus Jussier rodando em http://localhost:${port}`);
});
