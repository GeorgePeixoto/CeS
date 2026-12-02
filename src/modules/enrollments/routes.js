// Enrollment routes. /api/admin/* is already guarded by requireAdmin in adminAuthRoutes,
// which app.js mounts before this router. The limiters are created (and stopped) in app.js.
import { Router } from 'express';
import { TooManyRequestsError } from '../../lib/errors.js';
import { createActivityRepository } from '../activities/repository.js';
import { parseId } from '../activities/service.js';
import { createEnrollmentRepository } from './repository.js';
import {
  enrollPublic, enrollByStaff, lookupEnrollment, lookupNotFound, lookupLimitKey,
  listEnrollments, changeEnrollmentStatus, listParticipants, getParticipant, updateParticipant,
} from './service.js';

export function enrollmentsRoutes({ db, lookupLimiter, enrollLimiter }) {
  const enrollments = createEnrollmentRepository(db);
  const repos = { enrollments, activities: createActivityRepository(db) };
  const router = Router();

  // Every public attempt counts, including the ones that succeed: valid spam must hit the limit too.
  router.post('/api/activities/:id/enrollments', (req, res) => {
    if (!enrollLimiter.tryAcquire(req.ip, req.ip)) {
      throw new TooManyRequestsError('Muitas inscrições feitas a partir desta rede. Aguarde alguns minutos.');
    }
    res.status(201).json({ data: enrollPublic(repos, parseId(req.params.id), req.body) });
  });

  // Only wrong lookups count (per phone and per IP); a match gives its attempt back.
  router.get('/api/enrollments/lookup', (req, res) => {
    const key = lookupLimitKey(req.query.phone);
    if (!lookupLimiter.tryAcquire(key, req.ip)) {
      throw new TooManyRequestsError('Muitas consultas sem sucesso. Aguarde alguns minutos.');
    }
    const found = lookupEnrollment(enrollments, req.query);
    if (!found) throw lookupNotFound();
    lookupLimiter.release(key, req.ip);
    res.json({ data: found });
  });

  router.get('/api/admin/enrollments', (req, res) => {
    res.json({ data: listEnrollments(enrollments, req.query) });
  });
  router.post('/api/admin/enrollments/:id/status', (req, res) => {
    res.json({ data: changeEnrollmentStatus(enrollments, parseId(req.params.id), req.body) });
  });
  router.post('/api/admin/activities/:id/enrollments', (req, res) => {
    res.status(201).json({ data: enrollByStaff(repos, parseId(req.params.id), req.body) });
  });

  router.get('/api/admin/participants', (req, res) => {
    res.json({ data: listParticipants(enrollments, req.query) });
  });
  router.get('/api/admin/participants/:id', (req, res) => {
    res.json({ data: getParticipant(enrollments, parseId(req.params.id)) });
  });
  router.put('/api/admin/participants/:id', (req, res) => {
    res.json({ data: updateParticipant(enrollments, parseId(req.params.id), req.body) });
  });

  return router;
}
