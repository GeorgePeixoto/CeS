// Detalhe da atividade (/atividade.html?id=) + pre-enrollment form (enroll.js).
import { api, escapeHtml, showAlert } from './api.js';
import { setupEnrollForm } from './enroll.js';
import {
  WEEKDAYS, formatActivityType, formatDateRange, formatSchedules, formatSeats,
} from './format.js';

const alertEl = document.getElementById('alert');
const detailEl = document.getElementById('activity-detail');

function render(activity) {
  const seatsBadge = activity.soldOut
    ? '<span class="badge badge-danger">Esgotado</span>'
    : '<span class="badge badge-success">Vagas abertas</span>';
  const meetings = activity.schedules
    .map((s) => `<li>${escapeHtml(WEEKDAYS[s.weekday])}, das ${escapeHtml(s.startTime)} às ${escapeHtml(s.endTime)}</li>`)
    .join('');
  const optional = [
    activity.location && `<li><strong>Local:</strong> ${escapeHtml(activity.location)}</li>`,
    activity.minAge !== null && `<li><strong>Idade mínima:</strong> ${escapeHtml(activity.minAge)} anos</li>`,
  ].filter(Boolean).join('');
  const instructor = activity.instructor ? `
    <h2>Instrutor(a)</h2>
    <p><strong>${escapeHtml(activity.instructor.name)}</strong></p>
    ${activity.instructor.bio ? `<p class="muted">${escapeHtml(activity.instructor.bio)}</p>` : ''}` : '';

  detailEl.innerHTML = `
    <div class="badges">
      <span class="badge badge-primary">${escapeHtml(activity.category.name)}</span>
      <span class="badge">${escapeHtml(formatActivityType(activity.type))}</span>
      ${seatsBadge}
    </div>
    <h1>${escapeHtml(activity.title)}</h1>
    ${activity.description ? `<p class="prewrap">${escapeHtml(activity.description)}</p>` : ''}
    <ul class="meta detail-meta">
      <li><strong>Período:</strong> ${escapeHtml(formatDateRange(activity.startDate, activity.endDate))}</li>
      <li><strong>Horários:</strong> ${escapeHtml(formatSchedules(activity.schedules))}</li>
      ${optional}
      <li><strong>Vagas:</strong> ${escapeHtml(formatSeats(activity.seatsAvailable, activity.capacity))}</li>
    </ul>
    <h2>Encontros semanais</h2>
    <ul>${meetings}</ul>
    ${instructor}`;
  detailEl.classList.remove('hidden');
}

const id = new URLSearchParams(location.search).get('id');
if (!id) {
  showAlert(alertEl, 'Atividade não informada.');
} else {
  try {
    const activity = await api(`/api/activities/${encodeURIComponent(id)}`);
    document.title = `${activity.title} — Núcleo Marcus Jussier`;
    render(activity);
    // After an enrollment (or a NO_SEATS answer) the seat count on the page is refreshed.
    setupEnrollForm(activity, () => {
      api(`/api/activities/${encodeURIComponent(id)}`).then(render, (err) => showAlert(alertEl, err.message));
    });
  } catch (err) {
    showAlert(alertEl, err.status === 404 ? 'Atividade não encontrada ou indisponível.' : err.message);
  }
}
