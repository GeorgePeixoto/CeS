// Report summary (SPEC-reports). Percentages are rounded integers; with no base they are
// null (the page shows "—"), never 0% or NaN.
import { ValidationError } from '../../lib/errors.js';
import { validate, optionalIsoDate, optionalInteger } from '../../lib/validation.js';

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

function parseFilters(query) {
  const { from, to, category } = validate(query, {
    from: optionalIsoDate(),
    to: optionalIsoDate(),
    category: optionalInteger({ min: 1 }),
  });
  if (from && to && from > to) throw new ValidationError({ to: 'A data final não pode ser anterior à inicial.' });
  return { from, to, categoryId: category };
}

/**
 * Totals are weighted: occupancy = active enrollments ÷ seats, attendance = present ÷ records.
 * Attendance keeps the records of enrollments cancelled later (real history).
 */
export function getSummary(reports, query) {
  const filters = parseFilters(query);
  const rows = reports.activities(filters);

  const byActivity = rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    startDate: r.startDate,
    status: r.status,
    capacity: r.capacity,
    enrolled: r.enrolled,
    confirmed: r.confirmed,
    occupancy: percent(r.enrolled, r.capacity),
    attendanceRate: percent(r.present, r.records),
  }));

  const categories = new Map();
  for (const r of rows) {
    const entry = categories.get(r.categoryId) ?? { id: r.categoryId, category: r.category, enrolled: 0 };
    entry.enrolled += r.enrolled;
    categories.set(r.categoryId, entry);
  }
  const byCategory = [...categories.values()].sort((a, b) => a.category.localeCompare(b.category, 'pt-BR'));

  return {
    totals: {
      activities: rows.length,
      enrollments: sum(rows, 'enrolled'),
      participants: reports.countParticipants(filters),
      avgOccupancy: percent(sum(rows, 'enrolled'), sum(rows, 'capacity')),
      avgAttendance: percent(sum(rows, 'present'), sum(rows, 'records')),
    },
    byActivity,
    byCategory,
  };
}
