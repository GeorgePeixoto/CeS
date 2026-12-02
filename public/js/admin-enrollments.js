// Inscrições (/admin/inscricoes.html): filters, confirm/cancel and the in-person form.
import { requireAdminPage } from './admin-guard.js';
import { api, clearFieldErrors, escapeHtml, handleFormError, showAlert } from './api.js';
import { ENROLLMENT_STATUS_BADGES, formatDateRange, formatPhone, isMinor } from './format.js';

await requireAdminPage();

const alertEl = document.getElementById('enrollments-alert');
const filterForm = document.getElementById('filter-form');
const activityFilter = document.getElementById('filter-activity');
const statusFilter = document.getElementById('filter-status');
const qFilter = document.getElementById('filter-q');
const countEl = document.getElementById('enrollments-count');
const tableWrap = document.getElementById('enrollments-table-wrap');
const tbody = document.getElementById('enrollments-tbody');
const emptyEl = document.getElementById('enrollments-empty');

const walkinPanel = document.getElementById('walkin-panel');
const walkinForm = document.getElementById('walkin-form');
const walkinActivity = document.getElementById('walkin-activity');
const walkinGuardian = document.getElementById('walkin-guardian');
const walkinSubmit = document.getElementById('walkin-submit');

let enrollments = [];
let debounceTimer = null;
let latestRequest = 0;

async function loadActivities() {
  const activities = await api('/api/admin/activities');
  const keepFilter = activityFilter.value;
  const keepWalkin = walkinActivity.value;
  activityFilter.replaceChildren(new Option('Todas as atividades', ''));
  walkinActivity.replaceChildren(new Option('Selecione uma atividade', ''));
  for (const a of activities) {
    activityFilter.add(new Option(a.title, String(a.id)));
    if (a.status === 'published') {
      const option = new Option(`${a.title} (${a.seatsAvailable} ${a.seatsAvailable === 1 ? 'vaga' : 'vagas'})`, String(a.id));
      option.disabled = a.seatsAvailable === 0;
      walkinActivity.add(option);
    }
  }
  activityFilter.value = keepFilter;
  walkinActivity.value = keepWalkin;
}

function render() {
  tableWrap.classList.toggle('hidden', enrollments.length === 0);
  emptyEl.classList.toggle('hidden', enrollments.length > 0);
  countEl.textContent = enrollments.length === 0 ? ''
    : `${enrollments.length} ${enrollments.length === 1 ? 'inscrição' : 'inscrições'}`;
  tbody.innerHTML = enrollments.map((e) => {
    const p = e.participant;
    const guardian = p.guardianName
      ? `<div class="muted small">Resp.: ${escapeHtml(p.guardianName)} · ${escapeHtml(formatPhone(p.guardianPhone))}</div>` : '';
    const actions = [
      e.status === 'pending' && `<button type="button" class="btn btn-small" data-status="confirmed" data-id="${e.id}">Confirmar</button>`,
      e.status !== 'cancelled' && `<button type="button" class="btn btn-danger btn-small" data-status="cancelled" data-id="${e.id}">Cancelar</button>`,
    ].filter(Boolean).join('') || '<span class="muted">—</span>';
    return `
      <tr>
        <td class="nowrap"><strong>${escapeHtml(e.protocol)}</strong></td>
        <td>
          <div><strong>${escapeHtml(p.name)}</strong> · ${escapeHtml(p.age)} anos</div>
          <div class="muted small">${escapeHtml(formatPhone(p.phone))}</div>
          ${guardian}
        </td>
        <td>
          <div>${escapeHtml(e.activity.title)}</div>
          <div class="muted small">${escapeHtml(formatDateRange(e.activity.startDate, e.activity.endDate))}</div>
        </td>
        <td>${ENROLLMENT_STATUS_BADGES[e.status]}</td>
        <td><div class="row-actions">${actions}</div></td>
      </tr>`;
  }).join('');
}

async function loadEnrollments() {
  const request = ++latestRequest;
  const params = new URLSearchParams();
  for (const [key, value] of [['activity', activityFilter.value], ['status', statusFilter.value], ['q', qFilter.value.trim()]]) {
    if (value) params.set(key, value);
  }
  const rows = await api(`/api/admin/enrollments${params.size ? `?${params}` : ''}`);
  if (request !== latestRequest) return;
  enrollments = rows;
  render();
}

const reload = () => loadEnrollments().catch((err) => showAlert(alertEl, err.message));

filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  reload();
});
activityFilter.addEventListener('change', reload);
statusFilter.addEventListener('change', reload);
qFilter.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(reload, 250);
});
document.getElementById('filter-clear').addEventListener('click', () => {
  filterForm.reset();
  reload();
});

tbody.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-status]');
  const enrollment = button && enrollments.find((e) => e.id === Number(button.dataset.id));
  if (!enrollment) return;
  const { status } = button.dataset;
  if (status === 'cancelled' && !window.confirm(
    `Cancelar a inscrição ${enrollment.protocol} de ${enrollment.participant.name}? A vaga volta para a programação e a inscrição não poderá ser reaberta.`,
  )) return;
  button.disabled = true;
  showAlert(alertEl, '');
  try {
    await api(`/api/admin/enrollments/${enrollment.id}/status`, { method: 'POST', body: { status } });
    await Promise.all([loadEnrollments(), loadActivities()]);
    showAlert(alertEl, status === 'confirmed'
      ? `Inscrição ${enrollment.protocol} confirmada.`
      : `Inscrição ${enrollment.protocol} cancelada; a vaga foi liberada.`, 'success');
  } catch (err) {
    showAlert(alertEl, err.message);
    button.disabled = false;
  }
});

walkinForm.elements.birthDate.addEventListener('input', () => {
  walkinGuardian.classList.toggle('hidden', !isMinor(walkinForm.elements.birthDate.value));
});

walkinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(walkinForm);
  showAlert(alertEl, '');
  const el = walkinForm.elements;
  if (!el.activityId.value) {
    showAlert(alertEl, 'Escolha a atividade da inscrição presencial.');
    el.activityId.focus();
    return;
  }
  const minor = isMinor(el.birthDate.value);
  const body = {
    name: el.name.value,
    phone: el.phone.value,
    email: el.email.value,
    birthDate: el.birthDate.value,
    guardianName: minor ? el.guardianName.value : null,
    guardianPhone: minor ? el.guardianPhone.value : null,
    consent: el.consent.checked,
  };
  walkinSubmit.disabled = true;
  try {
    const created = await api(`/api/admin/activities/${encodeURIComponent(el.activityId.value)}/enrollments`, { method: 'POST', body });
    walkinForm.reset();
    walkinGuardian.classList.add('hidden');
    walkinPanel.open = false;
    await Promise.all([loadEnrollments(), loadActivities()]);
    showAlert(alertEl, `Inscrição presencial registrada. Protocolo: ${created.protocol}.`, 'success');
  } catch (err) {
    handleFormError(walkinForm, alertEl, err);
  } finally {
    walkinSubmit.disabled = false;
  }
});

try {
  await loadActivities();
  await loadEnrollments();
} catch (err) {
  showAlert(alertEl, err.message);
}
