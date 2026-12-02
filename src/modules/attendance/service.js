// Business rules for the roll call. `repos` = { attendance, activities } repositories.
import {
  BadRequestError, ConflictError, NotFoundError, ValidationError,
} from '../../lib/errors.js';
import { validate, integer, boolean } from '../../lib/validation.js';
import { isValidIsoDate, todayInFortaleza } from '../../lib/dates.js';
import { listSessionDates } from './sessions.js';

const MAX_RECORDS = 500;

function findActivity(activities, id) {
  const activity = activities.findById(id);
  if (!activity) throw new NotFoundError('Atividade não encontrada.');
  return activity;
}

/** A meeting date of the activity, up to today in Fortaleza; anything else → 400. */
function sessionDate(activity, value, now) {
  if (!isValidIsoDate(value) || value > todayInFortaleza(now) || !listSessionDates(activity).includes(value)) {
    throw new BadRequestError('INVALID_SESSION_DATE', 'Escolha uma data de encontro desta atividade, até hoje.');
  }
  return value;
}

/** Only `enrollmentId` and `present` are read from each item; errors use `records.N.field` keys. */
function parseRecords(records) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new ValidationError({ records: 'Envie a lista de presença com pelo menos uma inscrição.' });
  }
  if (records.length > MAX_RECORDS) {
    throw new ValidationError({ records: `A lista de presença pode ter no máximo ${MAX_RECORDS} inscrições.` });
  }
  const fields = {};
  const parsed = records.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      fields[`records.${index}`] = 'Registro inválido.';
      return null;
    }
    try {
      return validate(item, { enrollmentId: integer({ min: 1 }), present: boolean() });
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      for (const [key, message] of Object.entries(err.fields)) fields[`records.${index}.${key}`] = message;
      return null;
    }
  });
  if (Object.keys(fields).length) throw new ValidationError(fields);
  return parsed;
}

const summary = (date, records) => ({
  date,
  total: records.length,
  presentCount: records.filter((r) => r.present === true).length,
  absentCount: records.filter((r) => r.present === false).length,
  records,
});

export function listSessions({ attendance, activities }, activityId) {
  const activity = findActivity(activities, activityId);
  const recorded = attendance.recordedDates(activityId);
  return listSessionDates(activity).map((date) => ({ date, recorded: recorded.has(date) }));
}

/** Confirmed enrollments with present true/false/null; draft and cancelled activities are read-only. */
export function getRoll({ attendance, activities }, activityId, query, { now = new Date() } = {}) {
  const activity = findActivity(activities, activityId);
  const date = sessionDate(activity, query.date, now);
  return {
    date,
    readOnly: activity.status !== 'published',
    pendingCount: attendance.countPending(activityId),
    records: attendance.roll(activityId, date),
  };
}

/**
 * Saves the ids sent (a partial list is fine) in one BEGIN IMMEDIATE transaction: the
 * activity status and every enrollment are checked inside it, so one bad id saves nothing.
 */
export function saveAttendance({ attendance, activities }, activityId, query, body, { now = new Date() } = {}) {
  const date = sessionDate(findActivity(activities, activityId), query.date, now);
  const records = parseRecords(body?.records);

  return attendance.transaction(() => {
    const activity = findActivity(activities, activityId);
    if (activity.status !== 'published') {
      throw new ConflictError('ACTIVITY_NOT_ACTIVE', 'Esta atividade não está publicada: a chamada fica só para consulta.');
    }
    const valid = attendance.confirmedIds(activityId);
    const seen = new Set();
    for (const { enrollmentId } of records) {
      if (seen.has(enrollmentId)) {
        throw new BadRequestError('INVALID_ENROLLMENT', 'A mesma inscrição apareceu duas vezes na chamada.');
      }
      if (!valid.has(enrollmentId)) {
        throw new BadRequestError('INVALID_ENROLLMENT', 'A chamada só aceita inscrições confirmadas desta atividade. Recarregue a lista.');
      }
      seen.add(enrollmentId);
    }
    for (const { enrollmentId, present } of records) attendance.upsert(enrollmentId, date, present);
    return summary(date, attendance.roll(activityId, date));
  });
}
