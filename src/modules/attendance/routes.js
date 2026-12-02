// Attendance routes. /api/admin/* is already guarded by requireAdmin in adminAuthRoutes,
// which app.js mounts before this router.
import { Router } from 'express';
import { createActivityRepository } from '../activities/repository.js';
import { parseId } from '../activities/service.js';
import { createAttendanceRepository } from './repository.js';
import { listSessions, getRoll, saveAttendance } from './service.js';

export function attendanceRoutes({ db }) {
  const repos = { attendance: createAttendanceRepository(db), activities: createActivityRepository(db) };
  const router = Router();

  router.get('/api/admin/activities/:id/sessions', (req, res) => {
    res.json({ data: listSessions(repos, parseId(req.params.id)) });
  });
  router.get('/api/admin/activities/:id/attendance', (req, res) => {
    res.json({ data: getRoll(repos, parseId(req.params.id), req.query) });
  });
  router.put('/api/admin/activities/:id/attendance', (req, res) => {
    res.json({ data: saveAttendance(repos, parseId(req.params.id), req.query, req.body) });
  });

  return router;
}
