// "Varal de Cordel": featured activities hanging from a sagging line on the home page.
// Pure physics at the top (tested in Node, no DOM); mountCordelLine() wires the DOM.
// CSP: only CSSOM writes (el.style.transform / visibility / zIndex and the --cordel-cw custom
// property) and SVG attributes; no style attribute strings, no inline styles in markup.
import { escapeHtml } from './api.js';
import {
  categoryClass, dateBlock, enrollmentState, formatActivityType, formatDateRange, formatSeats,
} from './format.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Height of the line at x: a parabola that sags `sag` px in the middle (same as the SVG quadratic curve). */
export function stringY(x, w, y0, sag) {
  const t = w > 0 ? clamp(x / w, 0, 1) : 0;
  return y0 + 4 * sag * t * (1 - t);
}

/** One step of a critically damped spring (semi-implicit Euler). Returns the new { x, v }. */
export function springStep(x, v, target, dt, k = 70) {
  const c = 2 * Math.sqrt(k);
  const nv = v + (k * (target - x) - c * v) * dt;
  return { x: x + nv * dt, v: nv };
}

/** One step of a card swinging on its peg, pushed by the line velocity (px/s). Returns { a, w }. */
export function swingStep(a, w, lineVel, dt, gain) {
  const nw = w + (-38 * a - 4.2 * w + lineVel * 0.0034 * gain) * dt;
  return { a: clamp(a + nw * dt, -0.6, 0.6), w: nw };
}

/** Gentle breeze added to a resting card's angular velocity. */
export function breeze(now, i, gain) {
  return gain ? Math.sin(now / 1300 + i * 1.7) * 0.0009 * gain : 0;
}

/** Index of the card closest to the line offset. */
export function nearestAt(off, spacing, n) {
  if (!(spacing > 0) || !(n > 0) || !Number.isFinite(off)) return 0;
  return clamp(Math.round(off / spacing), 0, n - 1);
}

export const VARAL_MAX = 6;

const PRIORITY = { open: 0, 'sold-out': 1, ended: 2 };

