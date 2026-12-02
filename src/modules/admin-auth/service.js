import bcrypt from 'bcryptjs';
import { ConflictError, UnauthorizedError, TooManyRequestsError } from '../../lib/errors.js';
import { validate, requiredString, FieldError } from '../../lib/validation.js';
import { createAttemptLimiter } from '../../lib/rate-limit.js';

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
 * Login attempts: 5 per e-mail+IP and 20 per IP in 15 minutes (the counter itself lives
 * in lib/rate-limit.js; a successful login releases its attempt).
 */
export function createLoginLimiter(options = {}) {
  return createAttemptLimiter({ max: 5, ipMax: 20, ...options });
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
