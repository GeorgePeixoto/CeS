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

/** '88999991234' → '(88) 99999-1234'; 10 digits → '(88) 3511-1234'. */
export function formatPhone(digits) {
  const clean = String(digits ?? '').replace(/\D/g, '');
  if (clean.length === 11) return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
  if (clean.length === 10) return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6)}`;
  return clean;
}
