import { api, showAlert, handleFormError, clearFieldErrors } from './api.js';
import { safeNextPath } from './admin-guard.js';

const form = document.getElementById('login-form');
const alertBox = document.getElementById('alert');
const submit = form.querySelector('button[type="submit"]');
const next = safeNextPath(new URLSearchParams(location.search).get('next'));

// Already logged in? Go straight to the destination.
api('/api/admin/me').then(() => location.replace(next)).catch(() => {});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  showAlert(alertBox, '');
  submit.disabled = true;
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: { email: form.email.value, password: form.password.value },
    });
    location.replace(next);
  } catch (err) {
    handleFormError(form, alertBox, err);
    form.password.value = '';
    form.password.focus();
  } finally {
    submit.disabled = false;
  }
});
