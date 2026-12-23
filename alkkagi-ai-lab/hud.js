/**
 * hud.js — the DOM layer. Shows what app.js tells it and reports clicks; holds no game state of its own.
 */
import { KIND, KINDS, knockbackOf, reachOf } from './physics-13to1.js';
import { STAGES, hazardsOf } from './stages-10.js';
import { THEMES, THEME_IDS } from './themes.js';
import { ELEMENT } from './discs.js';

/** `look`: '' = hairline, 'bold' = thick line, 'solid' = filled shape (see styles.css). */
const svg = (body, look = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" class="${look}">${body}</svg>`;
const ICON = {
  bumper: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/>', 'bold'),
  ice: svg('<path d="M12 2v20M3.4 7l17.2 10M20.6 7 3.4 17"/>', 'bold'),
  pit: svg('<path d="M3 21V9h6V3h12v12h-6v6z"/>', 'bold'),
  ironclad: svg('<path fill-rule="evenodd" d="M1.500 1.500C2 5.500 3 8 5 10.200a8 8 0 1 0 14 0c2-2.200 3-4.700 3.500-8.700-2 3-4.500 4.500-7.700 5a8 8 0 0 0-5.600 0c-3.200-.5-5.700-2-7.700-5zM6 11.400l5 3.200-4.200 1.600zM18 11.400l-5 3.200 4.200 1.600z"/>', 'solid'),
  sovereign: svg('<path d="M3 19 1.500 6.500 7 11l5-8 5 8 5.500-4.500L21 19zM4 20.500h16V22H4z"/>', 'solid'),
  wedge: svg('<path d="M9.500 20 3 3l3 17zM14.500 20 21 3l-3 17zM8 21h8l-4-7z"/>', 'solid'),
  oni: svg('<path d="M4 3c-1 7 1 12 6.500 14.500L11 12C7.500 10.500 5 7.500 4 3zM20 3c1 7-1 12-6.500 14.500L13 12c3.500-1.500 6-4.500 7-9zM6 21h12v-1.800H6z"/>', 'solid'),
  ice3: svg('<path d="m12 2 3 8-3 11-3-11zM5 7l3.500 5L8 20l-4-7zM19 7l-3.500 5 .5 8 4-7z"/>', 'solid'),
  square: svg('<rect x="3.500" y="3.500" width="17" height="17" rx="1"/><path d="M12 3.500v17M3.500 12h17"/>'),
  round: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>'),
  sound: svg('<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z" fill="currentColor"/><path d="M15.500 8.800a4.500 4.500 0 0 1 0 6.400M18.200 6.200a8.200 8.200 0 0 1 0 11.600"/>'),
  muted: svg('<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z" fill="currentColor"/><path d="m16 9.500 5 5M21 9.500l-5 5"/>'),
  crack: svg('<path d="M3.500 3.500h17v17h-17zM13 3.500l-3 6 4.500 3-3.500 8"/>'),
};
const MARK_ICON = { obsidian: ICON.wedge, walnut: ICON.oni, frost: ICON.ice3 };

/** Small portrait of a player disc for the squad table. */
const CREST = [
  '<path d="M20 1c4 4 4.500 7.500 1.500 11h-4C15 8.500 17.500 6 20 1z" fill="#ffb347"/>',
  '<path d="M17 11c-1-6 5-9 9-7-3 0-4 3-2 7z" fill="#8fe0ff"/>',
  '<path d="M15 4h10l3 5-3 5H15l-3-5z" fill="#e2ad4e"/><circle cx="20" cy="9" r="2.400" fill="#5b4316"/>',
  '<path d="m22 0-7 9h4l-2 6 8-9h-4z" fill="#fff0a8"/>',
  '<circle cx="20" cy="7" r="5" fill="none" stroke="#d9a8ff" stroke-width="1.800"/><circle cx="20" cy="7" r="2" fill="#f0dcff"/>',
];
const face = (kind) => `<svg viewBox="0 0 40 40" aria-hidden="true" class="art"><circle cx="20" cy="24" r="14.500" fill="${kind === KIND.heavy ? '#59616e' : ELEMENT[kind].css}" stroke="#2ee6f0" stroke-width="2.200"/>${CREST[kind]}<circle cx="15.300" cy="24" r="3.600" fill="#fff"/><circle cx="24.700" cy="24" r="3.600" fill="#fff"/><circle cx="15.800" cy="23.600" r="2" fill="#10121c"/><circle cx="24.200" cy="23.600" r="2" fill="#10121c"/></svg>`;

const $ = (sel, root = document) => {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`Missing element ${sel}`);
  return el;
};

