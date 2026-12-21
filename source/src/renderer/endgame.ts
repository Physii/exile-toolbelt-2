// The Endgame tab: this mapping session's numbers (maps, loot, deaths, levels), and each character's endgame checklist.
// Both come from the game's log (src/main/leveling.ts); loot is what was price-checked while mapping.
import { areaName, clock, mappingSession, type AreaData } from '../shared/client-log.ts';
import { checklist, doneCount, type Check } from '../shared/endgame.ts';
import type { LevelingState } from '../shared/types.ts';
import type { Checked } from '../shared/session.ts';
import { $, api, el, errorText, priceText } from './dom.ts';

const perHour = (n?: number) => (n === undefined ? '' : `${n >= 10 ? Math.round(n) : n.toFixed(1)} an hour`);
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function tile(label: string, value: string, extra?: string, kind?: string): HTMLElement {
  return el('div', { class: `eg-tile${kind ? ` ${kind}` : ''}` },
    el('span', { class: 'eg-label' }, label), el('span', { class: 'eg-value' }, value), extra ? el('span', { class: 'note' }, extra) : undefined);
}

export function setupEndgame() {
  let data: AreaData = { source: '', areas: {} };
  let state: LevelingState | undefined;
  let checked: Checked[] = [];

  const renderSession = () => {
    const l = state!.leveling;
    const box = $('eg-session');
    const loot = checked.map((c) => ({ at: c.at, value: c.each * c.stack }));
    const divine = checked.find((c) => c.divine)?.divine;
    const s = mappingSession(l.maps, Date.now(), loot, { name: l.character?.name, deaths: l.deaths, levels: l.levels });
    if (!s) {
      box.replaceChildren(el('h2', {}, 'This session'), el('p', { class: 'note' }, 'Run a map and this session\'s maps, loot, deaths and levels show here.'));
      return;
    }
    const hours = s.hours;
    const tiles = [
      tile('Maps', String(s.count), perHour(s.perHour)),
      tile('Each map', s.average ? clock(s.average) : '–', s.average ? 'on average' : 'after the second'),
      tile('Loot', s.loot > 0 ? priceText(s.loot, divine) : '–', s.loot > 0 && s.lootPerHour ? `${priceText(s.lootPerHour, divine)} an hour` : 'what you price-check'),
      tile('Deaths', String(s.deaths), s.deaths && hours > 0.05 ? perHour(s.deaths / hours) : l.character ? `as ${l.character.name}` : '', s.deaths ? 'bad' : undefined),
      tile('Levels', `+${s.levelsGained}`, s.level ? `now level ${s.level}` : l.character ? `level ${l.character.level}` : ''),
    ];
    box.replaceChildren(
      el('h2', {}, s.active ? 'This session' : 'Last session'),
      el('p', { class: 'note' }, `${s.active ? 'Started' : 'From'} ${time(s.start)}${s.active ? `, ${clock(Date.now() - s.start)} ago` : ''}. A session ends after 30 minutes without a new map.`),
      el('div', { class: 'eg-tiles' }, ...tiles),
      el('table', { class: 'eg-maps' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Map'), el('th', {}, 'Level'), el('th', {}, 'Time'), el('th', {}, 'Deaths'), el('th', {}, 'Loot'))),
        el('tbody', {}, ...s.runs.slice(0, 30).map((m) => el('tr', {},
          el('td', {}, areaName(m.id, data)),
          el('td', {}, String(m.level)),
          el('td', {}, m.took ? clock(m.took) : ''),
          el('td', { class: m.deaths ? 'bad' : undefined }, m.deaths ? String(m.deaths) : ''),
          el('td', { class: 'lev-loot' }, m.loot > 0 ? priceText(m.loot, divine) : ''))))),
      el('p', { class: 'note' }, 'Loot is what you price-check while mapping, each item counted for the map it came from. Deaths are your character\'s, from the game\'s log.'));
  };

  const checkRow = (name: string, c: Check, status: HTMLElement): HTMLElement => {
    const done = c.ticked || c.auto;
    const mark = c.key
      ? (() => {
        const box = el('input', { type: 'checkbox', attrs: { 'aria-label': c.label } }) as HTMLInputElement;
        box.checked = !!c.ticked;
        box.addEventListener('change', () => {
          api.endgameTick(name, c.key!, box.checked).catch((err) => { status.textContent = errorText(err); });
        });
        return box;
      })()
      : el('span', { class: 'tick', attrs: { 'aria-label': c.auto ? 'done' : c.auto === false ? 'not yet' : '' } }, c.auto ? '✓' : '');
    return el('li', { class: done ? 'done' : c.auto === undefined && !c.key ? 'info' : undefined },
      mark,
      el('span', { class: 'eg-check' },
        el('span', {}, c.label, c.seen ? el('span', { class: 'eg-seen' }, 'been there') : undefined),
        c.detail ? el('span', { class: 'note' }, c.detail) : undefined));
  };

  const renderList = () => {
    const l = state!.leveling;
    const name = l.character?.name ?? '';
    const groups = checklist(l.progress?.[name], state!.ticks?.[name] ?? {}, data);
    const { done, total } = doneCount(groups);
    $('eg-who').textContent = name ? `${name}'s endgame` : 'Endgame';
    const status = el('p', { class: 'note bad', attrs: { role: 'status' } });
    $('eg-done').textContent = `${done} of ${total} done. Ticks come from the game's log where it shows them. Boss kills aren't in the log, so tick those yourself.`;
    $('eg-list').replaceChildren(...groups.map((g) => el('div', { class: 'eg-group' },
      el('h3', {}, g.name),
      el('ul', { class: 'eg-checks' }, ...g.checks.map((c) => checkRow(name, c, status))))), status);
  };

  const render = () => {
    if (!state) return;
    renderSession();
    renderList();
  };

  api.onLeveling((s) => { state = s; render(); });
  api.onChecked((list) => { checked = list; render(); });
  void Promise.all([api.areaData(), api.getLeveling(), api.getChecked()]).then(([areas, s, list]) => {
    data = areas;
    state = s;
    checked = list;
    render();
  });
  setInterval(() => { if (!document.hidden && $('endgame').classList.contains('on')) render(); }, 30_000);
  return render;
}
