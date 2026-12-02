// Attendance queries. Only enrollments with status 'confirmed' make up a roll.
import { transaction } from '../../db/connection.js';

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export function createAttendanceRepository(db) {
  const recorded = db.prepare(`SELECT DISTINCT att.session_date AS date FROM attendance att
    JOIN enrollments e ON e.id = att.enrollment_id WHERE e.activity_id = ?`);
  const pending = db.prepare("SELECT COUNT(*) AS n FROM enrollments WHERE activity_id = ? AND status = 'pending'");
  // Only what the roll needs: no phone, e-mail or birth date.
  const roll = db.prepare(`SELECT e.id AS enrollment_id, e.protocol, p.id AS participant_id, p.name, att.present
    FROM enrollments e
    JOIN participants p ON p.id = e.participant_id
    LEFT JOIN attendance att ON att.enrollment_id = e.id AND att.session_date = ?2
    WHERE e.activity_id = ?1 AND e.status = 'confirmed'
    ORDER BY p.name COLLATE NOCASE, e.id`);
  const confirmed = db.prepare("SELECT id FROM enrollments WHERE activity_id = ? AND status = 'confirmed'");
  const upsert = db.prepare(`INSERT INTO attendance (enrollment_id, session_date, present) VALUES (?, ?, ?)
    ON CONFLICT (enrollment_id, session_date)
    DO UPDATE SET present = excluded.present, recorded_at = ${NOW}`);

  return {
    transaction: (fn) => transaction(db, fn),
    recordedDates: (activityId) => new Set(recorded.all(activityId).map((r) => r.date)),
    countPending: (activityId) => pending.get(activityId).n,
    roll: (activityId, date) => roll.all(activityId, date).map((r) => ({
      enrollmentId: r.enrollment_id,
      protocol: r.protocol,
      participant: { id: r.participant_id, name: r.name },
      present: r.present === null ? null : r.present === 1,
    })),
    confirmedIds: (activityId) => new Set(confirmed.all(activityId).map((r) => r.id)),
    upsert: (enrollmentId, date, present) => { upsert.run(enrollmentId, date, present ? 1 : 0); },
  };
}
