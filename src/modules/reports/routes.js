// Report routes. /api/admin/* is already guarded by requireAdmin in adminAuthRoutes,
// which app.js mounts before this router.
import { Router } from 'express';
import { createReportsRepository } from './repository.js';
import { getSummary } from './service.js';

export function reportsRoutes({ db }) {
  const reports = createReportsRepository(db);
  const router = Router();

  router.get('/api/admin/reports/summary', (req, res) => {
    res.json({ data: getSummary(reports, req.query) });
  });

  return router;
}
