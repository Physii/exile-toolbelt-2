// The Leveling tab, and the strip shown over the game. Both follow what the log says (src/main/leveling.ts).
import { actAreas, areaName, clock, isHideout, isMap, mappingSession, nextAreas, type AreaData, type Leveling } from '../shared/client-log.ts';
import type { LevelingState, Settings } from '../shared/types.ts';
import { alertTitle, type PriceAlert } from '../shared/alerts.ts';
import type { Checked } from '../shared/session.ts';
import { priceText } from './dom.ts';
import { $, api, el, errorText } from './dom.ts';

/** What was price-checked, as loot for the mapping session, and the Divine price to show it in. */
const lootOf = (checked: Checked[]) => ({
  loot: checked.map((c) => ({ at: c.at, value: c.each * c.stack })),
  divine: checked.find((c) => c.divine)?.divine,
});

/** "Act 1", "Interlude" or "Endgame". */
const actName = (act: number) => (act >= 10 ? 'Endgame' : act === 6 ? 'Interlude' : `Act ${act}`);

function runTime(l: Leveling, now: number) {
  const run = l.run;
  if (!run) return undefined;
  const end = run.end ?? now;
  const marks = [{ act: 1, at: run.start }, ...run.splits];
  const splits = marks.map((m, i) => ({ act: m.act, took: (marks[i + 1]?.at ?? end) - m.at, open: !marks[i + 1] && !run.end }));
  return { total: end - run.start, splits, finished: !!run.end };
}

/** "3 levels above this area" and so on, from the character's level and the area level. */
function levelGap(l: Leveling): string | undefined {
  const mine = l.character?.level;
  const area = l.area?.level;
  if (!mine || !area || !l.area || isHideout(l.area.id)) return undefined;
  const gap = mine - area;
  return gap === 0 ? 'the same level as this area' : `${Math.abs(gap)} level${Math.abs(gap) === 1 ? '' : 's'} ${gap > 0 ? 'above' : 'below'} this area`;
}

