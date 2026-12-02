// Display helpers shared by the public and admin pages (pt-BR text, no HTML).

export const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const TYPE_LABELS = { workshop: 'Oficina', course: 'Curso', event: 'Evento' };

export function formatActivityType(type) {
  return TYPE_LABELS[type] ?? type;
}

/** '2026-12-07' → '07/12/2026'. */
export function formatDateBR(isoDate) {
  const [year, month, day] = String(isoDate ?? '').split('-');
  return year && month && day ? `${day}/${month}/${year}` : '';
}

export function formatDateRange(startDate, endDate) {
  if (!startDate) return '';
  if (!endDate || startDate === endDate) return formatDateBR(startDate);
  return `${formatDateBR(startDate)} a ${formatDateBR(endDate)}`;
}

/** '14:00' → '14h'; '14:30' → '14h30'. */
export function formatTime(hhmm) {
  const [hour, minute] = String(hhmm ?? '').split(':');
  if (!hour || !minute) return '';
  return minute === '00' ? `${Number(hour)}h` : `${Number(hour)}h${minute}`;
}

function joinWithE(items) {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}

/** Groups days that share a time window: "Ter e Qui, 14h–16h · Sáb, 9h–11h". */
export function formatSchedules(schedules = []) {
  if (!Array.isArray(schedules) || schedules.length === 0) return 'Horário a definir';
  const groups = Map.groupBy(schedules, (s) => `${s.startTime}-${s.endTime}`);
  return [...groups.values()].map((group) => {
    const days = [...new Set(group.map((s) => WEEKDAYS_SHORT[s.weekday]))].filter(Boolean);
    return `${joinWithE(days)}, ${formatTime(group[0].startTime)}–${formatTime(group[0].endTime)}`;
  }).join(' · ');
}

export function formatSeats(seatsAvailable, capacity) {
  if (seatsAvailable <= 0) return 'Esgotado';
  if (seatsAvailable === 1) return `1 vaga disponível (de ${capacity})`;
  return `${seatsAvailable} vagas disponíveis (de ${capacity})`;
}

// Fixed colour per category (styles.css .cat-*). New categories get the neutral one.
const CATEGORY_CLASSES = new Set(['musica', 'teatro', 'danca', 'artes-visuais']);

/** 'Música' / 'musica' / ' MÚSICA ' → 'cat-musica'; anything unknown → 'cat-outra'. */
export function categoryClass(name) {
  const slug = typeof name === 'string'
    ? name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')
    : '';
  return CATEGORY_CLASSES.has(slug) ? `cat-${slug}` : 'cat-outra';
}

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** '2026-12-07' → { day: '07', month: 'dez' } for the big date on the cards; null if invalid. */
export function dateBlock(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? ''));
  const month = match && MONTHS_SHORT[Number(match[2]) - 1];
  return month ? { day: match[3], month } : null;
}

/** Attributes of the <meter> of filled seats: amber from 60%, red from 85% (or null without a capacity). */
export function occupancyMeter(seatsAvailable, capacity) {
  if (!Number.isFinite(capacity) || capacity <= 0) return null;
  const filled = Math.min(capacity, Math.max(0, capacity - seatsAvailable));
  const share = (ratio) => Math.round(capacity * ratio * 100) / 100; // 3 × 0.6 → 1.8, not 1.7999…
  return { value: filled, max: capacity, low: share(0.6), high: share(0.85) };
}

/**
 * 'ended' | 'sold-out' | 'open', to show the state before the form is filled in.
 * Same cut as the server (ACTIVITY_ENDED when endDate < today in Fortaleza); the server still decides.
 */
export function enrollmentState(activity, today = todayFortaleza()) {
  if (activity.endDate < today) return 'ended';
  return activity.soldOut ? 'sold-out' : 'open';
}

const fortalezaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit',
});

/**
 * Age today in Fortaleza (same rule as the server), or null for an empty or invalid date.
 * Only used to show or hide the guardian fields; the server decides.
 */
export function ageToday(birthDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate ?? '')) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [y, m, d] = fortalezaDate.format(new Date()).split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** Today as YYYY-MM-DD in Fortaleza (the server repeats the check). */
export const todayFortaleza = () => fortalezaDate.format(new Date());

export const isMinor = (birthDate) => {
  const age = ageToday(birthDate);
  return age !== null && age >= 0 && age < 18;
};

export const ENROLLMENT_STATUS_BADGES = {
  pending: '<span class="badge badge-warning">Pendente</span>',
  confirmed: '<span class="badge badge-success">Confirmada</span>',
  cancelled: '<span class="badge badge-danger">Cancelada</span>',
};

/** '88999991234' → '(88) 99999-1234'; 10 digits → '(88) 3511-1234'. */
export function formatPhone(digits) {
  const clean = String(digits ?? '').replace(/\D/g, '');
  if (clean.length === 11) return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
  if (clean.length === 10) return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6)}`;
  return clean;
}
