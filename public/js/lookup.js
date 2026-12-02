// Consultar inscrição (/consulta.html). The protocol may come in the URL (link from the
// success screen); the phone is always typed, so it never ends up in URLs or history.
import { api, escapeHtml, showAlert } from './api.js';
import { renderBadge } from './credential-badge.js';
import { categoryClass, formatActivityType, formatDateRange, formatSchedules } from './format.js';

const form = document.getElementById('lookup-form');
const alertEl = document.getElementById('lookup-alert');
const submitBtn = document.getElementById('lookup-submit');
const resultEl = document.getElementById('lookup-result');

const STATUS = {
  pending: ['<span class="status-stamp status-pending">Aguardando confirmação</span>', 'Recebemos a sua pré-inscrição. A equipe do Núcleo vai confirmar a vaga.'],
  confirmed: ['<span class="status-stamp status-confirmed">Confirmada</span>', 'Sua vaga está confirmada. Até lá!'],
  cancelled: ['<span class="status-stamp status-cancelled">Cancelada</span>', 'Esta inscrição foi cancelada. Se ainda houver vagas, você pode fazer uma nova pré-inscrição.'],
};

function render(data) {
  const [badge, note] = STATUS[data.status];
  const a = data.activity;
  resultEl.innerHTML = `
    <div class="result-header">
      <h2>Protocolo <span class="protocol-code">${escapeHtml(data.protocol)}</span></h2>
      ${badge}
    </div>
    <p class="muted">${escapeHtml(note)}</p>
    <div class="lookup-grid">
    <div id="lookup-badge" class="credential-host"></div>
    <ul class="meta detail-meta">
      <li><strong>Participante:</strong> ${escapeHtml(data.participantName)}</li>
      <li><strong>Atividade:</strong> ${escapeHtml(a.title)} (${escapeHtml(formatActivityType(a.type))} · ${escapeHtml(a.category.name)})</li>
      <li><strong>Período:</strong> ${escapeHtml(formatDateRange(a.startDate, a.endDate))}</li>
      <li><strong>Horários:</strong> ${escapeHtml(formatSchedules(a.schedules))}</li>
      ${a.location ? `<li><strong>Local:</strong> ${escapeHtml(a.location)}</li>` : ''}
    </ul>
    </div>`;
  renderBadge(resultEl.querySelector('#lookup-badge'), {
    name: data.participantName,
    title: a.title,
    category: a.category.name,
    status: data.status,
    protocol: data.protocol,
    details: [a.location, formatDateRange(a.startDate, a.endDate), formatSchedules(a.schedules)],
  });
  resultEl.className = `panel narrow lookup-result ${categoryClass(a.category.name)}`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showAlert(alertEl, '');
  resultEl.classList.add('hidden');
  const params = new URLSearchParams({
    protocol: form.elements.protocol.value.trim().toUpperCase(),
    phone: form.elements.phone.value.trim(),
  });
  submitBtn.disabled = true;
  try {
    render(await api(`/api/enrollments/lookup?${params}`));
  } catch (err) {
    showAlert(alertEl, err.message);
  } finally {
    submitBtn.disabled = false;
  }
});

const protocol = new URLSearchParams(location.search).get('protocol');
if (protocol) {
  form.elements.protocol.value = protocol;
  form.elements.phone.focus();
}
