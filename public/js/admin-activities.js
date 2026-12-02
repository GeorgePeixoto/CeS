// Atividades (/admin/atividades.html): list, create/edit with weekly schedules, status
// changes and the categories block. Business rules live in the API; this page only
// mirrors them (e.g. a cancelled activity shows no actions, because the API refuses them).
import { requireAdminPage } from './admin-guard.js';
import { api, clearFieldErrors, escapeHtml, handleFormError, showAlert } from './api.js';
import { WEEKDAYS, formatActivityType, formatDateRange, formatSchedules } from './format.js';

await requireAdminPage();

const alertEl = document.getElementById('activities-alert');
const form = document.getElementById('activity-form');
const formTitleEl = document.getElementById('activity-form-title');
const submitBtn = document.getElementById('activity-submit');
const cancelEditBtn = document.getElementById('activity-cancel-edit');
const categorySelect = document.getElementById('activity-category');
const instructorSelect = document.getElementById('activity-instructor');
const schedulesListEl = document.getElementById('schedules-list');
const tbody = document.getElementById('activities-tbody');
const tableWrap = document.getElementById('activities-table-wrap');
const emptyEl = document.getElementById('activities-empty');

const categoriesAlertEl = document.getElementById('categories-alert');
const categoryForm = document.getElementById('category-form');
const categorySubmitBtn = document.getElementById('category-submit');
const categoryCancelEditBtn = document.getElementById('category-cancel-edit');
const categoriesListEl = document.getElementById('categories-list');

const DEFAULT_SCHEDULE = { weekday: 1, startTime: '14:00', endTime: '16:00' };
const STATUS_BADGES = {
  draft: '<span class="badge badge-warning">Rascunho</span>',
  published: '<span class="badge badge-success">Publicada</span>',
  cancelled: '<span class="badge badge-danger">Cancelada</span>',
};
const STATUS_MESSAGES = {
  published: 'Atividade publicada na programação.',
  draft: 'A atividade voltou para rascunho e saiu da programação.',
  cancelled: 'Atividade cancelada.',
};

let categories = [];
let instructors = [];
let activities = [];

// ---- Schedules (dynamic rows). Input names follow the API error keys: schedules.N.field.

function reindexScheduleRows() {
  const rows = [...schedulesListEl.querySelectorAll('.schedule-row')];
  rows.forEach((row, index) => {
    for (const input of row.querySelectorAll('[data-field]')) input.name = `schedules.${index}.${input.dataset.field}`;
    row.querySelector('[data-remove-schedule]').disabled = rows.length <= 1;
  });
}

function addScheduleRow({ weekday, startTime, endTime } = DEFAULT_SCHEDULE) {
  const row = document.createElement('div');
  row.className = 'schedule-row';
  const options = WEEKDAYS.map((label, value) => `<option value="${value}"${value === Number(weekday) ? ' selected' : ''}>${label}</option>`).join('');
  row.innerHTML = `
    <div class="field schedule-weekday">
      <select data-field="weekday" aria-label="Dia da semana">${options}</select>
    </div>
    <div class="field schedule-start">
      <input data-field="startTime" type="time" value="${escapeHtml(startTime)}" aria-label="Início">
    </div>
    <div class="field schedule-end">
      <input data-field="endTime" type="time" value="${escapeHtml(endTime)}" aria-label="Fim">
    </div>
    <button type="button" class="btn btn-secondary btn-small" data-remove-schedule>Remover</button>`;
  schedulesListEl.append(row);
  reindexScheduleRows();
}

function setScheduleRows(schedules) {
  schedulesListEl.replaceChildren();
  for (const schedule of schedules.length ? schedules : [DEFAULT_SCHEDULE]) addScheduleRow(schedule);
}

function collectSchedules() {
  return [...schedulesListEl.querySelectorAll('.schedule-row')].map((row) => ({
    weekday: Number(row.querySelector('[data-field="weekday"]').value),
    startTime: row.querySelector('[data-field="startTime"]').value,
    endTime: row.querySelector('[data-field="endTime"]').value,
  }));
}

// ---- Selects. An inactive instructor can only stay on the activity that already had them.

