// express-session store backed by the SQLite `sessions` table, so logins survive a
// restart and memory does not grow with the number of sessions (unlike MemoryStore).
import session from 'express-session';

const DAY = 24 * 60 * 60 * 1000;

export class SqliteSessionStore extends session.Store {
  /**
   * @param repo      createSessionRepository(db)
   * @param ttlMs     fallback lifetime when the cookie has no expiry
   * @param sweepMs   how often expired rows are deleted (0 disables the timer)
   * @param onError   receives errors from the background sweep
   */
  constructor({ repo, ttlMs = DAY, sweepMs = 15 * 60_000, now = Date.now, onError = () => {} }) {
    super();
    this.repo = repo;
    this.ttlMs = ttlMs;
    this.now = now;
    if (sweepMs > 0) {
      this.timer = setInterval(() => {
        try { this.sweep(); } catch (err) { onError(err); }
      }, sweepMs);
      this.timer.unref();
    }
  }

  #expiresOf(sess) {
    const expires = sess?.cookie?.expires;
    return expires ? new Date(expires).getTime() : this.now() + this.ttlMs;
  }

  get(sid, callback) {
    try {
      const json = this.repo.findActive(sid, this.now());
      callback(null, json ? JSON.parse(json) : null);
    } catch (err) {
      callback(err);
    }
  }

  set(sid, sess, callback = () => {}) {
    try {
      this.repo.save(sid, JSON.stringify(sess), this.#expiresOf(sess));
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  touch(sid, sess, callback = () => {}) {
    try {
      this.repo.touch(sid, this.#expiresOf(sess));
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.repo.remove(sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  /** Deletes expired sessions. Returns how many were removed. */
  sweep() {
    return this.repo.removeExpired(this.now());
  }

  stop() {
    clearInterval(this.timer);
  }
}