export function setupLeveling(getSettings: () => { clientLog: string; showStrip: boolean }, save: (patch: { clientLog?: string; showStrip?: boolean }) => Promise<void>) {
  let data: AreaData = { source: '', areas: {} };
  let state: LevelingState | undefined;
  let typing = false;
  let noteFor = '';
  let checked: Checked[] = [];

  const render = () => {
    if (!state) return;
    const { leveling: l, notes } = state;
    const id = l.area?.id;
    const area = id ? data.areas[id] : undefined;
    $('lev-log').textContent = state.problem ?? (state.logPath ? `Following ${state.logPath}` : 'Looking for the log…');
    $('lev-log').classList.toggle('bad', !!state.problem);

    // Where you are
    const here = $('lev-here');
    if (!id) {
      here.replaceChildren(el('p', { class: 'note' }, 'Enter an area in Path of Exile 2 and it shows up here.'));
    } else {
      const facts = [area && actName(area.act), `area level ${l.area!.level}`, area?.town && 'town', area?.waypoint && !area.town && 'waypoint',
        area?.boss && 'has a boss'].filter(Boolean).join(' · ');
      const who = l.character ? `${l.character.name} (${l.character.className}), level ${l.character.level}` : '';
      const gap = levelGap(l);
      here.replaceChildren(...([el('h2', {}, areaName(id, data)), el('p', { class: 'note' }, facts),
        who ? el('p', {}, who, gap ? el('span', { class: 'note' }, ` — ${gap}`) : undefined) : undefined].filter((n) => !!n) as HTMLElement[]));
    }
    const next = id ? nextAreas(id, data) : [];
    $('lev-next-box').hidden = !next.length;
    $('lev-next').replaceChildren(...next.map(({ area: a }) => el('li', {}, a.name, el('span', { class: 'note' }, ` ${a.town ? 'town' : `level ${a.level}`}`))));

    // Every area in this act, ticked once this character has been there. Bosses are marked.
    const act = area && id && !isHideout(id) && area.act < 10 ? area.act : undefined;
    $('lev-act-box').hidden = !act;
    if (act) {
      const visited = l.visited ?? {};
      const list = actAreas(act, data);
      const done = list.filter((a) => visited[a.id]).length;
      $('lev-act-title').textContent = `${actName(act)}: ${done} of ${list.length} areas`;
      $('lev-act').replaceChildren(...list.map(({ id: aid, area: a }) => el('li', { class: [visited[aid] ? 'done' : '', aid === id ? 'here' : ''].join(' ').trim() || undefined },
        el('span', { class: 'tick', attrs: { 'aria-label': visited[aid] ? 'been there' : 'not yet' } }, visited[aid] ? '✓' : ''),
        a.name, el('span', { class: 'note' }, ` level ${a.level}${a.boss ? ' · boss' : ''}${a.waypoint ? ' · waypoint' : ''}`))));
    }

    // Mapping: this session's maps, how fast, and each one's time.
    // Loot is what was price-checked (Ctrl+D) during the session, each item counted for the map it came from.
    const { loot, divine } = lootOf(checked);
    const session = mappingSession(l.maps, Date.now(), loot);
    $('lev-maps-box').hidden = !session;
    if (session) {
      $('lev-maps-sum').textContent = [`${session.count} map${session.count === 1 ? '' : 's'} ${session.active ? 'this session' : 'last session'}`,
        session.perHour && `${session.perHour.toFixed(1)} an hour`, session.average && `${clock(session.average)} each`].filter(Boolean).join(' · ');
      $('lev-maps-loot').textContent = session.loot > 0
        ? `Loot ${priceText(session.loot, divine)}${session.lootPerHour ? `, ${priceText(session.lootPerHour, divine)} an hour` : ''}. It counts what you price-check while mapping.`
        : 'Price-check your loot (hover it in game and press the price check hotkey) and its value adds up here.';
      $('lev-maps').replaceChildren(...session.runs.slice(0, 8).map((m) => el('li', {}, areaName(m.id, data),
        el('span', { class: 'note' }, ` level ${m.level}${m.took ? ` · ${clock(m.took)}` : ''}`),
        m.loot > 0 ? el('span', { class: 'lev-loot' }, ` ${priceText(m.loot, divine)}`) : undefined)));
    }

    // Your note for this area. Don't replace what's being typed.
    $('lev-note-box').hidden = !id;
    if (id && (id !== noteFor || !typing)) {
      noteFor = id;
      $('lev-note-area').textContent = areaName(id, data);
      ($('lev-note') as HTMLTextAreaElement).value = notes[id] ?? '';
    }

    // Run
    const run = runTime(l, Date.now());
    $('lev-clock').textContent = run ? clock(run.total) : 'Not started';
    $('lev-clock').classList.toggle('done', !!run?.finished);
    $('lev-splits').replaceChildren(...(run?.splits ?? []).map((s) => el('tr', { class: s.open ? 'open' : undefined },
      el('th', {}, actName(s.act)), el('td', {}, clock(s.took)))));
    ($('lev-finish') as HTMLButtonElement).disabled = !run || run.finished;
    ($('lev-reset') as HTMLButtonElement).disabled = !run;

    // Recent areas
    $('lev-recent').replaceChildren(...l.recent.slice(0, 8).map((v) => el('li', {}, areaName(v.id, data),
      el('span', { class: 'note' }, ` ${new Date(v.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`))));
  };

  const note = $('lev-note') as HTMLTextAreaElement;
  let saveTimer: number | undefined;
  note.addEventListener('focus', () => { typing = true; });
  note.addEventListener('blur', () => { typing = false; });
  note.addEventListener('input', () => {
    clearTimeout(saveTimer);
    const area = noteFor;
    saveTimer = window.setTimeout(() => void api.setZoneNote(area, note.value), 400);
  });
  $('lev-start').addEventListener('click', () => void api.levelingRun('start'));
  $('lev-finish').addEventListener('click', () => void api.levelingRun('finish'));
  $('lev-reset').addEventListener('click', () => {
    if (confirm('Clear this run\'s time and splits?')) void api.levelingRun('reset');
  });
  const strip = $('lev-strip') as HTMLInputElement;
  strip.addEventListener('change', () => void save({ showStrip: strip.checked }));
  const pathBox = $('lev-path') as HTMLInputElement;
  $('lev-path-form').addEventListener('submit', (e) => {
    e.preventDefault();
    void save({ clientLog: pathBox.value.trim().replace(/^"|"$/g, '') }).catch((err) => { $('lev-log').textContent = errorText(err); });
  });

  api.onLeveling((s) => { state = s; render(); });
  api.onChecked((list) => { checked = list; render(); });
  void Promise.all([api.areaData(), api.getLeveling(), api.getChecked()]).then(([areas, s, list]) => {
    data = areas;
    state = s;
    checked = list;
    render();
  });
  setInterval(() => { if (state?.leveling.run && !document.hidden) render(); }, 1000);
  return () => {
    const s = getSettings();
    strip.checked = s.showStrip;
    if (document.activeElement !== pathBox) pathBox.value = s.clientLog;
  };
}

