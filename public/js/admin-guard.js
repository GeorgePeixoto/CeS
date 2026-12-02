// Shared by every /admin page: checks the session, renders the admin header and
// redirects to the login page when the API answers 401. The real protection is the
// API (/api/admin/* requires a session); this only keeps the UI consistent.
import { api, escapeHtml } from './api.js';
import { icon } from './admin-icons.js';

const DASHBOARD = '/admin/';
const LOGIN = '/admin/login.html';

export const ADMIN_NAV = [
  { href: '/admin/', label: 'Painel', icon: 'dashboard' },
  { href: '/admin/atividades.html', label: 'Atividades', icon: 'activities' },
  { href: '/admin/instrutores.html', label: 'Instrutores', icon: 'instructors' },
  { href: '/admin/inscricoes.html', label: 'Inscrições', icon: 'enrollments' },
  { href: '/admin/participantes.html', label: 'Participantes', icon: 'participants' },
  { href: '/admin/presenca.html', label: 'Presença', icon: 'attendance' },
  { href: '/admin/relatorios.html', label: 'Relatórios', icon: 'reports' },
];

/** Only same-site /admin/ paths are allowed as post-login destinations. */
export function safeNextPath(next) {
  if (typeof next !== 'string' || !next.startsWith('/admin/')) return DASHBOARD;
  if (next.includes('..') || next.includes('\\') || next.startsWith(LOGIN)) return DASHBOARD;
  return next;
}

// Fixed sidebar on desktop; on phones a compact bar whose menu opens with the button
// (Enter/Space) and closes with Esc, giving the focus back to the button.
function renderHeader(user) {
  const here = location.pathname;
  const links = ADMIN_NAV.map(({ href, label, icon: name }) => {
    const current = here === href || (href === DASHBOARD && here === '/admin/index.html');
    return `<a href="${href}"${current ? ' aria-current="page"' : ''}>${icon(name)}<span>${label}</span></a>`;
  }).join('');

  const header = document.getElementById('admin-header');
  header.className = 'admin-sidebar';
  header.innerHTML = `
    <div class="admin-sidebar-top">
      <a class="brand" href="/admin/">Núcleo Marcus Jussier<small>Área da equipe</small></a>
      <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="admin-nav">
        <span class="menu-icon-open">${icon('menu')}</span><span class="menu-icon-close">${icon('close')}</span>
        <span class="menu-toggle-label">Menu</span>
      </button>
    </div>
    <nav id="admin-nav" class="admin-nav" aria-label="Administração">${links}</nav>
    <div class="sidebar-user">
      <span class="sidebar-user-name">${escapeHtml(user.name)}</span>
      <button type="button" class="btn btn-small btn-logout" id="logout">${icon('logout')}<span>Sair</span></button>
    </div>`;

  const toggle = header.querySelector('.menu-toggle');
  const setOpen = (open) => {
    header.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('.menu-toggle-label').textContent = open ? 'Fechar' : 'Menu';
  };
  toggle.addEventListener('click', () => setOpen(!header.classList.contains('is-open')));
  header.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && header.classList.contains('is-open')) {
      setOpen(false);
      toggle.focus();
    }
  });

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
