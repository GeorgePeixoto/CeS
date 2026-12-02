// Painel (/admin/): checks the session and greets the logged-in user.
import { requireAdminPage } from './admin-guard.js';
import { icon } from './admin-icons.js';

const user = await requireAdminPage();
document.getElementById('user-name').textContent = user.name;
for (const slot of document.querySelectorAll('[data-icon]')) slot.innerHTML = icon(slot.dataset.icon);
