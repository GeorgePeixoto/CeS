// Instrutores (/admin/instrutores.html): list, create, edit and activate/deactivate.
// The API's PUT replaces the whole record and requires `active`; new instructors start
// active, so the "Ativo" checkbox only shows while editing.
import { requireAdminPage } from './admin-guard.js';
import { api, clearFieldErrors, escapeHtml, handleFormError, showAlert } from './api.js';
import { formatPhone } from './format.js';

await requireAdminPage();

const alertEl = document.getElementById('instructors-alert');
const form = document.getElementById('instructor-form');
const formTitleEl = document.getElementById('instructor-form-title');
const submitBtn = document.getElementById('instructor-submit');
const cancelEditBtn = document.getElementById('instructor-cancel-edit');
const activeField = document.getElementById('active-field');
const tbody = document.getElementById('instructors-tbody');
const tableWrap = document.getElementById('instructors-table-wrap');
const emptyEl = document.getElementById('instructors-empty');

let instructors = [];

function resetForm() {
  form.reset();
  form.elements.id.value = '';
  clearFieldErrors(form);
  activeField.classList.add('hidden');
  formTitleEl.textContent = 'Novo instrutor';
  submitBtn.textContent = 'Salvar instrutor';
  cancelEditBtn.classList.add('hidden');
}

function startEdit(instructor) {
  clearFieldErrors(form);
  showAlert(alertEl, '');
  const el = form.elements;
  el.id.value = String(instructor.id);
  el.name.value = instructor.name;
  el.phone.value = formatPhone(instructor.phone);
  el.email.value = instructor.email ?? '';
  el.bio.value = instructor.bio ?? '';
  el.active.checked = instructor.active;
  activeField.classList.remove('hidden');
  formTitleEl.textContent = `Editar: ${instructor.name}`;
  submitBtn.textContent = 'Salvar alterações';
  cancelEditBtn.classList.remove('hidden');
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function render() {
  tableWrap.classList.toggle('hidden', instructors.length === 0);
  emptyEl.classList.toggle('hidden', instructors.length > 0);
  tbody.innerHTML = instructors.map((i) => {
    const contacts = [formatPhone(i.phone), i.email].filter(Boolean).join(' · ');
    return `
      <tr>
        <td>
          <strong>${escapeHtml(i.name)}</strong>
          ${i.bio ? `<div class="muted small">${escapeHtml(i.bio)}</div>` : ''}
        </td>
        <td>${contacts ? escapeHtml(contacts) : '<span class="muted">—</span>'}</td>
        <td>${i.active ? '<span class="badge badge-success">Ativo</span>' : '<span class="badge badge-danger">Inativo</span>'}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-small" data-action="edit" data-id="${i.id}">Editar</button>
            <button type="button" class="btn ${i.active ? 'btn-danger' : 'btn-secondary'} btn-small" data-action="toggle" data-id="${i.id}">${i.active ? 'Desativar' : 'Ativar'}</button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

async function load() {
  instructors = await api('/api/admin/instructors');
  render();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  showAlert(alertEl, '');
  const el = form.elements;
  const id = el.id.value;
  const body = { name: el.name.value, phone: el.phone.value, email: el.email.value, bio: el.bio.value };
  submitBtn.disabled = true;
  try {
    if (id) await api(`/api/admin/instructors/${encodeURIComponent(id)}`, { method: 'PUT', body: { ...body, active: el.active.checked } });
    else await api('/api/admin/instructors', { method: 'POST', body });
    resetForm();
    await load();
    showAlert(alertEl, id ? 'Instrutor atualizado.' : 'Instrutor cadastrado.', 'success');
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

tbody.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  const instructor = button && instructors.find((i) => i.id === Number(button.dataset.id));
  if (!instructor) return;
  if (button.dataset.action === 'edit') {
    startEdit(instructor);
    return;
  }

  const active = !instructor.active;
  if (!active && !window.confirm(`Desativar "${instructor.name}"? Ele(a) não poderá ser escolhido(a) em novas atividades.`)) return;
  button.disabled = true;
  showAlert(alertEl, '');
  try {
    const { name, bio, phone, email } = instructor;
    await api(`/api/admin/instructors/${instructor.id}`, { method: 'PUT', body: { name, bio, phone, email, active } });
    if (form.elements.id.value === String(instructor.id)) form.elements.active.checked = active;
    await load();
    showAlert(alertEl, active ? 'Instrutor ativado.' : 'Instrutor desativado.', 'success');
  } catch (err) {
    showAlert(alertEl, err.message);
    button.disabled = false;
  }
});

try {
  await load();
} catch (err) {
  showAlert(alertEl, err.message);
}