/** Up to 6 activities: open first, then sold out, then ended (API order kept inside each group); [] when fewer than 2. */
export function pickVaralItems(activities, today) {
  if (!Array.isArray(activities) || activities.length < 2) return [];
  return activities
    .map((activity, index) => ({ activity, index, rank: PRIORITY[enrollmentState(activity, today)] }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, VARAL_MAX)
    .map(({ activity }) => activity);
}

// ---------------------------------------------------------------- DOM

const AUTOPLAY_MS = 4500;
const Y0 = 22;            // height of the line at its ends (px)
const SAG = 42;           // sag in the middle on desktop (px)
const STAMPS = { 'sold-out': 'Esgotado', ended: 'Encerrada' };

const pad = (n) => String(n).padStart(2, '0');

function cardHtml(activity, index) {
  const state = enrollmentState(activity);
  const date = dateBlock(activity.startDate);
  const status = STAMPS[state]
    ? `<p class="card-stamp">${STAMPS[state]}</p>`
    : `<p class="cordel-seats">${escapeHtml(formatSeats(activity.seatsAvailable, activity.capacity))}</p>`;
  return `
    <article class="cordel-card ${categoryClass(activity.category.name)} is-${state}" data-index="${index}">
      <span class="cordel-peg" aria-hidden="true"></span>
      <div class="cordel-card-body">
        <div class="cordel-card-top">
          <span class="badge badge-cat">${escapeHtml(activity.category.name)}</span>
          ${date ? `<div class="date-block" aria-hidden="true"><span class="date-day">${date.day}</span><span class="date-month">${date.month}</span></div>` : ''}
        </div>
        <h3 class="cordel-card-title">${escapeHtml(activity.title)}</h3>
        <p class="cordel-card-type">${escapeHtml(formatActivityType(activity.type))}</p>
        ${status}
        <a class="cordel-link" href="/atividade.html?id=${encodeURIComponent(activity.id)}">Ver atividade<span class="sr-only">: ${escapeHtml(activity.title)}</span></a>
      </div>
    </article>`;
}

/** Hangs `activities` (already picked) on the line inside `section` and starts the physics. */
export function mountCordelLine(section, activities) {
  const n = activities.length;
  const stage = section.querySelector('.cordel-stage');
  const track = section.querySelector('.cordel-track');
  const svg = section.querySelector('.cordel-string');
  const path = section.querySelector('.cordel-string-path');
  const caption = section.querySelector('.cordel-caption');
  const captionTitle = section.querySelector('.cordel-caption-title');
  const captionText = section.querySelector('.cordel-caption-text');
  const captionLink = section.querySelector('.cordel-caption-link');
  const counter = section.querySelector('.cordel-counter-current');
  const total = section.querySelector('.cordel-counter-total');
  const pauseBtn = section.querySelector('.cordel-pause');

  track.innerHTML = activities.map(cardHtml).join('');
  const cards = [...track.querySelectorAll('.cordel-card')];
  total.textContent = pad(n);
  section.classList.remove('hidden');

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQuery.matches;
  let gain = reduced ? 0 : 1;

  let width = 0, cw = 0, spacing = 1, sag = SAG;
  let target = 0, off = 0, offV = 0, prevOff = 0;
  let active = -1;
  let dragging = false, pointer = null, suppressClick = false;
  const swing = activities.map(() => ({ a: 0, w: 0 }));

  let inView = false, raf = 0, last = 0;
  let paused = false, hovering = false, focusInside = false;
  let lastMove = performance.now();

  function measure() {
    width = stage.clientWidth;
    cw = width >= 960 ? 232 : width >= 640 ? 212 : Math.round(clamp(width * 0.62, 176, 228));
    spacing = width >= 640 ? cw + 36 : cw + 16;
    sag = Math.max(16, Math.round(SAG * Math.min(1, width / 960)));
    section.style.setProperty('--cordel-cw', `${cw}px`);
    const h = Y0 + 2 * sag + 8;
    svg.setAttribute('viewBox', `0 0 ${width} ${h}`);
    svg.setAttribute('height', String(h));
    path.setAttribute('d', `M0 ${Y0} Q ${width / 2} ${Y0 + 2 * sag} ${width} ${Y0}`);
    if (!dragging) off = target * spacing;
    prevOff = off;
  }

  function setActive(index) {
    if (index === active) return;
    active = index;
    cards.forEach((card, i) => {
      const on = i === index;
      card.classList.toggle('is-active', on);
      card.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    const a = activities[index];
    captionTitle.textContent = a.title;
    captionText.textContent = [formatDateRange(a.startDate, a.endDate), a.location].filter(Boolean).join(' · ');
    captionLink.href = `/atividade.html?id=${encodeURIComponent(a.id)}`;
    captionLink.querySelector('.sr-only').textContent = `: ${a.title}`;
    counter.textContent = pad(index + 1);
    caption.classList.remove('is-changing');
    void caption.offsetWidth; // restart the CSS animation
    caption.classList.add('is-changing');
  }

  function goTo(index) {
    target = ((index % n) + n) % n;
    lastMove = performance.now();
    if (reduced) off = target * spacing;
    kick();
  }

  function render(now, dt) {
    const lineVel = dragging ? (off - prevOff) / dt : offV;
    prevOff = off;
    const resting = !dragging && Math.abs(offV) < 5;
    cards.forEach((card, i) => {
      const s = swing[i];
      const next = swingStep(s.a, s.w, lineVel, dt, gain);
      s.a = next.a;
      s.w = next.w + (resting ? breeze(now, i, gain) : 0);
      const rel = i * spacing - off;
      const d = rel / spacing;
      const x = width / 2 + rel;
      const y = stringY(x, width, Y0, sag) - 10;
      const scale = 1 - 0.12 * Math.min(Math.abs(d), 1.5);
      card.style.transform = `translate3d(${(x - cw / 2).toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${s.a.toFixed(4)}rad) scale(${scale.toFixed(3)})`;
      card.style.visibility = Math.abs(d) > 2.6 ? 'hidden' : 'visible';
      card.style.zIndex = String(100 - Math.round(Math.abs(d) * 10));
    });
    setActive(nearestAt(off, spacing, n));
  }

  function frame(now) {
    raf = 0;
    const dt = clamp((now - last) / 1000 || 1 / 60, 0.001, 0.033);
    last = now;
    if (!dragging) {
      if (reduced) {
        off = target * spacing;
        offV = 0;
      } else {
        const s = springStep(off, offV, target * spacing, dt);
        off = s.x;
        offV = s.v;
      }
    }
    render(now, dt);
    const autoplayOn = !paused && !reduced && !dragging && !hovering && !focusInside;
    if (autoplayOn && now - lastMove >= AUTOPLAY_MS) goTo(target + 1);
    if (inView && !document.hidden && !reduced) raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (!raf && inView && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  // Dragging with mouse or finger; vertical page scroll keeps working (touch-action: pan-y in CSS).
  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    pointer = { id: event.pointerId, x0: event.clientX, off0: off, moved: false, samples: [[event.clientX, event.timeStamp]] };
    lastMove = performance.now();
  });
  stage.addEventListener('pointermove', (event) => {
    if (!pointer || event.pointerId !== pointer.id) return;
    const dx = event.clientX - pointer.x0;
    if (!pointer.moved && Math.abs(dx) < 6) return;
    if (!pointer.moved) {
      pointer.moved = true;
      dragging = true;
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('is-dragging');
    }
    const max = (n - 1) * spacing;
    let raw = pointer.off0 - dx;
    if (raw < 0) raw *= 0.35;
    else if (raw > max) raw = max + (raw - max) * 0.35;
    off = raw;
    pointer.samples.push([event.clientX, event.timeStamp]);
    pointer.samples = pointer.samples.filter(([, t]) => event.timeStamp - t <= 100);
    lastMove = performance.now();
    kick();
  });
  function endPointer(event, cancelled) {
    if (!pointer || event.pointerId !== pointer.id) return;
    if (pointer.moved) {
      const [first, lastSample] = [pointer.samples[0], pointer.samples.at(-1)];
      const elapsed = lastSample[1] - first[1];
      const v = elapsed > 0 ? (lastSample[0] - first[0]) / elapsed : 0; // px/ms
      target = nearestAt(off - v * 180, spacing, n);
      offV = 0;
      dragging = false;
      suppressClick = !cancelled;
      stage.classList.remove('is-dragging');
    } else if (!cancelled) {
      const card = event.target.closest('.cordel-card');
      const index = card ? Number(card.dataset.index) : -1;
      if (index >= 0 && index !== active && !event.target.closest('a')) goTo(index);
    }
    pointer = null;
    lastMove = performance.now();
    if (reduced) off = target * spacing;
    kick();
  }
  stage.addEventListener('pointerup', (event) => endPointer(event, false));
  stage.addEventListener('pointercancel', (event) => endPointer(event, true));
  stage.addEventListener('click', (event) => {
    if (suppressClick) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }
  }, true);

  stage.addEventListener('keydown', (event) => {
    const moves = { ArrowLeft: target - 1, ArrowRight: target + 1, Home: 0, End: n - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    goTo(moves[event.key]);
  });
  section.querySelector('.cordel-prev').addEventListener('click', () => goTo(target - 1));
  section.querySelector('.cordel-next').addEventListener('click', () => goTo(target + 1));
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.classList.toggle('is-paused', paused);
    pauseBtn.setAttribute('aria-label', paused ? 'Continuar a troca automática' : 'Pausar a troca automática');
    lastMove = performance.now();
  });

  // Autoplay pauses while the person is pointing at or using the line.
  section.addEventListener('pointerenter', () => { hovering = true; });
  section.addEventListener('pointerleave', () => { hovering = false; lastMove = performance.now(); });
  section.addEventListener('focusin', () => { focusInside = true; });
  section.addEventListener('focusout', (event) => {
    if (!section.contains(event.relatedTarget)) { focusInside = false; lastMove = performance.now(); }
  });

  // The animation only runs while the line is on screen and the tab is visible.
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) { lastMove = performance.now(); kick(); }
  }).observe(section);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { lastMove = performance.now(); kick(); }
  });
  motionQuery.addEventListener('change', () => {
    reduced = motionQuery.matches;
    gain = reduced ? 0 : 1;
    if (reduced) swing.forEach((s) => { s.a = 0; s.w = 0; });
    kick();
  });
  new ResizeObserver(() => { measure(); kick(); }).observe(stage);

  measure();
  render(performance.now(), 1 / 60);
}