/** The strip over the game: area, level, run time and the first line of your note. */
export function setupStrip() {
  document.documentElement.classList.add('strip-page');
  const box = $('strip');
  box.hidden = false;
  let data: AreaData = { source: '', areas: {} };
  let state: LevelingState | undefined;
  let prices: string[] = [];
  let checked: Checked[] = [];
  let alerts: PriceAlert[] = [];
  // While mapping or in the hideout: the Divine rate and up to three watchlist prices, refreshed every five minutes.
  const loadPrices = async () => {
    try {
      const { settings } = await api.getSettings() as { settings: Settings };
      const watched = settings.watchlist.slice(0, 3);
      const lists = new Map<string, Awaited<ReturnType<typeof api.prices>>>();
      for (const type of new Set(['Currency', ...watched.map((w) => w.type)])) lists.set(type, await api.prices(type));
      const divine = lists.get('Currency')?.divineInChaos;
      prices = [
        ...(divine ? [`1 div = ${Math.round(divine)} ex`] : []),
        ...watched.flatMap((w) => {
          const row = lists.get(w.type)?.rows.find((r) => r.name === w.name && (r.detail ?? '') === (w.detail ?? ''));
          return row ? [`${w.name} ${priceText(row.chaos, divine)}`] : [];
        }),
      ];
      render();
    } catch { /* prices are a bonus here */ }
  };
  const render = () => {
    const l = state?.leveling;
    if (!l?.area) {
      box.replaceChildren();
      return;
    }
    const area = data.areas[l.area.id];
    const run = runTime(l, Date.now());
    const first = state!.notes[l.area.id]?.split('\n').find((line) => line.trim());
    const mapping = isMap(l.area.id, data) || isHideout(l.area.id);
    // While mapping: maps and loot so far. Any time: a price alert from the last 15 minutes.
    const { loot, divine } = lootOf(checked);
    const session = mapping ? mappingSession(l.maps, Date.now(), loot) : undefined;
    const profit = session?.active && [`${session.count} map${session.count === 1 ? '' : 's'}`,
      session.loot > 0 && `loot ${priceText(session.loot, divine)}`,
      session.loot > 0 && session.lootPerHour && `${priceText(session.lootPerHour, divine)} an hour`].filter(Boolean).join(' · ');
    const alert = alerts.find((a) => Date.now() - a.at < 15 * 60_000);
    box.replaceChildren(...[
      el('div', { class: 'strip-line' },
        el('strong', {}, areaName(l.area.id, data)),
        el('span', {}, `${area ? `${actName(area.act)} · ` : ''}level ${l.area.level}`),
        l.character ? el('span', {}, `you ${l.character.level}`) : undefined,
        run ? el('span', { class: 'strip-clock' }, clock(run.total)) : undefined),
      first ? el('div', { class: 'strip-note' }, first) : undefined,
      profit ? el('div', { class: 'strip-note strip-prices' }, profit) : undefined,
      prices.length && mapping ? el('div', { class: 'strip-note strip-prices' }, prices.join(' · ')) : undefined,
      alert ? el('div', { class: `strip-note strip-alert ${alert.to >= alert.from ? 'up' : 'down'}` },
        `${alertTitle(alert)}: ${priceText(alert.from, alert.divine)} to ${priceText(alert.to, alert.divine)}`) : undefined,
    ].filter((n) => !!n) as HTMLDivElement[]);
  };
  api.onLeveling((s) => { state = s; render(); });
  api.onChecked((list) => { checked = list; render(); });
  api.onPriceAlerts((list) => { alerts = list; render(); });
  void Promise.all([api.areaData(), api.getLeveling(), api.getChecked(), api.getPriceAlerts()]).then(([areas, s, list, recent]) => {
    data = areas;
    state = s;
    checked = list;
    alerts = recent;
    render();
  });
  setInterval(render, 30_000); // so an alert goes after 15 minutes, and loot an hour keeps up
  setInterval(() => { if (state?.leveling.run) render(); }, 1000);
  void loadPrices();
  setInterval(() => void loadPrices(), 5 * 60 * 1000);
}
