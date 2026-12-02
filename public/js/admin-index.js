// Painel (/admin/): checks the session and greets the logged-in user.
import { requireAdminPage } from './admin-guard.js';

const user = await requireAdminPage();
document.getElementById('user-name').textContent = user.name;
