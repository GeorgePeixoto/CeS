// Detalhe da atividade (/atividade.html?id=) + pre-enrollment form (enroll.js).
import { api, escapeHtml, showAlert } from './api.js';
import { setupEnrollForm } from './enroll.js';
import {
  WEEKDAYS, categoryClass, dateBlock, enrollmentState, formatActivityType, formatDateRange, formatSchedules,
  formatSeats, occupancyMeter,
} from './format.js';

const alertEl = document.getElementById('alert');
const detailEl = document.getElementById('activity-detail');

// Sold out and ended are shown as a stamp right under the title (real text, read by screen readers).
const STATE_STAMPS = { 'sold-out': 'Esgotado', ended: 'Inscrições encerradas' };

function render(activity) {
  const state = enrollmentState(activity);
  const seatsBadge = state === 'open' ? '<span class="badge badge-success">Vagas abertas</span>' : '';
  const stamp = STATE_STAMPS[state] ? `<p class="status-stamp">${STATE_STAMPS[state]}</p>` : '';
  const date = dateBlock(activity.startDate);
  const dateHtml = date
    ? `<div class="date-block" aria-hidden="true"><span class="date-day">${date.day}</span><span class="date-month">${date.month}</span></div>`
    : '';
  const meter = occupancyMeter(activity.seatsAvailable, activity.capacity);
  const meterHtml = meter
    ? `<meter class="seats-meter" min="0" max="${meter.max}" low="${meter.low}" high="${meter.high}" optimum="0"
        value="${meter.value}" aria-label="Vagas preenchidas: ${meter.value} de ${meter.max}">${meter.value} de ${meter.max}</meter>`
    : '';
  const meetings = activity.schedules
    .map((s) => `<li>${escapeHtml(WEEKDAYS[s.weekday])}, das ${escapeHtml(s.startTime)} às ${escapeHtml(s.endTime)}</li>`)
    .join('');
  const optional = [
    activity.location && `<li><strong>Local:</strong> ${escapeHtml(activity.location)}</li>`,
    activity.minAge !== null && `<li><strong>Idade mínima:</strong> ${escapeHtml(activity.minAge)} anos</li>`,
  ].filter(Boolean).join('');
  const instructor = activity.instructor ? `
    <h2 class="detail-section">Instrutor(a)</h2>
    <p><strong>${escapeHtml(activity.instructor.name)}</strong></p>
    ${activity.instructor.bio ? `<p class="muted">${escapeHtml(activity.instructor.bio)}</p>` : ''}` : '';

  detailEl.innerHTML = `
    <div class="detail-top">
      <div class="badges">
        <span class="badge badge-cat">${escapeHtml(activity.category.name)}</span>
        <span class="badge">${escapeHtml(formatActivityType(activity.type))}</span>
        ${seatsBadge}
      </div>
      ${dateHtml}
    </div>
    <h1>${escapeHtml(activity.title)}</h1>
    ${stamp}
    ${activity.description ? `<p class="prewrap detail-lead">${escapeHtml(activity.description)}</p>` : ''}
    <ul class="meta detail-meta">
      <li><strong>Período:</strong> ${escapeHtml(formatDateRange(activity.startDate, activity.endDate))}</li>
      <li><strong>Horários:</strong> ${escapeHtml(formatSchedules(activity.schedules))}</li>
      ${optional}
      <li><strong>Vagas:</strong> ${escapeHtml(formatSeats(activity.seatsAvailable, activity.capacity))}</li>
    </ul>
    ${meterHtml}
    <h2 class="detail-section">Encontros semanais</h2>
    <ul>${meetings}</ul>
    ${instructor}`;
  detailEl.className = `panel detail-card ${categoryClass(activity.category.name)} is-${state}`;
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