function fillSelects(currentInstructorId = null) {
  const keepCategory = categorySelect.value;
  categorySelect.replaceChildren(new Option('Selecione uma categoria', ''));
  for (const c of categories) categorySelect.add(new Option(c.name, String(c.id)));
  categorySelect.value = keepCategory;

  instructorSelect.replaceChildren(new Option('Sem instrutor definido', ''));
  for (const i of instructors) {
    const option = new Option(i.active ? i.name : `${i.name} (inativo)`, String(i.id));
    option.disabled = !i.active && i.id !== currentInstructorId;
    instructorSelect.add(option);
  }
}

// ---- Activity form

function resetForm() {
  form.reset();
  form.elements.id.value = '';
  clearFieldErrors(form);
  fillSelects();
  setScheduleRows([]);
  formTitleEl.textContent = 'Nova atividade';
  submitBtn.textContent = 'Salvar rascunho';
  cancelEditBtn.classList.add('hidden');
}

function startEdit(activity) {
  clearFieldErrors(form);
  showAlert(alertEl, '');
  fillSelects(activity.instructor?.id ?? null);
  const values = {
    id: activity.id,
    title: activity.title,
    type: activity.type,
    categoryId: activity.category.id,
    instructorId: activity.instructor?.id,
    location: activity.location,
    startDate: activity.startDate,
    endDate: activity.endDate,
    capacity: activity.capacity,
    minAge: activity.minAge,
    description: activity.description,
  };
  for (const [name, value] of Object.entries(values)) form.elements[name].value = value ?? '';
  setScheduleRows(activity.schedules);
  formTitleEl.textContent = `Editar: ${activity.title}`;
  submitBtn.textContent = 'Salvar alterações';
  cancelEditBtn.classList.remove('hidden');
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  showAlert(alertEl, '');
  const el = form.elements;
  const id = el.id.value;
  const body = {
    title: el.title.value,
    type: el.type.value,
    categoryId: el.categoryId.value,
    instructorId: el.instructorId.value || null,
    location: el.location.value,
    startDate: el.startDate.value,
    endDate: el.endDate.value,
    capacity: el.capacity.value,
    minAge: el.minAge.value || null,
    description: el.description.value,
    schedules: collectSchedules(),
  };
  submitBtn.disabled = true;
  try {
    if (id) await api(`/api/admin/activities/${encodeURIComponent(id)}`, { method: 'PUT', body });
    else await api('/api/admin/activities', { method: 'POST', body });
    resetForm();
    await loadAll();
    showAlert(alertEl, id ? 'Atividade atualizada.' : 'Atividade salva como rascunho.', 'success');
  } catch (err) {
    handleFormError(form, alertEl, err);
  } finally {
    submitBtn.disabled = false;
  }
});

cancelEditBtn.addEventListener('click', () => {
  resetForm();
  showAlert(alertEl, '');
});
document.getElementById('add-schedule').addEventListener('click', () => addScheduleRow());
schedulesListEl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-remove-schedule]');
  if (!button || schedulesListEl.children.length <= 1) return;
  button.closest('.schedule-row').remove();
  reindexScheduleRows();
});

// ---- Activities table

function actionsFor(activity) {
  const button = (action, label, style = 'btn-secondary') =>
    `<button type="button" class="btn ${style} btn-small" data-action="${action}" data-id="${activity.id}">${label}</button>`;
  if (activity.status === 'cancelled') return '<span class="muted">—</span>';
  return [
    button('edit', 'Editar'),
    activity.status === 'draft' ? button('published', 'Publicar', '') : button('draft', 'Voltar a rascunho'),
    button('cancelled', 'Cancelar', 'btn-danger'),
  ].join('');
}

