// Catalog routes. /api/admin/* is already guarded by requireAdmin in adminAuthRoutes,
// which app.js mounts before this router.
import { Router } from 'express';
import {
  createCategoryRepository, createInstructorRepository, createActivityRepository,
} from './repository.js';
import {
  parseId, listCategories, createCategory, updateCategory,
  listInstructors, getInstructor, createInstructor, updateInstructor,
  listActivities, getActivity, createActivity, updateActivity, changeActivityStatus,
  listPublicActivities, getPublicActivity,
} from './service.js';

export function activitiesRoutes({ db }) {
  const categories = createCategoryRepository(db);
  const instructors = createInstructorRepository(db);
  const repos = { categories, instructors, activities: createActivityRepository(db) };
  const router = Router();

  router.get('/api/categories', (req, res) => res.json({ data: listCategories(categories) }));
  router.get('/api/activities', (req, res) => {
    res.json({ data: listPublicActivities(repos.activities, req.query) });
  });
  router.get('/api/activities/:id', (req, res) => {
    res.json({ data: getPublicActivity(repos.activities, parseId(req.params.id)) });
  });

  router.get('/api/admin/categories', (req, res) => res.json({ data: listCategories(categories) }));
  router.post('/api/admin/categories', (req, res) => {
    res.status(201).json({ data: createCategory(categories, req.body) });
  });
  router.put('/api/admin/categories/:id', (req, res) => {
    res.json({ data: updateCategory(categories, parseId(req.params.id), req.body) });
  });

  router.get('/api/admin/instructors', (req, res) => res.json({ data: listInstructors(instructors) }));
  router.post('/api/admin/instructors', (req, res) => {
    res.status(201).json({ data: createInstructor(instructors, req.body) });
  });
  router.get('/api/admin/instructors/:id', (req, res) => {
    res.json({ data: getInstructor(instructors, parseId(req.params.id)) });
  });
  router.put('/api/admin/instructors/:id', (req, res) => {
    res.json({ data: updateInstructor(instructors, parseId(req.params.id), req.body) });
  });

  router.get('/api/admin/activities', (req, res) => res.json({ data: listActivities(repos) }));
  router.post('/api/admin/activities', (req, res) => {
    res.status(201).json({ data: createActivity(repos, req.body) });
  });
  router.get('/api/admin/activities/:id', (req, res) => {
    res.json({ data: getActivity(repos, parseId(req.params.id)) });
  });
  router.put('/api/admin/activities/:id', (req, res) => {
    res.json({ data: updateActivity(repos, parseId(req.params.id), req.body) });
  });
  router.post('/api/admin/activities/:id/status', (req, res) => {
    res.json({ data: changeActivityStatus(repos, parseId(req.params.id), req.body) });
  });

  return router;
}
