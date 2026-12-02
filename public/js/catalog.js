// Programação (/): public catalog with search and filters, no page reload.
import { api, escapeHtml, showAlert } from './api.js';
import { mountCordelLine, pickVaralItems } from './cordel-line.js';
import {
  categoryClass, dateBlock, enrollmentState, formatActivityType, formatDateRange, formatSchedules, formatSeats,
  occupancyMeter,
} from './format.js';

// One visible marker per state: a badge while open, a stamp (real text) when sold out or ended.
const CARD_STAMPS = { 'sold-out': 'Esgotado', ended: 'Encerrada' };

const alertEl = document.getElementById('alert');
const filterForm = document.getElementById('filter-form');
const qInput = document.getElementById('filter-q');
const categorySelect = document.getElementById('filter-category');
const typeSelect = document.getElementById('filter-type');
const countEl = document.getElementById('results-count');
const gridEl = document.getElementById('activities');
const emptyEl = document.getElementById('empty-state');

let debounceTimer = null;
let latestRequest = 0; // ignores answers that arrive after a newer search

async function loadCategories() {
  const categories = await api('/api/categories');
  for (const category of categories) categorySelect.add(new Option(category.name, String(category.id)));
}

function renderCard(activity) {
  const state = enrollmentState(activity);
  const seatsBadge = state === 'open' ? '<span class="badge badge-success">Vagas abertas</span>' : '';
  const stampHtml = CARD_STAMPS[state] ? `<p class="card-stamp">${CARD_STAMPS[state]}</p>` : '';
  const optional = [
    activity.instructor && `<li><strong>Instrutor(a):</strong> ${escapeHtml(activity.instructor.name)}</li>`,
    activity.location && `<li><strong>Local:</strong> ${escapeHtml(activity.location)}</li>`,
    activity.minAge !== null && `<li><strong>Idade mínima:</strong> ${escapeHtml(activity.minAge)} anos</li>`,
  ].filter(Boolean).join('');
  // Big start date: decorative, the full range is in the "Data" line for screen readers.
  const date = dateBlock(activity.startDate);
  const dateHtml = date
    ? `<div class="date-block" aria-hidden="true"><span class="date-day">${date.day}</span><span class="date-month">${date.month}</span></div>`
    : '';
  const meter = occupancyMeter(activity.seatsAvailable, activity.capacity);
  const meterHtml = meter
    ? `<meter class="seats-meter" min="0" max="${meter.max}" low="${meter.low}" high="${meter.high}" optimum="0"
        value="${meter.value}" aria-label="Vagas preenchidas: ${meter.value} de ${meter.max}">${meter.value} de ${meter.max}</meter>`
    : '';

  return `
    <article class="card catalog-card ${categoryClass(activity.category.name)} is-${state}">
      <div class="catalog-card-top">
        <div class="badges">
          <span class="badge badge-cat">${escapeHtml(activity.category.name)}</span>
          <span class="badge">${escapeHtml(formatActivityType(activity.type))}</span>
          ${seatsBadge}
        </div>
        ${dateHtml}
      </div>
      <h3>${escapeHtml(activity.title)}</h3>
      ${stampHtml}
      <ul class="meta">
        <li><strong>Data:</strong> ${escapeHtml(formatDateRange(activity.startDate, activity.endDate))}</li>
        <li><strong>Horário:</strong> ${escapeHtml(formatSchedules(activity.schedules))}</li>
        ${optional}
        <li><strong>Vagas:</strong> ${escapeHtml(formatSeats(activity.seatsAvailable, activity.capacity))}</li>
      </ul>
      ${meterHtml}
      <div class="actions">
        <a class="btn${state === 'open' ? '' : ' btn-secondary'}" href="/atividade.html?id=${encodeURIComponent(activity.id)}">${state === 'open' ? 'Ver detalhes e inscrever-se' : 'Ver detalhes'}</a>
      </div>
    </article>`;
}

function render(activities) {
  emptyEl.classList.toggle('hidden', activities.length > 0);
  countEl.textContent = activities.length === 0 ? ''
    : `${activities.length} ${activities.length === 1 ? 'atividade encontrada' : 'atividades encontradas'}`;
  gridEl.innerHTML = activities.map(renderCard).join('');
}

async function loadActivities() {
  const request = ++latestRequest;
  const params = new URLSearchParams();
  for (const [key, value] of [['q', qInput.value.trim()], ['category', categorySelect.value], ['type', typeSelect.value]]) {
    if (value) params.set(key, value);
  }
  try {
    const activities = await api(`/api/activities${params.size ? `?${params}` : ''}`);
    if (request !== latestRequest) return;
    showAlert(alertEl, '');
    render(activities);
  } catch (err) {
    if (request !== latestRequest) return;
    render([]);
    emptyEl.classList.add('hidden');
    showAlert(alertEl, err.message);
  }
}

filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  loadActivities();
});
qInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(loadActivities, 250);
});
categorySelect.addEventListener('change', loadActivities);
typeSelect.addEventListener('change', loadActivities);
document.getElementById('clear-filters').addEventListener('click', () => {
  filterForm.reset();
  loadActivities();
});

// "No varal": up to 6 featured activities, always from the unfiltered list (hidden with fewer than 2).
async function loadCordelLine() {
  const items = pickVaralItems(await api('/api/activities'));
  if (items.length) mountCordelLine(document.getElementById('cordel-line'), items);
}

try {
  await loadCategories();
} catch (err) {
  showAlert(alertEl, err.message);
}
loadCordelLine().catch((err) => showAlert(alertEl, err.message));
await loadActivities();
