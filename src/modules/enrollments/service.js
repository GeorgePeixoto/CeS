// Business rules for pre-enrollment, lookup, enrollment status and participants.
// `repos` = { enrollments, activities } repositories.
import { randomInt } from 'node:crypto';
import {
  BadRequestError, ConflictError, NotFoundError, ValidationError,
} from '../../lib/errors.js';
import {
  validate, requiredString, optionalString, phoneBR, optionalPhoneBR, optionalEmail, isoDate,
  mustBeTrue, oneOf, optional, optionalInteger,
} from '../../lib/validation.js';
import { todayInFortaleza, ageOn } from '../../lib/dates.js';

const FIFTEEN_MINUTES = 15 * 60_000;
/** Wrong lookups: 10 per phone and 30 per IP. Successful lookups do not count. */
export const LOOKUP_LIMITS = { max: 10, ipMax: 30, windowMs: FIFTEEN_MINUTES };
/** Public enrollments: 30 per IP, successes included (key and IP are both the IP). */
export const ENROLL_LIMITS = { max: 30, ipMax: 30, windowMs: FIFTEEN_MINUTES };

export const ENROLLMENT_STATUSES = ['pending', 'confirmed', 'cancelled'];
const NEXT_STATUSES = { pending: ['confirmed', 'cancelled'], confirmed: ['cancelled'], cancelled: [] };

const PROTOCOL_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PROTOCOL_TRIES = 5;
const ADULT_AGE = 18;
const MAX_AGE = 120;
const NOT_FOUND_LOOKUP = 'Inscrição não encontrada.';

/** "NMJ-" + 6 characters from node:crypto. Retries if `exists(protocol)`; gives up after a few tries. */
export function generateProtocol(exists) {
  for (let attempt = 0; attempt < PROTOCOL_TRIES; attempt += 1) {
    let suffix = '';
    for (let i = 0; i < 6; i += 1) suffix += PROTOCOL_ALPHABET[randomInt(PROTOCOL_ALPHABET.length)];
    const protocol = `NMJ-${suffix}`;
    if (!exists(protocol)) return protocol;
  }
  throw new Error('Não foi possível gerar um protocolo único.');
}

