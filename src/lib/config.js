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
