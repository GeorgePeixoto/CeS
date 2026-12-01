// Shared by every /admin page: checks the session, renders the admin header and
// redirects to the login page when the API answers 401. The real protection is the
// API (/api/admin/* requires a session); this only keeps the UI consistent.
import { api, escapeHtml } from './api.js';

const DASHBOARD = '/admin/';
const LOGIN = '/admin/login.html';

export const ADMIN_NAV = [
  { href: '/admin/', label: 'Painel' },
  { href: '/admin/atividades.html', label: 'Atividades' },
  { href: '/admin/instrutores.html', label: 'Instrutores' },
  { href: '/admin/inscricoes.html', label: 'Inscrições' },
  { href: '/admin/participantes.html', label: 'Participantes' },
  { href: '/admin/presenca.html', label: 'Presença' },
  { href: '/admin/relatorios.html', label: 'Relatórios' },
];

/** Only same-site /admin/ paths are allowed as post-login destinations. */
export function safeNextPath(next) {
  if (typeof next !== 'string' || !next.startsWith('/admin/')) return DASHBOARD;
  if (next.includes('..') || next.includes('\\') || next.startsWith(LOGIN)) return DASHBOARD;
  return next;
}

function renderHeader(user) {
  const here = location.pathname;
  const links = ADMIN_NAV.map(({ href, label }) => {
    const current = here === href || (href === DASHBOARD && here === '/admin/index.html');
    return `<a href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');

  const header = document.getElementById('admin-header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="container">
      <a class="brand" href="/admin/">Núcleo Marcus Jussier<small>Área da equipe</small></a>
      <nav class="site-nav" aria-label="Administração">
        ${links}
        <span class="muted-on-primary">${escapeHtml(user.name)}</span>
        <button type="button" class="link" id="logout">Sair</button>
      </nav>
    </div>`;

  header.querySelector('#logout').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST' }); } finally { location.replace(LOGIN); }
  });
}

/** Call at the top of every admin page script. Resolves with the logged-in user. */
export async function requireAdminPage() {
  try {
    const user = await api('/api/admin/me');
    renderHeader(user);
    document.body.dataset.auth = 'ok';
    return user;
  } catch (err) {
    if (err.status === 401) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.replace(`${LOGIN}?next=${next}`);
      return new Promise(() => {}); // page is navigating away; never resolve
    }
    throw err;
  }
}
