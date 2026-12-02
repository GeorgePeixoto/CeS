// Credential badge ("crachá de credenciamento") shown after a pre-enrollment and in the lookup result.
// Front: participant, activity, status and a decorative barcode; back: the real access data
// (protocol, place, dates). Pure helpers at the top (tested in Node); renderBadge() wires the DOM.
// CSP: markup uses classes only (bar widths are classes too), never a style attribute.
import { escapeHtml } from './api.js';
import { categoryClass } from './format.js';

const CONNECTORS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const firstLetter = (word) => word.match(/\p{L}/u)?.[0] ?? '';

/** 'Maria da Silva' → 'MS'; '  Ítalo   Ávila ' → 'ÍÁ'; one name → one letter; nothing usable → '?'. */
export function initials(name) {
  if (typeof name !== 'string') return '?';
  const words = name.normalize('NFC').trim().split(/\s+/).filter((w) => firstLetter(w));
  if (!words.length) return '?';
  const last = words.slice(1).reverse().find((w) => !CONNECTORS.has(w.toLocaleLowerCase('pt-BR')));
  return [words[0], last].filter(Boolean).map(firstLetter).join('').toLocaleUpperCase('pt-BR');
}

// FNV-1a hash seeding a small PRNG (mulberry32): same protocol → same bars, no randomness.
function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}
function prng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BARCODE_LENGTH = 47;
const GUARD = [{ kind: 'bar', width: 1 }, { kind: 'gap', width: 1 }, { kind: 'bar', width: 1 }];

/** Decorative barcode: 47 alternating bars/gaps of width 1..3, guard bars at both ends. Not scannable. */
export function barcodeBars(protocol) {
  const random = prng(hash(String(protocol ?? '').trim().toUpperCase()));
  const middle = [];
  for (let i = GUARD.length; i < BARCODE_LENGTH - GUARD.length; i += 1) {
    middle.push({ kind: i % 2 === 0 ? 'bar' : 'gap', width: 1 + Math.floor(random() * 3) });
  }
  return [...GUARD, ...middle, ...GUARD.map((b) => ({ ...b }))];
}

const STATUS = {
  pending: ['status-pending', 'Aguardando confirmação'],
  confirmed: ['status-confirmed', 'Confirmada'],
  cancelled: ['status-cancelled', 'Cancelada'],
};

/**
 * Badge markup. `details` are the place / period / times lines for the back (empty ones are left out).
 * The flip control is a <button> holding only <span>s: no nested buttons or links.
 */
export function badgeHtml({ name, title, category, status, protocol, details = [] }) {
  const [statusClass, statusLabel] = STATUS[status] ?? STATUS.pending;
  const bars = barcodeBars(protocol)
    .map((b) => `<span class="bc bc-${b.kind} bc-w${b.width}"></span>`).join('');
  const lines = details.filter(Boolean)
    .map((line) => `<span class="credential-detail">${escapeHtml(line)}</span>`).join('');
  return `
    <div class="credential-wrap ${categoryClass(category)}">
      <div class="credential-swing">
        <span class="credential-lanyard" aria-hidden="true"><span class="credential-clip"></span></span>
        <button type="button" class="credential" aria-pressed="false" data-flipped="0">
          <span class="credential-inner">
            <span class="credential-face credential-front">
              <span class="credential-slot" aria-hidden="true"></span>
              <span class="credential-band">Credenciamento</span>
              <span class="credential-medal" aria-hidden="true">${escapeHtml(initials(name))}</span>
              <span class="credential-name">${escapeHtml(name)}</span>
              <span class="credential-activity">${escapeHtml(title)}</span>
              <span class="status-stamp ${statusClass}">${statusLabel}</span>
              <span class="credential-barcode" aria-hidden="true">${bars}</span>
            </span>
            <span class="credential-face credential-back" aria-hidden="true">
              <span class="credential-mark">Núcleo</span>
              <span class="credential-label">Protocolo</span>
              <span class="credential-protocol">${escapeHtml(protocol)}</span>
              ${lines}
              <span class="credential-note">Apresente este protocolo na recepção do Núcleo.</span>
            </span>
          </span>
        </button>
      </div>
      <p class="credential-hint" aria-live="polite">Clique no crachá para ver o verso</p>
    </div>`;
}

/** Puts the badge in `container` and wires the flip (click, Enter and Space come with <button>). */
export function renderBadge(container, data) {
  container.innerHTML = badgeHtml(data);
  const button = container.querySelector('.credential');
  const front = container.querySelector('.credential-front');
  const back = container.querySelector('.credential-back');
  const hint = container.querySelector('.credential-hint');
  button.addEventListener('click', () => {
    const flipped = button.dataset.flipped !== '1';
    button.dataset.flipped = flipped ? '1' : '0';
    button.setAttribute('aria-pressed', String(flipped));
    // Only the face being shown is read by screen readers (it also names the button).
    front.setAttribute('aria-hidden', String(flipped));
    back.setAttribute('aria-hidden', String(!flipped));
    hint.textContent = flipped ? 'Clique para voltar à frente' : 'Clique no crachá para ver o verso';
  });
}
