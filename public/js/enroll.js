// Pre-enrollment form on /atividade.html. The guardian block follows the birth date
// (age in Fortaleza); the server repeats every check and has the final word.
import { api, clearFieldErrors, handleFormError, showAlert } from './api.js';
import { setupCopyButton } from './clipboard.js';
import { renderBadge } from './credential-badge.js';
import { enrollmentState, formatDateRange, formatSchedules, isMinor } from './format.js';

const section = document.getElementById('enroll-section');
const form = document.getElementById('enroll-form');
const fieldset = document.getElementById('enroll-fieldset');
const soldOutEl = document.getElementById('enroll-soldout');
const endedEl = document.getElementById('enroll-ended');
const alertEl = document.getElementById('enroll-alert');
const guardianFields = document.getElementById('guardian-fields');
const consentLabel = document.getElementById('enroll-consent-label');
const submitBtn = document.getElementById('enroll-submit');
const successEl = document.getElementById('enroll-success');

const CONSENT_SELF = 'Concordo com o uso dos meus dados para a organização das atividades do Núcleo.';
const CONSENT_GUARDIAN = 'Sou o responsável legal e concordo com o uso dos dados do participante para a organização das atividades do Núcleo.';

function syncGuardian() {
  const minor = isMinor(form.elements.birthDate.value);
  guardianFields.classList.toggle('hidden', !minor);
  consentLabel.textContent = minor ? CONSENT_GUARDIAN : CONSENT_SELF;
}

/** Shows the form for `activity`; `onEnrolled()` refreshes the seat count on the page. */
export function setupEnrollForm(activity, onEnrolled) {
  section.classList.remove('hidden');
  // The form is disabled up front for sold-out and ended activities; the server checks again on submit.
  const state = enrollmentState(activity);
  soldOutEl.classList.toggle('hidden', state !== 'sold-out');
  endedEl.classList.toggle('hidden', state !== 'ended');
  fieldset.disabled = state !== 'open';
  setupCopyButton(document.getElementById('enroll-copy'), document.getElementById('enroll-protocol'),
    document.getElementById('enroll-copy-status'));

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
      consent: el.consent.checked,
    };
    submitBtn.disabled = true;
    try {
      const result = await api(`/api/activities/${encodeURIComponent(activity.id)}/enrollments`, { method: 'POST', body });
      form.classList.add('hidden');
      soldOutEl.classList.add('hidden');
      document.getElementById('enroll-protocol').textContent = result.protocol;
      renderBadge(document.getElementById('enroll-badge'), {
        name: body.name.trim(),
        title: activity.title,
        category: activity.category.name,
        status: 'pending',
        protocol: result.protocol,
        details: [activity.location, formatDateRange(activity.startDate, activity.endDate), formatSchedules(activity.schedules)],
      });
      // Only the protocol goes in the link: the phone stays out of URLs and browser history.
      document.getElementById('enroll-lookup-link').href = `/consulta.html?protocol=${encodeURIComponent(result.protocol)}`;
      successEl.classList.remove('hidden');
      successEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      onEnrolled();
    } catch (err) {
      if (err.code === 'NO_SEATS') {
        fieldset.disabled = true;
        soldOutEl.classList.remove('hidden');
        onEnrolled();
      }
      handleFormError(form, alertEl, err);
    } finally {
      submitBtn.disabled = false;
    }
  });
}
