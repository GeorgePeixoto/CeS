// Shared HTTP middleware. Express 5 forwards rejected promises from async handlers
// to the error handler, so routes can simply `throw`.
import { HttpError, NotFoundError } from './errors.js';

// Only same-origin files: inline <script>/<style>, on* handlers and CDNs are blocked.
const cspWith = (scriptSrc) => [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Chart.js 4.4.1 (cdnjs). Only this exact file, and only on the reports page; the page
// loads it with integrity (SHA-512) + crossorigin="anonymous", so a changed file is refused.
const CHART_JS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
const REPORTS_PAGE = '/admin/relatorios.html';
const CONTENT_SECURITY_POLICY = cspWith("'self'");
const REPORTS_CONTENT_SECURITY_POLICY = cspWith(`'self' ${CHART_JS_URL}`);

export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': req.path === REPORTS_PAGE ? REPORTS_CONTENT_SECURITY_POLICY : CONTENT_SECURITY_POLICY,
  });
  // Browsers only honor HSTS over HTTPS, which production is expected to use.
  if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

export function apiNotFound(req, res, next) {
  next(new NotFoundError('Recurso não encontrado.'));
}

export function errorHandler({ logger = console } = {}) {
  return (err, req, res, next) => {
    // Response already started: Express's default handler closes the connection.
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) {
      const body = { code: err.code, message: err.message };
      if (err.fields) body.fields = err.fields;
      return res.status(err.status).json({ error: body });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'JSON inválido.' } });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Dados grandes demais.' } });
    }
    logger.error(err);
    return res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Tente novamente.' },
    });
  };
}
