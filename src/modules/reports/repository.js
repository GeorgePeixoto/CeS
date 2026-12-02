// Report queries: aggregated numbers only (no personal data leaves this file).
// Filters are fixed parameters: ?1 = from, ?2 = to (on start_date), ?3 = category id; null = no filter.
// Enrollments and attendance are counted in their own GROUP BY before the join, so an
// activity with many enrollments AND many attendance records is never multiplied.
const FILTER = `a.status IN ('published', 'cancelled')
  AND (?1 IS NULL OR a.start_date >= ?1)
  AND (?2 IS NULL OR a.start_date <= ?2)
  AND (?3 IS NULL OR a.category_id = ?3)`;

export function createReportsRepository(db) {
  const activities = db.prepare(`SELECT a.id, a.title, a.start_date, a.status, a.capacity,
      c.id AS category_id, c.name AS category,
      COALESCE(enr.enrolled, 0) AS enrolled, COALESCE(enr.confirmed, 0) AS confirmed,
      COALESCE(att.records, 0) AS records, COALESCE(att.present, 0) AS present
    FROM activities a
    JOIN categories c ON c.id = a.category_id
    LEFT JOIN (
      SELECT activity_id,
        SUM(status <> 'cancelled') AS enrolled,
        SUM(status = 'confirmed') AS confirmed
      FROM enrollments GROUP BY activity_id
    ) enr ON enr.activity_id = a.id
    LEFT JOIN (
      SELECT e.activity_id, COUNT(*) AS records, SUM(att.present) AS present
      FROM attendance att JOIN enrollments e ON e.id = att.enrollment_id
      GROUP BY e.activity_id
    ) att ON att.activity_id = a.id
    WHERE ${FILTER}
    ORDER BY a.start_date, a.id`);
  const participants = db.prepare(`SELECT COUNT(DISTINCT e.participant_id) AS n
    FROM enrollments e JOIN activities a ON a.id = e.activity_id
    WHERE e.status <> 'cancelled' AND ${FILTER}`);

  return {
    activities: ({ from, to, categoryId }) => activities.all(from, to, categoryId).map((r) => ({
      id: r.id,
      title: r.title,
      startDate: r.start_date,
      status: r.status,
      capacity: r.capacity,
      categoryId: r.category_id,
      category: r.category,
      enrolled: r.enrolled,
      confirmed: r.confirmed,
      records: r.records,
      present: r.present,
    })),
    countParticipants: ({ from, to, categoryId }) => participants.get(from, to, categoryId).n,
  };
}
