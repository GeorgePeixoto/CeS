// SQL for admin_users. Rows include passwordHash; never send them to clients as-is.

const toUser = (row) => row && {
  id: row.id,
  name: row.name,
  email: row.email,
  passwordHash: row.password_hash,
  createdAt: row.created_at,
};

export function createAdminUserRepository(db) {
  const byEmail = db.prepare('SELECT * FROM admin_users WHERE email = ?');
  const byId = db.prepare('SELECT * FROM admin_users WHERE id = ?');
  const insert = db.prepare(
    'INSERT INTO admin_users (name, email, password_hash) VALUES (?, ?, ?) RETURNING *',
  );

  return {
    findByEmail: (email) => toUser(byEmail.get(email)),
    findById: (id) => toUser(byId.get(id)),
    create: ({ name, email, passwordHash }) => toUser(insert.get(name, email, passwordHash)),
  };
}

/** SQL for the sessions table used by SqliteSessionStore. `sess` is the JSON text. */
export function createSessionRepository(db) {
  const byId = db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expires > ?');
  const upsert = db.prepare(`INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
    ON CONFLICT (sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires`);
  const updateExpires = db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?');
  const remove = db.prepare('DELETE FROM sessions WHERE sid = ?');
  const removeExpired = db.prepare('DELETE FROM sessions WHERE expires <= ?');

  return {
    findActive: (sid, now) => byId.get(sid, now)?.sess,
    save: (sid, sess, expires) => { upsert.run(sid, sess, expires); },
    touch: (sid, expires) => { updateExpires.run(expires, sid); },
    remove: (sid) => { remove.run(sid); },
    removeExpired: (now) => Number(removeExpired.run(now).changes),
  };
}
