// SQL for participants and enrollments. Rows are converted to camelCase here.
import { transaction } from '../../db/connection.js';

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const toParticipant = (row) => row && {
  id: row.id,
  name: row.name,
  phone: row.phone,
  email: row.email,
  birthDate: row.birth_date,
  guardianName: row.guardian_name,
  guardianPhone: row.guardian_phone,
  createdAt: row.created_at,
};

const toSchedule = (row) => ({ weekday: row.weekday, startTime: row.start_time, endTime: row.end_time });

// Admin rows: enrollment + activity summary + participant (everything the admin may see).
const ADMIN_SELECT = `SELECT e.id, e.protocol, e.status, e.created_at, e.updated_at,
    a.id AS activity_id, a.title AS activity_title, a.start_date AS activity_start_date, a.end_date AS activity_end_date,
    p.id AS participant_id, p.name AS participant_name, p.phone AS participant_phone,
    p.birth_date AS participant_birth_date, p.guardian_name AS participant_guardian_name,
    p.guardian_phone AS participant_guardian_phone
  FROM enrollments e
  JOIN activities a ON a.id = e.activity_id
  JOIN participants p ON p.id = e.participant_id`;

const toAdminEnrollment = (row) => row && {
  id: row.id,
  protocol: row.protocol,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  activity: { id: row.activity_id, title: row.activity_title, startDate: row.activity_start_date, endDate: row.activity_end_date },
  participant: {
    id: row.participant_id,
    name: row.participant_name,
    phone: row.participant_phone,
    birthDate: row.participant_birth_date,
    guardianName: row.participant_guardian_name,
    guardianPhone: row.participant_guardian_phone,
  },
};

export function createEnrollmentRepository(db) {
  const participantsByPhone = db.prepare('SELECT * FROM participants WHERE phone = ? ORDER BY id');
  const participantById = db.prepare('SELECT * FROM participants WHERE id = ?');
  const insertParticipant = db.prepare(`INSERT INTO participants
    (name, phone, email, birth_date, guardian_name, guardian_phone) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`);
  const replaceParticipant = db.prepare(`UPDATE participants SET name = ?, phone = ?, email = ?, birth_date = ?,
    guardian_name = ?, guardian_phone = ? WHERE id = ? RETURNING *`);
  const participantsWithCounts = db.prepare(`SELECT p.*, COUNT(e.id) AS total_enrollments,
      COUNT(CASE WHEN e.status <> 'cancelled' THEN 1 END) AS active_enrollments
    FROM participants p LEFT JOIN enrollments e ON e.participant_id = p.id
    GROUP BY p.id ORDER BY p.name COLLATE NOCASE, p.id`);

  const activeEnrollment = db.prepare(`SELECT id FROM enrollments
    WHERE activity_id = ? AND participant_id = ? AND status <> 'cancelled'`);
  const protocolTaken = db.prepare('SELECT 1 FROM enrollments WHERE protocol = ?');
  const insertEnrollment = db.prepare(`INSERT INTO enrollments
    (activity_id, participant_id, protocol, status, consent_at) VALUES (?, ?, ?, ?, ?) RETURNING id`);
  const changeStatus = db.prepare(`UPDATE enrollments SET status = ?, updated_at = ${NOW} WHERE id = ?`);
  const adminById = db.prepare(`${ADMIN_SELECT} WHERE e.id = ?`);
  // ?1 = activity id or null, ?2 = status or null (null means "no filter").
  const adminList = db.prepare(`${ADMIN_SELECT}
    WHERE (?1 IS NULL OR e.activity_id = ?1) AND (?2 IS NULL OR e.status = ?2)
    ORDER BY e.created_at DESC, e.id DESC`);
  const historyOf = db.prepare(`SELECT e.id, e.protocol, e.status, e.created_at,
      a.id AS activity_id, a.title, a.type, a.start_date, a.end_date
    FROM enrollments e JOIN activities a ON a.id = e.activity_id
    WHERE e.participant_id = ? ORDER BY e.created_at DESC, e.id DESC`);

  // Public lookup: protocol and participant phone must both match.
  const lookupRow = db.prepare(`SELECT e.protocol, e.status, p.name AS participant_name,
      a.id AS activity_id, a.title, a.type, a.location, a.start_date, a.end_date,
      c.id AS category_id, c.name AS category_name
    FROM enrollments e
    JOIN participants p ON p.id = e.participant_id
    JOIN activities a ON a.id = e.activity_id
    JOIN categories c ON c.id = a.category_id
    WHERE e.protocol = ? AND p.phone = ?`);
  const schedulesOf = db.prepare(
    'SELECT * FROM activity_schedules WHERE activity_id = ? ORDER BY weekday, start_time',
  );

  return {
    transaction: (fn) => transaction(db, fn),

    participantsWithPhone: (phone) => participantsByPhone.all(phone).map(toParticipant),
    findParticipant: (id) => toParticipant(participantById.get(id)),
    createParticipant: (p) => toParticipant(insertParticipant.get(
      p.name, p.phone, p.email, p.birthDate, p.guardianName, p.guardianPhone,
    )),
    updateParticipant: (id, p) => toParticipant(replaceParticipant.get(
      p.name, p.phone, p.email, p.birthDate, p.guardianName, p.guardianPhone, id,
    )),
    listParticipants: () => participantsWithCounts.all().map((row) => ({
      ...toParticipant(row),
      totalEnrollments: row.total_enrollments,
      activeEnrollments: row.active_enrollments,
    })),
    historyOf: (participantId) => historyOf.all(participantId).map((row) => ({
      id: row.id,
      protocol: row.protocol,
      status: row.status,
      createdAt: row.created_at,
      activity: { id: row.activity_id, title: row.title, type: row.type, startDate: row.start_date, endDate: row.end_date },
    })),

    hasActiveEnrollment: (activityId, participantId) => Boolean(activeEnrollment.get(activityId, participantId)),
    protocolExists: (protocol) => Boolean(protocolTaken.get(protocol)),
    insertEnrollment: ({ activityId, participantId, protocol, status, consentAt }) => (
      insertEnrollment.get(activityId, participantId, protocol, status, consentAt).id
    ),
    setStatus: (id, status) => { changeStatus.run(status, id); },
    findAdmin: (id) => toAdminEnrollment(adminById.get(id)),
    listAdmin: ({ activityId = null, status = null } = {}) => adminList.all(activityId, status).map(toAdminEnrollment),

    /** Only what the person needs to see; never e-mail, birth date or guardian data. */
    lookup: (protocol, phone) => {
      const row = lookupRow.get(protocol, phone);
      return row && {
        protocol: row.protocol,
        status: row.status,
        participantName: row.participant_name,
        activity: {
          id: row.activity_id,
          title: row.title,
          type: row.type,
          category: { id: row.category_id, name: row.category_name },
          location: row.location,
          startDate: row.start_date,
          endDate: row.end_date,
          schedules: schedulesOf.all(row.activity_id).map(toSchedule),
        },
      };
    },
  };
}
