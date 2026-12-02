// SQL for categories, instructors and activities. Rows are converted to camelCase here.
import { transaction } from '../../db/connection.js';

const toCategory = (row) => row && { id: row.id, name: row.name };

const toInstructor = (row) => row && {
  id: row.id,
  name: row.name,
  bio: row.bio,
  phone: row.phone,
  email: row.email,
  active: row.active === 1,
};

export function createCategoryRepository(db) {
  const all = db.prepare('SELECT id, name FROM categories');
  const byId = db.prepare('SELECT id, name FROM categories WHERE id = ?');
  const insert = db.prepare('INSERT INTO categories (name) VALUES (?) RETURNING id, name');
  const rename = db.prepare('UPDATE categories SET name = ? WHERE id = ? RETURNING id, name');

  return {
    list: () => all.all().map(toCategory),
    findById: (id) => toCategory(byId.get(id)),
    create: (name) => toCategory(insert.get(name)),
    update: (id, name) => toCategory(rename.get(name, id)),
  };
}

export function createInstructorRepository(db) {
  const all = db.prepare('SELECT * FROM instructors');
  const byId = db.prepare('SELECT * FROM instructors WHERE id = ?');
  const insert = db.prepare(
    'INSERT INTO instructors (name, bio, phone, email) VALUES (?, ?, ?, ?) RETURNING *',
  );
  const replace = db.prepare(`UPDATE instructors SET name = ?, bio = ?, phone = ?, email = ?, active = ?
    WHERE id = ? RETURNING *`);

  return {
    list: () => all.all().map(toInstructor),
    findById: (id) => toInstructor(byId.get(id)),
    create: ({ name, bio, phone, email }) => toInstructor(insert.get(name, bio, phone, email)),
    update: (id, { name, bio, phone, email, active }) => toInstructor(
      replace.get(name, bio, phone, email, active ? 1 : 0, id),
    ),
  };
}

const ACTIVITY_SELECT = `SELECT a.*, c.name AS category_name, i.name AS instructor_name,
    i.bio AS instructor_bio
  FROM activities a
  JOIN categories c ON c.id = a.category_id
  LEFT JOIN instructors i ON i.id = a.instructor_id`;

const toSchedule = (row) => ({ weekday: row.weekday, startTime: row.start_time, endTime: row.end_time });

const seatsLeft = (row, enrolled) => Math.max(0, row.capacity - enrolled);

const toActivity = (row, schedules, enrolled) => row && {
  id: row.id,
  title: row.title,
  description: row.description,
  type: row.type,
  category: { id: row.category_id, name: row.category_name },
  instructor: row.instructor_id === null ? null : { id: row.instructor_id, name: row.instructor_name },
  location: row.location,
  startDate: row.start_date,
  endDate: row.end_date,
  capacity: row.capacity,
  minAge: row.min_age,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  schedules,
  seatsAvailable: seatsLeft(row, enrolled),
};

/**
 * Public shape (SPEC-activities): explicit whitelist, so instructor contacts, status and
 * timestamps never leave the server. The instructor's bio only goes in the detail.
 */
