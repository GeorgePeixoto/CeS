// Participantes (/admin/participantes.html): search, record with history, full edit (PUT).
import { requireAdminPage } from './admin-guard.js';
import { api, clearFieldErrors, escapeHtml, handleFormError, showAlert } from './api.js';
import {
  ENROLLMENT_STATUS_BADGES, formatActivityType, formatDateRange, formatPhone, isMinor,
} from './format.js';

await requireAdminPage();

const alertEl = document.getElementById('participants-alert');
const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-q');
const tableWrap = document.getElementById('participants-table-wrap');
const tbody = document.getElementById('participants-tbody');
const emptyEl = document.getElementById('participants-empty');
const detailPanel = document.getElementById('detail-panel');
const form = document.getElementById('participant-form');
const guardianEl = document.getElementById('part-guardian');
const saveBtn = document.getElementById('part-save');
const historyEl = document.getElementById('participant-history');

let participants = [];
let debounceTimer = null;
let latestRequest = 0;

function render() {
  tableWrap.classList.toggle('hidden', participants.length === 0);
  emptyEl.classList.toggle('hidden', participants.length > 0);
  tbody.innerHTML = participants.map((p) => `
    <tr>
      <td><strong>${escapeHtml(p.name)}</strong></td>
      <td class="num">${escapeHtml(p.age)}</td>
      <td class="nowrap">${escapeHtml(formatPhone(p.phone))}</td>
      <td>${p.guardianName ? `${escapeHtml(p.guardianName)}<div class="muted small">${escapeHtml(formatPhone(p.guardianPhone))}</div>` : '<span class="muted">—</span>'}</td>
      <td class="num">${escapeHtml(p.activeEnrollments)} <span class="muted small">de ${escapeHtml(p.totalEnrollments)}</span></td>
      <td><button type="button" class="btn btn-secondary btn-small" data-id="${p.id}">Ver ficha</button></td>
    </tr>`).join('');
}

async function load() {
  const request = ++latestRequest;
  const q = searchInput.value.trim();
  const rows = await api(`/api/admin/participants${q ? `?${new URLSearchParams({ q })}` : ''}`);
  if (request !== latestRequest) return;
  participants = rows;
  render();
}
const reload = () => load().catch((err) => showAlert(alertEl, err.message));

function renderHistory(enrollments) {
  historyEl.innerHTML = enrollments.length === 0 ? '<p class="muted">Nenhuma inscrição.</p>' : `
    <ul class="history">
      ${enrollments.map((e) => `
        <li>
          <strong>${escapeHtml(e.activity.title)}</strong> · ${escapeHtml(formatActivityType(e.activity.type))}
          ${ENROLLMENT_STATUS_BADGES[e.status]}
          <div class="muted small">${escapeHtml(e.protocol)} · ${escapeHtml(formatDateRange(e.activity.startDate, e.activity.endDate))}</div>
        </li>`).join('')}
    </ul>`;
}

const syncGuardian = () => guardianEl.classList.toggle('hidden', !isMinor(form.elements.birthDate.value));

async function openDetail(id) {
  showAlert(alertEl, '');
  const p = await api(`/api/admin/participants/${id}`);
  clearFieldErrors(form);
  const el = form.elements;
  el.id.value = String(p.id);
  el.name.value = p.name;
  el.phone.value = formatPhone(p.phone);
  el.birthDate.value = p.birthDate;
  el.email.value = p.email ?? '';
  el.guardianName.value = p.guardianName ?? '';
  el.guardianPhone.value = formatPhone(p.guardianPhone);
  syncGuardian();
  renderHistory(p.enrollments);
  document.getElementById('detail-title').textContent = `Ficha: ${p.name}`;
  detailPanel.classList.remove('hidden');
  detailPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

tbody.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-id]');
  if (button) openDetail(button.dataset.id).catch((err) => showAlert(alertEl, err.message));
});
document.getElementById('detail-close').addEventListener('click', () => detailPanel.classList.add('hidden'));
form.elements.birthDate.addEventListener('input', syncGuardian);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  showAlert(alertEl, '');
  const el = form.elements;
  const minor = isMinor(el.birthDate.value);
  const body = {
    name: el.name.value,
    phone: el.phone.value,
    email: el.email.value,
    birthDate: el.birthDate.value,
    guardianName: minor ? el.guardianName.value : null,
    guardianPhone: minor ? el.guardianPhone.value : null,
  };
  saveBtn.disabled = true;
  try {
    const saved = await api(`/api/admin/participants/${encodeURIComponent(el.id.value)}`, { method: 'PUT', body });
    await load();
    await openDetail(saved.id);
    showAlert(alertEl, 'Dados do participante atualizados.', 'success');
  } catch (err) {
    handleFormError(form, alertEl, err);
  } finally {
    saveBtn.disabled = false;
  }
});

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  reload();
});
searchInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(reload, 250);
});
document.getElementById('search-clear').addEventListener('click', () => {
  searchForm.reset();
  reload();
});

await reload();
