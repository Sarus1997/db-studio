import { S } from '../core/state.js';
import { t } from '../core/i18n.js';
import { $, el, svg, icon, dialog, toast } from '../core/dom.js';


export function setAuthBusy(button, busy, label) {
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
  button.lastChild.textContent = ' ' + t(label);
}

let motionTimer;
export function clearAuthChange() {
  clearTimeout(motionTimer);
  window.removeEventListener('keydown', clearAuthChange, true);
  $('.auth-result')?.remove();
  delete $('.app').dataset.authMotion;
}

function authEmblem(entering) {
  const mark = svg('svg', {
    viewBox: '0 0 64 64', width: 64, height: 64, fill: 'none',
    stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }, entering
    ? svg('path', { class: 'auth-check', 'stroke-width': 7, pathLength: 1, d: 'M12 33l13 13 27-29' })
    : svg('g', {},
        svg('path', { class: 'auth-shackle', 'stroke-width': 5, d: 'M20 38V23a12 12 0 0 1 24 0v6' }),
        svg('path', { fill: 'currentColor', stroke: 'none', 'fill-rule': 'evenodd',
          d: 'M18 26h28q6 0 6 6v19q0 6-6 6H18q-6 0-6-6V32q0-6 6-6 M30 42a4 4 0 1 1 4 0v5a2 2 0 0 1-4 0Z' })));
  const ring = svg('svg', { class: 'auth-ring', viewBox: '0 0 140 140', fill: 'none' },
    svg('circle', { cx: 70, cy: 70, r: 64, stroke: 'currentColor', opacity: .2 }),
    svg('circle', { cx: 70, cy: 70, r: 64, stroke: 'currentColor', 'stroke-width': 2.5,
      'stroke-linecap': 'round', pathLength: 1, class: 'auth-trace' }));
  return el('div', { class: 'auth-emblem', 'aria-hidden': 'true' }, ring,
    el('span', { class: 'auth-orbit' }),
    el('span', { class: 'auth-symbol' }, mark),
    [1, 2, 3, 4].map(() => el('i', { class: 'auth-spark' })));
}

// Render over the destination only, without taking a snapshot of the outgoing screen.
export function showAuthChange(direction) {
  clearAuthChange();
  const entering = direction === 'in';
  const animate = document.documentElement.dataset.motion === 'full' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate) $('.app').dataset.authMotion = direction;
  const result = el('div', { class: 'auth-result auth-' + direction, role: 'status', 'aria-atomic': 'true' },
    el('div', { class: 'auth-card' }, authEmblem(entering),
      el('strong', {}, t(entering ? 'logged_in' : 'logged_out')),
      el('span', { class: 'auth-brand' }, 'JSAMPP DB Studio')));
  document.body.append(result);
  result.addEventListener('click', clearAuthChange);
  window.addEventListener('keydown', clearAuthChange, true);
  // Let the last frame finish even if constructing the dashboard took a few frames.
  result.addEventListener('animationend', event => {
    if (event.target === result && event.animationName === 'auth-veil') clearAuthChange();
  });
  motionTimer = setTimeout(clearAuthChange, animate ? 2700 : 1500);
}


export function renderLoginView(){location.reload()}
