// Business rules for categories, instructors and activities. Only the fields in each schema are
// read from the request body, so extra keys (id, active on create...) are ignored.
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import {
  validate, requiredString, optionalString, optionalPhoneBR, optionalEmail, boolean, oneOf,
  optional, optionalInteger,
} from '../../lib/validation.js';
import { parseActivityInput, ACTIVITY_TYPES } from './validation.js';

const SQLITE_CONSTRAINT_UNIQUE = 2067;
const collator = new Intl.Collator('pt-BR');
const byName = (a, b) => collator.compare(a.name, b.name);

const categoryTaken = () => new ConflictError('CATEGORY_NAME_TAKEN', 'Já existe uma categoria com este nome.');
const sameName = (a, b) => a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR');

const categorySchema = { name: requiredString({ min: 2, max: 60 }) };

const instructorFields = {
  name: requiredString({ min: 3, max: 120 }),
  bio: optionalString({ max: 1000 }),
  phone: optionalPhoneBR(),
  email: optionalEmail(),
};

/** Route ids: positive safe integers only; anything else is simply "not found". */
export function parseId(value) {
  const id = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(id) || id < 1) throw new NotFoundError();
  return id;
}

/** Runs a write, turning a UNIQUE violation from SQLite into the category conflict. */
function writeCategory(fn) {
  try {
    return fn();
  } catch (err) {
    if (err?.errcode === SQLITE_CONSTRAINT_UNIQUE) throw categoryTaken();
    throw err;
  }
}

function assertNameFree(repo, name, exceptId) {
  // NOCASE in SQLite only folds ASCII; this also treats "Música" and "MÚSICA" as equal.
  if (repo.list().some((c) => c.id !== exceptId && sameName(c.name, name))) throw categoryTaken();
}

export function listCategories(repo) {
  return repo.list().sort(byName);
}

export function createCategory(repo, input) {
  const { name } = validate(input, categorySchema);
  assertNameFree(repo, name);
  return writeCategory(() => repo.create(name));
}

export function updateCategory(repo, id, input) {
  if (!repo.findById(id)) throw new NotFoundError();
  const { name } = validate(input, categorySchema);
  assertNameFree(repo, name, id);
  return writeCategory(() => repo.update(id, name));
}

export function listInstructors(repo) {
  return repo.list().sort((a, b) => Number(b.active) - Number(a.active) || byName(a, b));
}

export function getInstructor(repo, id) {
  const instructor = repo.findById(id);
  if (!instructor) throw new NotFoundError();
  return instructor;
}

export function createInstructor(repo, input) {
  return repo.create(validate(input, instructorFields));
}

/** Full replacement: omitted or blank bio/phone/email become null; active is required. */
export function updateInstructor(repo, id, input) {
  getInstructor(repo, id);
  return repo.update(id, validate(input, { ...instructorFields, active: boolean() }));
}

// ---- Activities. `repos` = { activities, categories, instructors } repositories.

export const ACTIVITY_STATUSES = ['draft', 'published', 'cancelled'];

export function listActivities({ activities }) {
  return activities.list();
}

export function getActivity({ activities }, id) {
  const activity = activities.findById(id);
  if (!activity) throw new NotFoundError();
  return activity;
}

/**
 * Category must exist; the instructor must exist and be active, except when it is the
 * instructor the activity already had (deactivated later, kept on edit).
 */
function checkReferences({ categories, instructors }, input, current) {
  const fields = {};
  if (!categories.findById(input.categoryId)) fields.categoryId = 'Categoria não encontrada.';
  if (input.instructorId !== null) {
    const instructor = instructors.findById(input.instructorId);
    const alreadyLinked = current?.instructor?.id === input.instructorId;
    if (!instructor) fields.instructorId = 'Instrutor não encontrado.';
    else if (!instructor.active && !alreadyLinked) fields.instructorId = 'Este instrutor está inativo.';
  }
  if (Object.keys(fields).length) throw new ValidationError(fields);
}

function saveSchedules(activities, id, schedules) {
  for (const schedule of schedules) activities.insertSchedule(id, schedule);
}

/** Activity and schedules are written in one transaction: all or nothing. Starts as draft. */
export function createActivity(repos, body) {
  const input = parseActivityInput(body);
  checkReferences(repos, input);
  const { activities } = repos;
  const id = activities.transaction(() => {
    const newId = activities.insert(input);
    saveSchedules(activities, newId, input.schedules);
    return newId;
  });
  return activities.findById(id);
}

/** Full replacement (status excluded). Schedules are swapped inside the same transaction. */
export function updateActivity(repos, id, body) {
  const current = getActivity(repos, id);
  if (current.status === 'cancelled') {
    throw new ConflictError('ACTIVITY_CANCELLED', 'Atividade cancelada não pode ser editada.');
  }
  const input = parseActivityInput(body);
  checkReferences(repos, input, current);
  const { activities } = repos;
  activities.transaction(() => {
    const enrolled = activities.countActiveEnrollments(id);
    if (input.capacity < enrolled) {
      throw new ConflictError(
        'CAPACITY_BELOW_ENROLLED',
        `Esta atividade já tem ${enrolled} inscrições ativas; as vagas não podem ser menos que isso.`,
      );
    }
    activities.update(id, input);
    activities.deleteSchedules(id);
    saveSchedules(activities, id, input.schedules);
  });
  return activities.findById(id);
}

/** draft <-> published, draft/published -> cancelled. Cancelled is final; same status is a no-op. */
export function changeActivityStatus(repos, id, body) {
  const current = getActivity(repos, id);
  const { status } = validate(body, { status: oneOf(ACTIVITY_STATUSES) });
  if (status === current.status) return current;
  if (current.status === 'cancelled') {
    throw new ConflictError('INVALID_STATUS_TRANSITION', 'Uma atividade cancelada não pode mudar de situação.');
  }
  repos.activities.setStatus(id, status);
  return repos.activities.findById(id);
}

// ---- Public catalog (only published activities; see toPublicActivity in the repository).

/** Query string filters. Blank means "no filter"; repeated keys or bad values → 400 with fields. */
const catalogQuerySchema = {
  q: optionalString({ max: 100 }),
  category: optionalInteger({ min: 1 }),
  type: optional(oneOf(ACTIVITY_TYPES)),
};

const fold = (text) => (text ?? '').toLocaleLowerCase('pt-BR');

/** Search `q` in title and description, case-insensitive (pt-BR); ordered by start date. */
export function listPublicActivities(activities, query) {
  const { q, category, type } = validate(query, catalogQuerySchema);
  const items = activities.listPublished({ categoryId: category, type });
  if (!q) return items;
  const term = fold(q);
  return items.filter((a) => fold(a.title).includes(term) || fold(a.description).includes(term));
}

/** Draft, cancelled or unknown → 404, so a draft's existence is never revealed. */
export function getPublicActivity(activities, id) {
  const activity = activities.findPublished(id);
  if (!activity) throw new NotFoundError('Atividade não encontrada.');
  return activity;
}