export function toPublicActivity(row, schedules, enrolled, { withBio = false } = {}) {
  const seatsAvailable = seatsLeft(row, enrolled);
  let instructor = null;
  if (row.instructor_id !== null) {
    instructor = withBio ? { name: row.instructor_name, bio: row.instructor_bio } : { name: row.instructor_name };
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    type: row.type,
    category: { id: row.category_id, name: row.category_name },
    instructor,
    location: row.location,
    startDate: row.start_date,
    endDate: row.end_date,
    schedules,
    capacity: row.capacity,
    minAge: row.min_age,
    seatsAvailable,
    soldOut: seatsAvailable === 0,
  };
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Activities and their schedules. Writes that span several statements go through transaction(). */
export function createActivityRepository(db) {
  const all = db.prepare(`${ACTIVITY_SELECT} ORDER BY a.start_date, a.id`);
  const byId = db.prepare(`${ACTIVITY_SELECT} WHERE a.id = ?`);
  const allSchedules = db.prepare(
    'SELECT * FROM activity_schedules ORDER BY activity_id, weekday, start_time',
  );
  const schedulesOf = db.prepare(
    'SELECT * FROM activity_schedules WHERE activity_id = ? ORDER BY weekday, start_time',
  );
  // Public catalog: ?1 = category id or null, ?2 = type or null (null means "no filter").
  const published = db.prepare(`${ACTIVITY_SELECT}
    WHERE a.status = 'published' AND (?1 IS NULL OR a.category_id = ?1) AND (?2 IS NULL OR a.type = ?2)
    ORDER BY a.start_date, a.id`);
  const publishedById = db.prepare(`${ACTIVITY_SELECT} WHERE a.id = ? AND a.status = 'published'`);
  const publishedSchedules = db.prepare(`SELECT s.* FROM activity_schedules s
    JOIN activities a ON a.id = s.activity_id
    WHERE a.status = 'published'
    ORDER BY s.activity_id, s.weekday, s.start_time`);
  const insert = db.prepare(`INSERT INTO activities
    (title, description, type, category_id, instructor_id, location, start_date, end_date, capacity, min_age)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
  const replace = db.prepare(`UPDATE activities SET title = ?, description = ?, type = ?, category_id = ?,
    instructor_id = ?, location = ?, start_date = ?, end_date = ?, capacity = ?, min_age = ?,
    updated_at = ${NOW} WHERE id = ?`);
  const changeStatus = db.prepare(`UPDATE activities SET status = ?, updated_at = ${NOW} WHERE id = ?`);
  const removeSchedules = db.prepare('DELETE FROM activity_schedules WHERE activity_id = ?');
  const addSchedule = db.prepare(
    'INSERT INTO activity_schedules (activity_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)',
  );

  const columns = (a) => [
    a.title, a.description, a.type, a.categoryId, a.instructorId, a.location,
    a.startDate, a.endDate, a.capacity, a.minAge,
  ];

  // Seats taken: enrollments that are not cancelled. This is the only place the rule lives
  // (the enrollments module calls countActiveEnrollments inside its transaction). Lists use
  // one GROUP BY query for every activity, so they stay free of N+1.
  const SEAT_TAKEN = "status <> 'cancelled'";
  const countAll = db.prepare(
    `SELECT activity_id, COUNT(*) AS taken FROM enrollments WHERE ${SEAT_TAKEN} GROUP BY activity_id`,
  );
  const countOne = db.prepare(`SELECT COUNT(*) AS taken FROM enrollments WHERE activity_id = ? AND ${SEAT_TAKEN}`);
  const activeEnrollmentsByActivity = () => new Map(countAll.all().map((r) => [r.activity_id, r.taken]));
  const countActiveEnrollments = (id) => countOne.get(id).taken;

  /** Rows + schedules (one query) + enrollment counts (one query): no per-row queries. */
  const assemble = (rows, scheduleRows, build) => {
    const grouped = Map.groupBy(scheduleRows, (row) => row.activity_id);
    const enrolled = activeEnrollmentsByActivity();
    return rows.map((row) => build(row, (grouped.get(row.id) ?? []).map(toSchedule), enrolled.get(row.id) ?? 0));
  };

  return {
    transaction: (fn) => transaction(db, fn),
    list: () => assemble(all.all(), allSchedules.all(), toActivity),
    findById: (id) => {
      const row = byId.get(id);
      return row && toActivity(row, schedulesOf.all(id).map(toSchedule), countActiveEnrollments(id));
    },
    listPublished: ({ categoryId = null, type = null } = {}) => assemble(
      published.all(categoryId, type), publishedSchedules.all(), toPublicActivity,
    ),
    findPublished: (id) => {
      const row = publishedById.get(id);
      return row && toPublicActivity(
        row, schedulesOf.all(id).map(toSchedule), countActiveEnrollments(id), { withBio: true },
      );
    },
    insert: (activity) => insert.get(...columns(activity)).id,
    update: (id, activity) => { replace.run(...columns(activity), id); },
    setStatus: (id, status) => { changeStatus.run(status, id); },
    deleteSchedules: (id) => { removeSchedules.run(id); },
    insertSchedule: (id, { weekday, startTime, endTime }) => {
      addSchedule.run(id, weekday, startTime, endTime);
    },
    countActiveEnrollments,
  };
}
