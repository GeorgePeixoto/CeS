// Activity input validation (POST and full-replacement PUT). Only the keys below are
// read; status, id and timestamps never come from the request body.
import { ValidationError } from '../../lib/errors.js';
import {
  validate, requiredString, optionalString, integer, optionalInteger, isoDate, oneOf, time,
} from '../../lib/validation.js';
import { weekdayOf, addDays } from '../../lib/dates.js';

export const ACTIVITY_TYPES = ['workshop', 'course', 'event'];
export const MAX_SCHEDULES = 14;

const activitySchema = {
  title: requiredString({ min: 3, max: 120 }),
  description: optionalString({ max: 2000 }),
  type: oneOf(ACTIVITY_TYPES),
  categoryId: integer({ min: 1 }),
  instructorId: optionalInteger({ min: 1 }),
  location: optionalString({ max: 200 }),
  startDate: isoDate(),
  endDate: isoDate(),
  capacity: integer({ min: 1, max: 500 }),
  minAge: optionalInteger({ min: 0, max: 120 }),
};

const scheduleSchema = {
  weekday: integer({ min: 0, max: 6 }),
  startTime: time(),
  endTime: time(),
};

/** Weekdays (0 = domingo) that occur between two ISO dates, inclusive. Pure UTC math. */
export function weekdaysBetween(startDate, endDate) {
  const days = new Set();
  for (let date = startDate; date <= endDate && days.size < 7; date = addDays(date, 1)) {
    days.add(weekdayOf(date));
  }
  return days;
}

/** Validates each schedule item; errors use keys like "schedules.1.endTime". */
function parseSchedules(value, fields) {
  if (!Array.isArray(value) || value.length === 0) {
    fields.schedules = 'Informe pelo menos um horário.';
    return null;
  }
  if (value.length > MAX_SCHEDULES) {
    fields.schedules = `Use no máximo ${MAX_SCHEDULES} horários.`;
    return null;
  }
  const schedules = value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      fields[`schedules.${index}`] = 'Horário inválido.';
      return null;
    }
    try {
      const schedule = validate(item, scheduleSchema);
      if (schedule.endTime <= schedule.startTime) {
        fields[`schedules.${index}.endTime`] = 'O fim precisa ser depois do início.';
        return null;
      }
      return schedule;
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      for (const [key, message] of Object.entries(err.fields)) fields[`schedules.${index}.${key}`] = message;
      return null;
    }
  });
  return schedules.includes(null) ? null : schedules;
}

/** Same weekday and real intersection (14:00–16:00 and 16:00–18:00 do not overlap). */
function checkOverlaps(schedules, fields) {
  schedules.forEach((current, index) => {
    const clash = schedules.slice(0, index).some((earlier) => earlier.weekday === current.weekday
      && current.startTime < earlier.endTime && earlier.startTime < current.endTime);
    if (clash) fields[`schedules.${index}.startTime`] = 'Este horário se sobrepõe a outro no mesmo dia.';
  });
}

function checkWeekdaysInPeriod(schedules, { startDate, endDate }, fields) {
  const available = weekdaysBetween(startDate, endDate);
  schedules.forEach((schedule, index) => {
    if (!available.has(schedule.weekday)) {
      fields[`schedules.${index}.weekday`] = 'Este dia da semana não acontece entre as datas de início e fim.';
    }
  });
}

/** Returns the normalized activity or throws one ValidationError with every problem. */
export function parseActivityInput(body) {
  const fields = {};
  let activity = null;
  try {
    activity = validate(body, activitySchema);
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    Object.assign(fields, err.fields);
  }
  const source = body && typeof body === 'object' ? body : {};
  const schedules = parseSchedules(source.schedules, fields);

  if (!fields.startDate && !fields.endDate) { // validate() checked both, even if other fields failed
    const { startDate, endDate } = source;
    if (endDate < startDate) fields.endDate = 'A data de fim não pode ser antes da data de início.';
    else if (schedules) checkWeekdaysInPeriod(schedules, { startDate, endDate }, fields);
  }
  if (schedules) checkOverlaps(schedules, fields);

  if (Object.keys(fields).length) throw new ValidationError(fields);
  return { ...activity, schedules };
}

