import bcrypt from 'bcryptjs';
import { ConflictError, UnauthorizedError, TooManyRequestsError } from '../../lib/errors.js';
import { validate, requiredString, FieldError } from '../../lib/validation.js';

export const DEFAULT_BCRYPT_COST = 12;

/** Removes secrets before a user object leaves the server. */
export const publicUser = ({ id, name, email }) => ({ id, name, email });

const requiredEmail = () => (value) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FieldError('E-mail inválido.');
  return email;
};

// bcrypt only uses the first 72 bytes; accented letters take 2 bytes in UTF-8.
const MAX_PASSWORD_BYTES = 72;
const PASSWORD_TOO_LONG = 'A senha pode ter no máximo 72 caracteres (letras com acento contam como 2).';
const isPasswordTooLong = (value) => Buffer.byteLength(value, 'utf8') > MAX_PASSWORD_BYTES;

const newPassword = () => (value) => {
  if (typeof value !== 'string' || value.length < 8) {
    throw new FieldError('A senha precisa ter pelo menos 8 caracteres.');
  }
  if (isPasswordTooLong(value)) throw new FieldError(PASSWORD_TOO_LONG);
  return value;
};

export async function createAdminUser(repo, input, { cost = DEFAULT_BCRYPT_COST } = {}) {
  const { name, email, password } = validate(input, {
    name: requiredString({ max: 120 }),
    email: requiredEmail(),
    password: newPassword(),
  });
  if (repo.findByEmail(email)) {
    throw new ConflictError('EMAIL_TAKEN', 'Já existe um usuário com este e-mail.');
  }
  const passwordHash = await bcrypt.hash(password, cost);
  return publicUser(repo.create({ name, email, passwordHash }));
}

export function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

/** Login password: required, but never trimmed (spaces are part of the password). */
const loginPassword = () => (value) => {
  if (typeof value !== 'string' || value === '') throw new FieldError('Campo obrigatório.');
  if (isPasswordTooLong(value)) throw new FieldError(PASSWORD_TOO_LONG);
  return value;
};

/**
 * In-memory login attempt counter (resets on restart). Two buckets per attempt:
 * e-mail+IP (`max`) and IP alone (`ipMax`, against password spraying). `tryAcquire`
 * counts the attempt up front, so concurrent requests cannot all slip past the check
 * while bcrypt runs; `release` gives it back when the login succeeds. Expired entries
 * are swept every `sweepMs`, and the map never holds more than `maxEntries`.
 */
export function createLoginLimiter({
  max = 5, ipMax = 20, windowMs = 15 * 60_000, maxEntries = 10_000, sweepMs = 60_000, now = Date.now,
} = {}) {
  const buckets = new Map(); // bucket -> { count, firstAt }; insertion order = oldest first

  const current = (bucket) => {
    const entry = buckets.get(bucket);
    if (entry && now() - entry.firstAt > windowMs) {
      buckets.delete(bucket);
      return undefined;
    }
    return entry;
  };

  const sweep = () => {
    for (const bucket of buckets.keys()) current(bucket);
  };

  const add = (bucket) => {
    const entry = current(bucket);
    if (entry) { entry.count += 1; return; }
    if (buckets.size >= maxEntries) sweep();
    while (buckets.size >= maxEntries) buckets.delete(buckets.keys().next().value);
    buckets.set(bucket, { count: 1, firstAt: now() });
  };

  const timer = setInterval(sweep, sweepMs);
  timer.unref();

  return {
    /** Counts an attempt for the key and IP. Returns false (and counts nothing) if either is over its limit. */
    tryAcquire(key, ip) {
      const keyBucket = `key:${key}`;
      const ipBucket = `ip:${ip}`;
      if ((current(keyBucket)?.count ?? 0) >= max || (current(ipBucket)?.count ?? 0) >= ipMax) return false;
      add(keyBucket);
      add(ipBucket);
      return true;
    },
    /** After a successful login: clears the key and returns the attempt to the IP. */
    release(key, ip) {
      buckets.delete(`key:${key}`);
      const entry = current(`ip:${ip}`);
      if (entry && --entry.count <= 0) buckets.delete(`ip:${ip}`);
    },
    sweep,
    get size() { return buckets.size; },
    stop: () => clearInterval(timer),
  };
}

// Compared against when the e-mail does not exist, so both failure paths cost the same
// bcrypt check. Must use the production cost, or response time reveals which e-mails exist.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', DEFAULT_BCRYPT_COST);
const INVALID_CREDENTIALS = 'E-mail ou senha inválidos.';

export async function authenticate(repo, limiter, input, ip) {
  const { email, password } = validate(input, {
    email: requiredString({ max: 254 }),
    password: loginPassword(),
  });
  const key = `${email.toLowerCase()}|${ip}`;
  if (!limiter.tryAcquire(key, ip)) throw new TooManyRequestsError();

  const user = repo.findByEmail(email);
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new UnauthorizedError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
  limiter.release(key, ip);
  return publicUser(user);
}
