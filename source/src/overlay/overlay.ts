// The stream overlay page, for an OBS browser source. It asks Toolbelt for the numbers every two seconds. The address
// says what to show: ?show=level,dps,maps,loot,deaths,time&layout=row (or column).
import type { OverlayState } from '../shared/overlay.ts';

const params = new URLSearchParams(location.search);
const show = (params.get('show') ?? 'level,dps,maps,loot,deaths,time').split(',');
const column = params.get('layout') === 'column';
const box = document.getElementById('overlay')!;
box.classList.toggle('column', column);

const make = (tag: string, cls: string, text = '') => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}` : `${m}m`;
};
const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString('en-US'));

function stat(key: string, label: string, value: string, small?: string, extra = '') {
  const node = make('div', `stat ${key}${extra ? ` ${extra}` : ''}`);
  const v = make('span', 'value', value);
  if (small) v.append(make('span', 'small', small));
  node.append(make('span', 'label', label), v);
  return node;
}

let last: OverlayState = {};
function render() {
  const s = last;
  const stats: HTMLElement[] = [];
  for (const key of show) {
    if (key === 'level' && s.level) stats.push(stat('level', 'Level', String(s.level)));
    if (key === 'dps' && s.dps) stats.push(stat('dps', s.skill ?? 'DPS', big(s.dps), 'DPS'));
    if (key === 'maps' && s.maps !== undefined) stats.push(stat('maps', 'Maps', String(s.maps), s.mapsPerHour ? `${s.mapsPerHour}/h` : undefined));
    if (key === 'loot' && s.loot) stats.push(stat('loot', 'Loot', s.loot, s.lootPerHour ? `${s.lootPerHour}/h` : undefined));
    if (key === 'deaths' && s.deaths !== undefined) stats.push(stat('deaths', 'Deaths', String(s.deaths), undefined, s.deaths ? 'some' : ''));
    if (key === 'time' && s.since) stats.push(stat('time', 'Session', clock(Date.now() - s.since)));
  }
  const who = make('div', 'who');
  if (s.name) who.append(make('span', 'name', s.name));
  if (s.className) who.append(make('span', 'class', s.className));
  const row = make('div', 'stats');
  row.append(...stats);
  box.replaceChildren(...(s.name ? [who] : []), ...(stats.length ? [row] : []));
  box.hidden = !s.name && !stats.length;
}

async function load() {
  try {
    const res = await fetch('/state', { cache: 'no-store' });
    if (res.ok) last = await res.json();
  } catch { /* Toolbelt is closed or restarting: keep the last numbers */ }
  render();
}
void load();
setInterval(() => void load(), 2000);
