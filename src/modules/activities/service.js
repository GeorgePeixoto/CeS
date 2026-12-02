// Business rules for categories and instructors. Only the fields in each schema are
// read from the request body, so extra keys (id, active on create...) are ignored.
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import {
  validate, requiredString, optionalString, optionalPhoneBR, optionalEmail, boolean,
} from '../../lib/validation.js';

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
