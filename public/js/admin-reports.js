// Relatórios (/admin/relatorios.html): totals, sortable table and two Chart.js charts.
// Chart.js comes from the CDN (exact file + SRI). If it does not load, the page keeps the
// totals and the table and shows "Gráficos indisponíveis".
import { requireAdminPage } from './admin-guard.js';
import { api, escapeHtml, showAlert } from './api.js';
import { formatDateBR } from './format.js';

await requireAdminPage();

const alertEl = document.getElementById('reports-alert');
const filterForm = document.getElementById('filter-form');
const categorySelect = document.getElementById('filter-category');
const chartsEl = document.getElementById('charts');
const chartsUnavailableEl = document.getElementById('charts-unavailable');
const tableWrap = document.getElementById('report-table-wrap');
const tbody = document.getElementById('report-tbody');
const emptyEl = document.getElementById('report-empty');
const sortButtons = [...document.querySelectorAll('button[data-sort]')];

const TEXT_KEYS = new Set(['title', 'category', 'startDate']);
const narrow = window.matchMedia('(max-width: 639px)');
const pct = (value) => (value === null ? '—' : `${value}%`);
const shortLabel = (text) => (text.length > 22 ? `${text.slice(0, 21)}…` : text);

let rows = [];
let sort = { key: 'startDate', dir: 'asc' };
let charts = [];
let latestRequest = 0;

function renderTotals(totals) {
  document.getElementById('total-activities').textContent = totals.activities;
  document.getElementById('total-enrollments').textContent = totals.enrollments;
  document.getElementById('total-participants').textContent = totals.participants;
  document.getElementById('total-occupancy').textContent = pct(totals.avgOccupancy);
  document.getElementById('total-attendance').textContent = pct(totals.avgAttendance);
}

/** Text columns sort with pt-BR rules; null percentages always go last. */
function compare(a, b) {
  const x = a[sort.key];
  const y = b[sort.key];
  if (x === null || y === null) return x === y ? 0 : (x === null ? 1 : -1);
  const order = TEXT_KEYS.has(sort.key) ? String(x).localeCompare(String(y), 'pt-BR') : x - y;
  return (sort.dir === 'asc' ? order : -order) || a.id - b.id;
}

function renderTable() {
  tableWrap.classList.toggle('hidden', rows.length === 0);
  emptyEl.classList.toggle('hidden', rows.length > 0);
  for (const button of sortButtons) {
    const th = button.closest('th');
    if (button.dataset.sort === sort.key) th.setAttribute('aria-sort', sort.dir === 'asc' ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
  }
  tbody.innerHTML = [...rows].sort(compare).map((r) => `
    <tr>
      <td>${escapeHtml(r.title)}${r.status === 'cancelled' ? ' <span class="badge badge-danger">Cancelada</span>' : ''}</td>
      <td>${escapeHtml(r.category)}</td>
      <td class="nowrap">${escapeHtml(formatDateBR(r.startDate))}</td>
      <td class="num">${r.capacity}</td>
      <td class="num">${r.enrolled}</td>
      <td class="num">${r.confirmed}</td>
      <td class="num">${pct(r.occupancy)}</td>
      <td class="num">${pct(r.attendanceRate)}</td>
    </tr>`).join('');
}

function renderCharts() {
  for (const chart of charts) chart.destroy();
  charts = [];
  const Chart = window.Chart;
  chartsUnavailableEl.classList.toggle('hidden', Boolean(Chart));
  chartsEl.classList.toggle('hidden', !Chart || rows.length === 0);
  if (!Chart || rows.length === 0) return;

  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  // Charts follow the site palette and fonts (terracota, anil, caatinga; ink outlines like a print).
  Chart.defaults.font.family = color('--font');
  Chart.defaults.color = color('--color-muted');
  Chart.defaults.borderColor = color('--color-track');
  const ink = color('--color-ink');
  const horizontal = narrow.matches; // decision P: horizontal bars on phones
  const valueAxis = horizontal ? 'x' : 'y';
  const labels = rows.map((r) => shortLabel(r.title));
  const base = {
    indexAxis: horizontal ? 'y' : 'x',
    responsive: true,
    maintainAspectRatio: false,
    plugins: { tooltip: { callbacks: { title: (items) => rows[items[0].dataIndex].title } } },
  };

  charts.push(new Chart(document.getElementById('chart-occupancy'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Inscritos ativos', data: rows.map((r) => r.enrolled), backgroundColor: color('--color-primary'), borderColor: ink, borderWidth: 1 },
        { label: 'Vagas', data: rows.map((r) => r.capacity), backgroundColor: color('--color-anil'), borderColor: ink, borderWidth: 1 },
      ],
    },
    options: { ...base, scales: { [valueAxis]: { beginAtZero: true, ticks: { precision: 0 } } } },
  }));
  charts.push(new Chart(document.getElementById('chart-attendance'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: 'Frequência (%)', data: rows.map((r) => r.attendanceRate), backgroundColor: color('--color-caatinga'), borderColor: ink, borderWidth: 1 }],
    },
    options: {
      ...base,
      plugins: { ...base.plugins, legend: { display: false } },
      scales: { [valueAxis]: { beginAtZero: true, max: 100, ticks: { callback: (v) => `${v}%` } } },
    },
  }));
}

async function load() {
  const request = ++latestRequest;
  const params = new URLSearchParams();
  for (const name of ['from', 'to', 'category']) {
    const value = filterForm.elements[name].value;
    if (value) params.set(name, value);
  }
  showAlert(alertEl, '');
  const data = await api(`/api/admin/reports/summary${params.size ? `?${params}` : ''}`);
  if (request !== latestRequest) return;
  rows = data.byActivity;
  renderTotals(data.totals);
  renderTable();
  renderCharts();
}

const report = (err) => {
  if (err.fields) {
    showAlert(alertEl, Object.values(err.fields).join(' '));
  } else {
    showAlert(alertEl, err.message);
  }
};

filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  load().catch(report);
});
document.getElementById('filter-clear').addEventListener('click', () => {
  filterForm.reset();
  load().catch(report);
});
for (const button of sortButtons) {
  button.addEventListener('click', () => {
    const { sort: key } = button.dataset;
    sort = sort.key === key
      ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: TEXT_KEYS.has(key) ? 'asc' : 'desc' };
    renderTable();
  });
}
narrow.addEventListener('change', renderCharts);

try {
  for (const c of await api('/api/admin/categories')) categorySelect.add(new Option(c.name, String(c.id)));
  await load();
} catch (err) {
  report(err);
}
