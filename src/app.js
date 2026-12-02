import express from 'express';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, checkDatabase } from './db/connection.js';
import { HttpError } from './lib/errors.js';
import { migrateDatabase } from './db/migrate.js';
import { securityHeaders, apiNotFound, errorHandler } from './lib/http.js';
import { assertSessionSecret, sessionMiddleware } from './modules/admin-auth/middleware.js';
import { createSessionRepository } from './modules/admin-auth/repository.js';
import { SqliteSessionStore } from './modules/admin-auth/session-store.js';
import { adminAuthRoutes } from './modules/admin-auth/routes.js';
import { createLoginLimiter } from './modules/admin-auth/service.js';
import { activitiesRoutes } from './modules/activities/routes.js';
import { enrollmentsRoutes } from './modules/enrollments/routes.js';
import { attendanceRoutes } from './modules/attendance/routes.js';
import { reportsRoutes } from './modules/reports/routes.js';
import { LOOKUP_LIMITS, ENROLL_LIMITS } from './modules/enrollments/service.js';
import { createAttemptLimiter } from './lib/rate-limit.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Builds the Express app. Pass `db` to reuse an open connection, or `dbPath`
 * (':memory:' in tests). Migrations are applied on startup. `trustProxy` is the
 * Express "trust proxy" value (see parseTrustProxy in lib/config.js). `limits` overrides
 * the enrollment limiters ({ lookup, enroll }), e.g. in tests.
 */
export function createApp({
  db, dbPath, sessionSecret, trustProxy = false, logger = console, limits = {},
} = {}) {
  assertSessionSecret(sessionSecret); // fail before touching the database
  if (!db && !dbPath) throw new Error('createApp precisa de dbPath (ou de db aberto); use ":memory:" só em testes.');
  const database = db ?? openDatabase(dbPath);
  migrateDatabase(database);

  const sessionStore = new SqliteSessionStore({
    repo: createSessionRepository(database),
    onError: (err) => logger.error(err),
  });
  const loginLimiter = createLoginLimiter();
  const lookupLimiter = createAttemptLimiter({ ...LOOKUP_LIMITS, ...limits.lookup });
  const enrollLimiter = createAttemptLimiter({ ...ENROLL_LIMITS, ...limits.enroll });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.locals.db = database;
  app.locals.sessionStore = sessionStore;
  app.locals.loginLimiter = loginLimiter;
  app.locals.lookupLimiter = lookupLimiter;
  app.locals.enrollLimiter = enrollLimiter;
  /** Stops the periodic timers and closes the database, unless the caller passed it in. */
  app.locals.close = () => {
    loginLimiter.stop();
    lookupLimiter.stop();
    enrollLimiter.stop();
    sessionStore.stop();
    if (!db && database.isOpen) database.close();
  };

  app.use(securityHeaders);
  app.use(express.json({ limit: '50kb' }));
  app.use('/api', sessionMiddleware(sessionSecret, sessionStore));

  app.get('/api/health', (req, res) => {
    try {
      checkDatabase(database);
    } catch (err) {
      logger.error(err); // the cause stays in the log; the response has no SQLite details
      throw new HttpError(503, 'DB_UNAVAILABLE', 'Banco de dados indisponível.');
    }
    res.json({ data: { status: 'ok' } });
  });
  app.use(adminAuthRoutes({ db: database, limiter: loginLimiter })); // must come before other /api/admin routes
  app.use(activitiesRoutes({ db: database }));
  app.use(enrollmentsRoutes({ db: database, lookupLimiter, enrollLimiter }));
  app.use(attendanceRoutes({ db: database }));
  app.use(reportsRoutes({ db: database }));

  app.use('/api', apiNotFound);
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
  app.use(errorHandler({ logger }));

  return app;
}
