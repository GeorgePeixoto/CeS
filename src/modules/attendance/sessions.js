// Meeting dates are computed, never stored: every day from startDate to endDate whose
// weekday (0 = Sunday ... 6 = Saturday) has a schedule. addDays/weekdayOf work in UTC on
// ISO strings, so the result never depends on the machine's time zone.
import { addDays, weekdayOf } from '../../lib/dates.js';

/** Sorted YYYY-MM-DD dates; empty when there are no schedules or the period is inverted. */
export function listSessionDates({ startDate, endDate, schedules = [] }) {
  const weekdays = new Set(schedules.map((s) => s.weekday));
  const dates = [];
  if (weekdays.size === 0) return dates;
  for (let day = startDate; day <= endDate; day = addDays(day, 1)) {
    if (weekdays.has(weekdayOf(day))) dates.push(day);
  }
  return dates;
}
