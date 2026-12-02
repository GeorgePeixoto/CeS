// Chamada (/admin/presenca.html): pick activity and meeting, mark who came, save the whole roll.
import { requireAdminPage } from './admin-guard.js';
import { api, escapeHtml, showAlert } from './api.js';
import { WEEKDAYS, formatDateBR, todayFortaleza } from './format.js';

await requireAdminPage();

const alertEl = document.getElementById('attendance-alert');
const activitySelect = document.getElementById('attendance-activity');
const dateSelect = document.getElementById('attendance-date');
const pendingEl = document.getElementById('pending-warning');
const readOnlyEl = document.getElementById('readonly-warning');
const panel = document.getElementById('roll-panel');
const form = document.getElementById('roll-form');
const tbody = document.getElementById('roll-tbody');
const summaryEl = document.getElementById('roll-summary');
const saveBtn = document.getElementById('roll-save');
const checkAllBtn = document.getElementById('check-all');
const uncheckAllBtn = document.getElementById('uncheck-all');
const emptyEl = document.getElementById('roll-empty');

const STATUS_LABELS = { draft: 'rascunho', cancelled: 'cancelada' };
const weekdayOf = (iso) => WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const checkboxes = () => [...tbody.querySelectorAll('input[data-enrollment-id]')];

let latestRequest = 0;

function hideRoll() {
  panel.classList.add('hidden');
  emptyEl.classList.add('hidden');
  pendingEl.classList.add('hidden');
  readOnlyEl.classList.add('hidden');
}

function showEmpty(message) {
  hideRoll();
  emptyEl.textContent = message;
  emptyEl.classList.remove('hidden');
}

function updateSummary() {
  const boxes = checkboxes();
  const present = boxes.filter((b) => b.checked).length;
  summaryEl.textContent = `${present} de ${boxes.length} marcados como presentes`;
}

async function loadActivities() {
  const activities = await api('/api/admin/activities');
  for (const a of activities) {
    const suffix = STATUS_LABELS[a.status] ? ` (${STATUS_LABELS[a.status]})` : '';
    activitySelect.add(new Option(`${a.title}${suffix}`, String(a.id)));
  }
}

/** Meetings up to today, most recent first; keeps `preferred` when it is still in the list. */
async function loadSessions(preferred = '') {
  hideRoll();
  const activityId = activitySelect.value;
  dateSelect.replaceChildren();
  dateSelect.disabled = true;
  if (!activityId) {
    dateSelect.add(new Option('Escolha a atividade primeiro', ''));
    return;
  }
  const today = todayFortaleza();
  const sessions = (await api(`/api/admin/activities/${encodeURIComponent(activityId)}/sessions`))
    .filter((s) => s.date <= today)
    .reverse();
  if (sessions.length === 0) {
    dateSelect.add(new Option('Nenhum encontro até hoje', ''));
    showEmpty('Esta atividade ainda não teve encontros. A chamada abre no dia do primeiro encontro.');
    return;
  }
  for (const s of sessions) {
    dateSelect.add(new Option(`${formatDateBR(s.date)} · ${weekdayOf(s.date)}${s.recorded ? ' · chamada feita' : ''}`, s.date));
  }
  dateSelect.disabled = false;
  dateSelect.value = sessions.some((s) => s.date === preferred) ? preferred : sessions[0].date;
  await loadRoll();
}

async function loadRoll() {
  const request = ++latestRequest;
  const activityId = activitySelect.value;
  const date = dateSelect.value;
  if (!activityId || !date) return;
  const roll = await api(`/api/admin/activities/${encodeURIComponent(activityId)}/attendance?date=${encodeURIComponent(date)}`);
  if (request !== latestRequest) return;

  hideRoll();
  if (roll.pendingCount > 0) {
    pendingEl.textContent = roll.pendingCount === 1
      ? 'Há 1 inscrição pendente de confirmação: ela só entra na chamada depois de confirmada.'
      : `Há ${roll.pendingCount} inscrições pendentes de confirmação: elas só entram na chamada depois de confirmadas.`;
    pendingEl.classList.remove('hidden');
  }
  readOnlyEl.classList.toggle('hidden', !roll.readOnly);
  if (roll.records.length === 0) {
    emptyEl.textContent = 'Nenhuma inscrição confirmada nesta atividade.';
    emptyEl.classList.remove('hidden');
    return;
  }

  document.getElementById('roll-title').textContent = `Lista de presença · ${formatDateBR(roll.date)}`;
  tbody.innerHTML = roll.records.map((r) => `
    <tr>
      <td>
        <label class="checkbox">
          <input type="checkbox" data-enrollment-id="${r.enrollmentId}"${r.present ? ' checked' : ''}${roll.readOnly ? ' disabled' : ''}>
          <span>${escapeHtml(r.participant.name)}</span>
        </label>
      </td>
      <td class="nowrap">${escapeHtml(r.protocol)}</td>
      <td>${r.present === null ? '<span class="badge">Sem registro</span>'
        : r.present ? '<span class="badge badge-success">Presente</span>' : '<span class="badge badge-danger">Ausente</span>'}</td>
    </tr>`).join('');
  for (const el of [saveBtn, checkAllBtn, uncheckAllBtn]) el.disabled = roll.readOnly;
  form.classList.toggle('is-readonly', roll.readOnly);
  updateSummary();
  panel.classList.remove('hidden');
}

const report = (err) => showAlert(alertEl, err.message);

activitySelect.addEventListener('change', () => {
  showAlert(alertEl, '');
  loadSessions().catch(report);
});
dateSelect.addEventListener('change', () => {
  showAlert(alertEl, '');
  loadRoll().catch(report);
});
tbody.addEventListener('change', updateSummary);
for (const [button, checked] of [[checkAllBtn, true], [uncheckAllBtn, false]]) {
  button.addEventListener('click', () => {
    for (const box of checkboxes()) box.checked = checked;
    updateSummary();
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showAlert(alertEl, '');
  const activityId = activitySelect.value;
  const date = dateSelect.value;
  const records = checkboxes().map((box) => ({ enrollmentId: Number(box.dataset.enrollmentId), present: box.checked }));
  saveBtn.disabled = true;
  try {
    const result = await api(
      `/api/admin/activities/${encodeURIComponent(activityId)}/attendance?date=${encodeURIComponent(date)}`,
      { method: 'PUT', body: { records } },
    );
    await loadSessions(date);
    showAlert(alertEl, `Chamada de ${formatDateBR(date)} salva: ${result.presentCount} presentes e ${result.absentCount} ausentes.`, 'success');
  } catch (err) {
    report(err);
  } finally {
    saveBtn.disabled = form.classList.contains('is-readonly');
  }
});

try {
  await loadActivities();
} catch (err) {
  report(err);
}