function renderActivities() {
  tableWrap.classList.toggle('hidden', activities.length === 0);
  emptyEl.classList.toggle('hidden', activities.length > 0);
  tbody.innerHTML = activities.map((a) => `
    <tr>
      <td>
        <strong>${escapeHtml(a.title)}</strong>
        <div class="muted small">${escapeHtml([formatActivityType(a.type), a.category.name, a.instructor?.name].filter(Boolean).join(' · '))}</div>
      </td>
      <td>
        <div>${escapeHtml(formatDateRange(a.startDate, a.endDate))}</div>
        <div class="muted small">${escapeHtml(formatSchedules(a.schedules))}</div>
      </td>
      <td class="num">${escapeHtml(a.seatsAvailable)} / ${escapeHtml(a.capacity)}</td>
      <td>${STATUS_BADGES[a.status] ?? escapeHtml(a.status)}</td>
      <td><div class="row-actions">${actionsFor(a)}</div></td>
    </tr>`).join('');
}

async function changeStatus(activity, status, button) {
  if (status === 'cancelled' && !window.confirm(
    `Cancelar a atividade "${activity.title}"? Ela sai da programação e não poderá mais ser editada.`,
  )) return;
  button.disabled = true;
  showAlert(alertEl, '');
  try {
    await api(`/api/admin/activities/${activity.id}/status`, { method: 'POST', body: { status } });
    if (form.elements.id.value === String(activity.id) && status === 'cancelled') resetForm();
    await loadAll();
    showAlert(alertEl, STATUS_MESSAGES[status], 'success');
  } catch (err) {
    showAlert(alertEl, err.message);
    button.disabled = false;
  }
}

tbody.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  const activity = button && activities.find((a) => a.id === Number(button.dataset.id));
  if (!activity) return;
  if (button.dataset.action === 'edit') startEdit(activity);
  else changeStatus(activity, button.dataset.action, button);
});

// ---- Categories

function renderCategories() {
  categoriesListEl.innerHTML = categories.length === 0
    ? '<span class="muted">Nenhuma categoria cadastrada.</span>'
    : categories.map((c) => `
      <span class="badge chip">
        <span>${escapeHtml(c.name)}</span>
        <button type="button" class="link" data-edit-category="${c.id}" aria-label="Renomear ${escapeHtml(c.name)}">renomear</button>
      </span>`).join('');
}

function resetCategoryForm() {
  categoryForm.reset();
  categoryForm.elements.id.value = '';
  clearFieldErrors(categoryForm);
  categorySubmitBtn.textContent = 'Adicionar';
  categoryCancelEditBtn.classList.add('hidden');
}

categoryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(categoryForm);
  showAlert(categoriesAlertEl, '');
  const id = categoryForm.elements.id.value;
  const body = { name: categoryForm.elements.name.value };
  categorySubmitBtn.disabled = true;
  try {
    if (id) await api(`/api/admin/categories/${encodeURIComponent(id)}`, { method: 'PUT', body });
    else await api('/api/admin/categories', { method: 'POST', body });
    resetCategoryForm();
    await loadAll();
    showAlert(categoriesAlertEl, id ? 'Categoria renomeada.' : 'Categoria criada.', 'success');
  } catch (err) {
    handleFormError(categoryForm, categoriesAlertEl, err);
  } finally {
    categorySubmitBtn.disabled = false;
  }
});

categoriesListEl.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-edit-category]');
  const category = button && categories.find((c) => c.id === Number(button.dataset.editCategory));
  if (!category) return;
  clearFieldErrors(categoryForm);
  showAlert(categoriesAlertEl, '');
  categoryForm.elements.id.value = String(category.id);
  categoryForm.elements.name.value = category.name;
  categorySubmitBtn.textContent = 'Salvar';
  categoryCancelEditBtn.classList.remove('hidden');
  categoryForm.elements.name.focus();
});
categoryCancelEditBtn.addEventListener('click', () => {
  resetCategoryForm();
  showAlert(categoriesAlertEl, '');
});

// ---- Load

async function loadAll() {
  [categories, instructors, activities] = await Promise.all([
    api('/api/admin/categories'),
    api('/api/admin/instructors'),
    api('/api/admin/activities'),
  ]);
  const editingId = form.elements.id.value;
  const editing = editingId && activities.find((a) => String(a.id) === editingId);
  const keepInstructor = instructorSelect.value;
  fillSelects(editing?.instructor?.id ?? null);
  instructorSelect.value = keepInstructor;
  renderActivities();
  renderCategories();
}

setScheduleRows([]);
try {
  await loadAll();
} catch (err) {
  showAlert(alertEl, err.message);
}
