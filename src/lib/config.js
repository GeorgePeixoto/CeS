// Parsing of environment values into the shapes createApp expects.

/**
 * TRUST_PROXY → Express "trust proxy". Empty = no proxy (default). A number is the count
 * of proxies in front of the app (use 1 behind a single Nginx/Render/Railway). `true`
 * trusts any X-Forwarded-For and lets clients spoof their IP, so prefer a number. Other
 * text is passed through (e.g. "loopback" or a list of IPs/subnets).
 */
export function parseTrustProxy(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '' || text === 'false') return false;
  if (text === 'true') return true;
  if (/^\d+$/.test(text)) return Number(text);
  return text;
}

const NODE_ENVS = ['development', 'production', 'test'];
const EXAMPLE_SECRET = 'troque-por-um-valor-aleatorio-longo'; // value shipped in .env.example
const MIN_SECRET_LENGTH = 32;

/**
 * Reads and checks the environment at startup. Throws one Error listing every problem,
 * so the server fails fast instead of running with a bad or insecure configuration.
 */
export function loadConfig(env) {
  const problems = [];

  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  if (!NODE_ENVS.includes(nodeEnv)) {
    problems.push(`NODE_ENV inválido ("${nodeEnv}"): use development, production ou test.`);
  }
  const production = nodeEnv === 'production';

  const portText = env.PORT?.trim() || '3000';
  const minPort = nodeEnv === 'test' ? 0 : 1; // 0 = random free port, only for tests
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port < minPort || port > 65535) {
    problems.push(`PORT inválida ("${portText}"): use um número inteiro de ${minPort} a 65535.`);
  }

  const dbPath = env.DB_PATH?.trim() || 'data/nucleo.db';
  if (production && dbPath === ':memory:') {
    problems.push('DB_PATH não pode ser ":memory:" em produção: os dados se perderiam a cada reinício.');
  }

  const sessionSecret = env.SESSION_SECRET ?? '';
  if (!sessionSecret) {
    problems.push('SESSION_SECRET não definido. Copie .env.example para .env e preencha o valor.');
  } else if (production && (sessionSecret === EXAMPLE_SECRET || sessionSecret.length < MIN_SECRET_LENGTH)) {
    problems.push(`SESSION_SECRET fraco para produção: use um valor aleatório próprio com pelo menos ${MIN_SECRET_LENGTH} caracteres.`);
  }

  if (problems.length) throw new Error(`Configuração inválida:\n- ${problems.join('\n- ')}`);
  return { nodeEnv, port, dbPath, sessionSecret, trustProxy: parseTrustProxy(env.TRUST_PROXY) };
}
