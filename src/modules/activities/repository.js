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

const ACTIVITY_SELECT = `SELECT a.*, c.name AS category_name, i.name AS instructor_name
  FROM activities a
  JOIN categories c ON c.id = a.category_id
  LEFT JOIN instructors i ON i.id = a.instructor_id`;

const toSchedule = (row) => ({ weekday: row.weekday, startTime: row.start_time, endTime: row.end_time });

const toActivity = (row, schedules) => row && {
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
};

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

  return {
    transaction: (fn) => transaction(db, fn),
    list: () => {
      const grouped = Map.groupBy(allSchedules.all(), (row) => row.activity_id);
      return all.all().map((row) => toActivity(row, (grouped.get(row.id) ?? []).map(toSchedule)));
    },
    findById: (id) => {
      const row = byId.get(id);
      return row && toActivity(row, schedulesOf.all(id).map(toSchedule));
    },
    insert: (activity) => insert.get(...columns(activity)).id,
    update: (id, activity) => { replace.run(...columns(activity), id); },
    setStatus: (id, status) => { changeStatus.run(status, id); },
    deleteSchedules: (id) => { removeSchedules.run(id); },
    insertSchedule: (id, { weekday, startTime, endTime }) => {
      addSchedule.run(id, weekday, startTime, endTime);
    },
    /** Seats taken (enrollments not cancelled). 0 until the enrollments module (T15) adds its table. */
    countActiveEnrollments: () => 0,
  };
}