/** `on` = { stage, theme, shape, ring, watch, speed, mute, restart, mode, add, drop, go } */
export function createHud(on) {
  const track = $('#track');
  const nodes = STAGES.map((s) => {
    const b = document.createElement('button');
    b.setAttribute('aria-label', `Stage ${s.n}`);
    b.innerHTML = `<span class="node">${s.boss ? ICON[s.boss] : s.n}</span><span class="haz">${hazardsOf(s).filter((h) => h !== s.boss).map((h) => `<span>${ICON[h]}</span>`).join('')}</span>`;
    b.addEventListener('click', () => on.stage(s.n));
    track.append(b);
    return b;
  });

  const themes = THEME_IDS.map((id) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', THEMES[id].name);
    b.innerHTML = `<span class="name">${THEMES[id].name}</span><span class="chip">${MARK_ICON[id]}</span>`;
    b.addEventListener('click', () => on.theme(id));
    $('#themes').append(b);
    return b;
  });

  const reach = KINDS.slice(0, 5).map((_, i) => reachOf(i));
  const hit = KINDS.slice(0, 5).map((_, i) => knockbackOf(i, KIND.flame, 0.1).target);
  const top = { m: Math.max(...KINDS.slice(0, 5).map((k) => k.m)), reach: Math.max(...reach), hit: Math.max(...hit) };
  const stones = KINDS.slice(0, 5).map((k, i) => {
    const row = document.createElement('div');
    row.className = 'stone';
    const bar = (v) => `<span class="bar"><i style="width:${Math.round(v * 100)}%"></i></span>`;
    row.innerHTML = `<span class="face">${face(i)}</span><span>${k.name.split(' ')[0]}<span class="cost">${'<i></i>'.repeat(k.energy)}</span></span>${bar(k.m / top.m)}${bar(reach[i] / top.reach)}${bar(hit[i] / top.hit)}<span class="step"><button aria-label="Less">−</button><b></b><button aria-label="More">+</button></span>`;
    const [less, more] = row.querySelectorAll('button');
    less.addEventListener('click', () => on.drop(i));
    more.addEventListener('click', () => on.add(i));
    $('#roster').append(row);
    return { less, more, count: row.querySelector('.step b') };
  });

  $('#shape [data-shape="square"] .icon').innerHTML = ICON.square;
  $('#shape [data-shape="round"] .icon').innerHTML = ICON.round;
  $('#crack .icon').innerHTML = ICON.crack;
  const pick = (box, key, cb) => box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => cb(b.dataset[key])));
  pick($('#shape'), 'shape', (v) => on.shape(v));
  pick($('#speed'), 'speed', (v) => on.speed(Number(v)));
  pick($('#mode'), 'mode', (v) => on.mode(v));
  for (const [id, call] of Object.entries({ ring: on.ring, watch: on.watch, mute: on.mute, restart: on.restart, fresh: on.restart, go: on.go })) $(`#${id}`).addEventListener('click', () => call());
  // A clicked button must not swallow the next Space / Enter: those belong to the board.
  document.addEventListener('click', (e) => {
    if (e.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  });

  const pops = $('#pops');
  const el = Object.fromEntries(['#versus .you', '#versus .foe', '[data-you]', '[data-foe]', '[data-score]', '#crack', '[data-crack]', '#crack em', '#squad', '#energy', '#result', '[data-stage]', '[data-title]', '[data-total]', '#go', '#fresh', '#ring', '#watch', '#mute', '#mode', '#track'].map((k) => [k, $(k)]));
  const radio = (box, key, value) => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset[key] === String(value))));
  let shown = '';

  return {
    /** Redraw from a plain view object. Returns true when the squad table opened or closed (the board must be reframed). */
    update(v) {
      const key = JSON.stringify(v);
      if (key === shown) return false;
      shown = key;
      const table = el['#squad'].hidden;
      nodes.forEach((b, i) => {
        const s = STAGES[i];
        const ahead = s.n - v.stage;
        b.className = [s.boss && 'boss', s.n < v.stage && 'done', ahead === 0 && 'now', ahead >= 0 && ahead <= 2 && 'soon'].filter(Boolean).join(' ');
        if (ahead === 0) b.setAttribute('aria-current', 'step');
        else b.removeAttribute('aria-current');
      });
      themes.forEach((b, i) => b.setAttribute('aria-checked', String(THEME_IDS[i] === v.theme)));
      el['#versus .you'].classList.toggle('on', v.side === 0);
      el['#versus .foe'].classList.toggle('on', v.side === 1);
      el['[data-you]'].textContent = v.you;
      el['[data-foe]'].textContent = v.foe;
      el['[data-score]'].textContent = v.score;
      el['#crack'].hidden = !v.crack;
      el['[data-crack]'].textContent = v.crack;
      el['#crack em'].textContent = v.crack === 1 ? 'Turn' : 'Turns';
      el['#ring'].setAttribute('aria-checked', String(v.ring));
      el['#watch'].setAttribute('aria-checked', String(v.watch));
      el['#mute'].innerHTML = v.muted ? ICON.muted : ICON.sound;
      el['#mute'].setAttribute('aria-pressed', String(v.muted));
      radio($('#shape'), 'shape', v.shape);
      radio($('#speed'), 'speed', v.speed);
      radio(el['#mode'], 'mode', v.mode);
      el['#mode'].hidden = v.watch;
      el['#mode'].querySelector('[data-mode="place"]').disabled = !v.canPlace;
      el['#squad'].hidden = v.mode !== 'place' || !v.canPlace || v.watch;
      el['#energy'].innerHTML = Array.from({ length: v.energyMax }, (_, i) => `<i class="${i < v.energyUsed ? 'on' : ''}"></i>`).join('');
      stones.forEach((s, i) => {
        const { count, less, more } = v.roster[i];
        s.count.textContent = count;
        s.less.disabled = !less;
        s.more.disabled = !more;
      });
      const r = v.result;
      el['#result'].hidden = !r;
      if (r) {
        pops.replaceChildren();
        el['#result'].className = r.win ? 'win' : 'loss';
        el['[data-stage]'].textContent = `Stage ${v.stage}`;
        el['[data-title]'].textContent = r.win ? (r.last ? 'Run Clear' : 'Clear') : 'Wipeout';
        el['[data-total]'].textContent = `Score ${v.score}`;
        el['#go'].textContent = !r.win ? 'Rebuy' : r.last ? 'New Run' : 'Next';
        el['#fresh'].hidden = r.win;
      }
      return table !== el['#squad'].hidden;
    },

    /** Theme colours for every control. */
    paint(css) {
      for (const [k, value] of Object.entries(css)) document.documentElement.style.setProperty(`--${k}`, value);
    },

    /** Base x Mult plus feat badges next to the disc that did it: over its head, or at its foot when the stage track is in the way. */
    feat(x, head, foot, { base, mult, multi, chain, rim }) {
      const box = document.createElement('div');
      box.className = 'pop';
      const b = document.createElement('b');
      const m = document.createElement('i');
      m.textContent = `× ${mult}`;
      b.append(`${base} `, m);
      box.append(b);
      for (const label of [multi && 'MULTI-DROP', chain && 'CHAIN', rim && 'RIM-STOP'].filter(Boolean)) {
        const s = document.createElement('span');
        s.textContent = label;
        box.append(s);
      }
      box.addEventListener('animationend', () => box.remove());
      pops.append(box);
      const under = head - box.offsetHeight * 1.12 < track.getBoundingClientRect().bottom + 6;
      box.classList.toggle('under', under);
      box.style.left = `${Math.max(110, Math.min(innerWidth - 110, x))}px`;
      box.style.top = `${under ? foot + 6 : head}px`;
    },

    clearPops: () => pops.replaceChildren(),

    /**
     * HUD strips the camera must keep clear, in px. The open squad table counts too: left on wide windows, bottom on tall.
     * Also sizes the controls: as drawn up to 1440 x 900, then growing with the window so they stay readable on a big screen.
     */
    margins(w, h) {
      const wide = w / h >= 1.45;
      const ui = wide ? Math.max(1, Math.min(w / 1440, h / 900, 2)) : 1;
      document.documentElement.style.setProperty('--ui', ui.toFixed(3));
      const strips = wide ? { top: Math.min(76, h * 0.105) * ui, bottom: Math.min(74, h * 0.1) * ui, side: 24 * ui, left: 0 } : { top: 112, bottom: 158, side: 10, left: 0 };
      if (el['#squad'].hidden) return strips;
      const box = el['#squad'].getBoundingClientRect();
      return w / h > 1.1 ? { ...strips, left: box.right + 8 } : { ...strips, bottom: h - box.top + 6 };
    },
  };
}