/** Lowercase, no accents, single spaces: "João  Antônio " = "joao antonio". */
export function normalizeName(name) {
  return String(name ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

const personSchema = {
  name: requiredString({ min: 3, max: 120 }),
  phone: phoneBR(),
  email: optionalEmail(),
  birthDate: isoDate(),
  guardianName: optionalString({ max: 120 }),
  guardianPhone: optionalPhoneBR(),
};

/**
 * Age rules on today's date in Fortaleza: not born in the future, at most 120 years;
 * minors need a guardian (name and phone); adults keep no guardian data (LGPD).
 */
function checkAge(person, today) {
  const age = ageOn(person.birthDate, today);
  if (age < 0) throw new ValidationError({ birthDate: 'A data de nascimento não pode ser no futuro.' });
  if (age > MAX_AGE) throw new ValidationError({ birthDate: 'Confira a data de nascimento.' });
  if (age >= ADULT_AGE) return { person: { ...person, guardianName: null, guardianPhone: null }, age };
  const fields = {};
  if (!person.guardianName) fields.guardianName = 'Informe o nome do responsável (participante menor de 18 anos).';
  if (!person.guardianPhone) fields.guardianPhone = 'Informe o telefone do responsável (participante menor de 18 anos).';
  if (Object.keys(fields).length) throw new ValidationError(fields);
  return { person, age };
}

/**
 * Same phone + same normalized name + same birth date = same person, reused as stored:
 * enrolling never changes an existing record (only the staff edit participants).
 */
function findOrCreateParticipant(enrollments, person) {
  const name = normalizeName(person.name);
  const existing = enrollments.participantsWithPhone(person.phone)
    .find((p) => normalizeName(p.name) === name && p.birthDate === person.birthDate);
  return existing ?? enrollments.createParticipant(person);
}

/**
 * Pre-enrollment (public: `pending`; staff: `confirmed`). Everything that reads or writes
 * seats runs inside one BEGIN IMMEDIATE transaction, so two requests for the last seat are
 * never both accepted. Consent must be exactly `true` in both cases.
 */
export function enroll({ enrollments, activities }, activityId, body, { status, now = new Date() }) {
  const { consent, ...input } = validate(body, { ...personSchema, consent: mustBeTrue('É preciso autorizar o uso dos dados para a inscrição.') });
  const today = todayInFortaleza(now);
  const { person, age } = checkAge(input, today);

  return enrollments.transaction(() => {
    const activity = activities.findPublished(activityId);
    if (!activity) throw new NotFoundError('Atividade não encontrada.');
    if (activity.endDate < today) throw new ConflictError('ACTIVITY_ENDED', 'As inscrições para esta atividade já foram encerradas.');
    if (activity.minAge !== null && age < activity.minAge) {
      throw new BadRequestError('BELOW_MIN_AGE', `Esta atividade é para participantes a partir de ${activity.minAge} anos.`);
    }

    const participant = findOrCreateParticipant(enrollments, person);
    if (enrollments.hasActiveEnrollment(activityId, participant.id)) {
      throw new ConflictError('ALREADY_ENROLLED', 'Esta pessoa já tem uma inscrição ativa nesta atividade.');
    }
    if (activities.countActiveEnrollments(activityId) >= activity.capacity) {
      throw new ConflictError('NO_SEATS', 'Não há mais vagas nesta atividade.');
    }

    const protocol = generateProtocol(enrollments.protocolExists);
    const id = enrollments.insertEnrollment({
      activityId, participantId: participant.id, protocol, status, consentAt: now.toISOString(),
    });
    return { id, protocol, status, activity: { title: activity.title, startDate: activity.startDate, schedules: activity.schedules } };
  });
}

/** Public response of POST /api/activities/:id/enrollments (SPEC: protocol, status, activity). */
export function enrollPublic(repos, activityId, body, options = {}) {
  const { protocol, status, activity } = enroll(repos, activityId, body, { ...options, status: 'pending' });
  return { protocol, status, activity };
}

/** In-person enrollment by the staff: already confirmed; answers with the admin row. */
export function enrollByStaff(repos, activityId, body, options = {}) {
  const { id } = enroll(repos, activityId, body, { ...options, status: 'confirmed' });
  return toAdminRow(repos.enrollments.findAdmin(id), todayInFortaleza(options.now));
}

/**
 * Protocol + phone, both required; any mismatch or bad format gets the same 404, so the
 * answer never tells which part was wrong. Returns null instead of throwing so the route
 * can count the failure first.
 */
export function lookupEnrollment(enrollments, { protocol, phone }) {
  if (typeof protocol !== 'string' || typeof phone !== 'string') return null;
  const code = protocol.trim().toUpperCase();
  const digits = phone.replace(/\D/g, '');
  if (!/^NMJ-[A-Z0-9]{6}$/.test(code) || digits.length < 10 || digits.length > 11) return null;
  return enrollments.lookup(code, digits);
}

export const lookupNotFound = () => new NotFoundError(NOT_FOUND_LOOKUP);

/** Key for the lookup limiter: the phone digits (or a fixed key when there is no usable phone). */
export const lookupLimitKey = (phone) => (typeof phone === 'string' && phone.replace(/\D/g, '')) || 'sem-telefone';

// ---- Admin

/** Only the fields SPEC-enrollments lists for the admin table (no e-mail or birth date). */
function toAdminRow(row, today) {
  const { birthDate, ...participant } = row.participant;
  return { ...row, participant: { ...participant, age: ageOn(birthDate, today) } };
}

const adminQuerySchema = {
  activity: optionalInteger({ min: 1 }),
  status: optional(oneOf(ENROLLMENT_STATUSES)),
  q: optionalString({ max: 100 }),
};

/** `q` matches the participant name (accents and case ignored), the protocol or phone digits. */
export function listEnrollments(enrollments, query, { now = new Date() } = {}) {
  const { activity, status, q } = validate(query, adminQuerySchema);
  let rows = enrollments.listAdmin({ activityId: activity, status });
  if (q) {
    const term = normalizeName(q);
    const digits = q.replace(/\D/g, '');
    rows = rows.filter((r) => normalizeName(r.participant.name).includes(term)
      || r.protocol.toLowerCase().includes(term)
      || (digits.length >= 4 && r.participant.phone.includes(digits)));
  }
  const today = todayInFortaleza(now);
  return rows.map((row) => toAdminRow(row, today));
}

/** pending → confirmed, pending/confirmed → cancelled. Cancelled is final; same status is a no-op. */
export function changeEnrollmentStatus(enrollments, id, body, { now = new Date() } = {}) {
  const { status } = validate(body, { status: oneOf(ENROLLMENT_STATUSES) });
  return enrollments.transaction(() => {
    const current = enrollments.findAdmin(id);
    if (!current) throw new NotFoundError('Inscrição não encontrada.');
    if (current.status !== status) {
      if (!NEXT_STATUSES[current.status].includes(status)) {
        throw new ConflictError('INVALID_STATUS_TRANSITION', current.status === 'cancelled'
          ? 'Uma inscrição cancelada não pode ser reaberta; faça uma nova inscrição.'
          : 'Não é possível mudar a inscrição para essa situação.');
      }
      enrollments.setStatus(id, status);
    }
    return toAdminRow(enrollments.findAdmin(id), todayInFortaleza(now));
  });
}

const participantView = (p, today) => ({ ...p, age: ageOn(p.birthDate, today) });

export function listParticipants(enrollments, query, { now = new Date() } = {}) {
  const { q } = validate(query, { q: optionalString({ max: 100 }) });
  let rows = enrollments.listParticipants();
  if (q) {
    const term = normalizeName(q);
    const digits = q.replace(/\D/g, '');
    rows = rows.filter((p) => normalizeName(p.name).includes(term) || (digits.length >= 4 && p.phone.includes(digits)));
  }
  const today = todayInFortaleza(now);
  return rows.map((p) => participantView(p, today));
}

export function getParticipant(enrollments, id, { now = new Date() } = {}) {
  const participant = enrollments.findParticipant(id);
  if (!participant) throw new NotFoundError('Participante não encontrado.');
  return { ...participantView(participant, todayInFortaleza(now)), enrollments: enrollments.historyOf(id) };
}

/** Full replacement with the same rules as the enrollment form (guardian for minors). */
export function updateParticipant(enrollments, id, body, { now = new Date() } = {}) {
  if (!enrollments.findParticipant(id)) throw new NotFoundError('Participante não encontrado.');
  const today = todayInFortaleza(now);
  const { person } = checkAge(validate(body, personSchema), today);
  return participantView(enrollments.updateParticipant(id, person), today);
}
