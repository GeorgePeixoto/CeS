// SQL for categories and instructors. Rows are converted to camelCase here.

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
