// The first-run setup page: everything Toolbelt needs on one page, each with what it found. Shown until it's done, and
// again from Settings. Nothing here is new: each step uses what the tabs use (the game's log, Path of Building, the
// league, hotkeys, the stream overlay).
import type { CharacterState } from '../shared/character.ts';
import type { Hotkeys, LevelingState, SettingsPatch } from '../shared/types.ts';
import { $, api, el, errorText } from './dom.ts';

const POB_SITE = 'https://pathofbuilding.community/';
const HOTKEYS: [keyof Hotkeys, string][] = [
  ['check', 'Price check the item under the cursor'],
  ['panel', 'Show or hide this panel'],
  ['wiki', 'Look up the item under the cursor on the wiki'],
  ['bar', 'Show or hide the quick bar of searches'],
];

type Get = () => { league: string; hotkeys: Hotkeys; overlay: boolean };

function step(n: number, title: string, ok: boolean | undefined, ...body: (Node | string | undefined)[]): HTMLElement {
  return el('li', { class: `setup-step${ok ? ' ok' : ok === false ? ' todo' : ''}` },
    el('span', { class: 'setup-mark', attrs: { 'aria-hidden': 'true' } }, ok ? '✓' : String(n)),
    el('div', {}, el('h3', {}, title, ok ? el('span', { class: 'setup-done' }, ' Done') : undefined), ...body));
}

export function setupFirstRun(getSettings: Get, save: (patch: SettingsPatch) => Promise<void>, done: () => void) {
  let leveling: LevelingState | undefined;
  let character: CharacterState | undefined;
  let leagues: string[] = [];
  let problem = '';

  const run = (p: Promise<unknown>) => void p.catch((err) => { problem = errorText(err); render(); });

  const render = () => {
    const s = getSettings();
    const logOk = !!leveling?.logPath && !leveling.problem;
    const logPath = el('input', { attrs: { 'aria-label': "Path to Path of Exile 2's Client.txt", spellcheck: 'false', placeholder: 'Path to Client.txt' } }) as HTMLInputElement;
    const log = step(1, "The game's log", logOk,
      el('p', { class: 'note' }, logOk
        ? `Found: ${leveling!.logPath}. Toolbelt reads it to know your character, zones, levels, maps and deaths.`
        : leveling?.problem ?? 'Toolbelt reads the game\'s log (Client.txt) to follow your character. Start Path of Exile 2 once, then Find it.'),
      logOk ? undefined : el('form', { class: 'setup-row', attrs: { 'aria-label': 'Game log' } },
        logPath, el('button', { type: 'submit' }, 'Use this'),
        el('button', { type: 'button', onclick: () => run(api.findLog().then(refresh)) }, 'Find it')));
    log.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      run(save({ clientLog: logPath.value.trim().replace(/^"|"$/g, '') }).then(refresh));
    });

    const pobOk = !!character?.pobDir;
    const sheet = character?.sheet;
    const pob = step(2, 'Path of Building (PoE 2)', pobOk,
      el('p', { class: 'note' }, pobOk
        ? `Found: ${character!.pobDir}. ${sheet ? `Your character: ${sheet.character.name}, level ${sheet.character.level ?? '?'} ${sheet.character.ascendancy ?? sheet.character.class ?? ''}.` : 'Import your character in it once (Import/Export Build), and Toolbelt keeps up from there.'}`
        : 'Toolbelt uses Path of Building for your character\'s numbers, comparing items and builds. It only reads PoB\'s files.'),
      pobOk ? undefined : el('div', { class: 'setup-row' },
        el('button', { type: 'button', class: 'primary', onclick: () => void api.openExternal(POB_SITE) }, 'Get Path of Building'),
        el('button', { type: 'button', onclick: () => run(api.choosePob().then(async (dir) => { if (dir) await save({ pobPath: dir }); await refresh(); })) }, 'Find it')));

    const league = el('select', { attrs: { 'aria-label': 'League' } }) as HTMLSelectElement;
    league.append(new Option(leagues[0] ? `The current league (${leagues[0]})` : 'The current league', ''));
    for (const l of leagues) league.append(new Option(l, l, false, l === s.league));
    if (s.league && !leagues.includes(s.league)) league.append(new Option(s.league, s.league, false, true));
    league.addEventListener('change', () => run(save({ league: league.value })));
    const leagueStep = step(3, 'League', undefined, el('p', { class: 'note' }, 'For prices and trade searches.'), league);

    const keys = step(4, 'Hotkeys', undefined,
      el('table', { class: 'setup-keys' }, el('tbody', {}, ...HOTKEYS.map(([k, label]) =>
        el('tr', {}, el('th', {}, label), el('td', {}, s.hotkeys[k] ? el('kbd', {}, s.hotkeys[k]) : el('span', { class: 'note' }, 'off')))))),
      el('p', { class: 'note' }, 'The item hotkeys work in Path of Exile 2. Change them in Settings.'));

    const overlay = el('input', { type: 'checkbox', attrs: { id: 'setup-overlay' } }) as HTMLInputElement;
    overlay.checked = s.overlay;
    overlay.addEventListener('change', () => run(save({ overlay: overlay.checked })));
    const stream = step(5, 'Stream overlay (optional)', undefined,
      el('label', { class: 'setup-row' }, overlay, 'Show my level, DPS, maps, loot and deaths in OBS'),
      el('p', { class: 'note' }, 'Settings has its address for an OBS browser source, and which numbers it shows.'));

    $('setup-steps').replaceChildren(log, pob, leagueStep, keys, stream);
    $('setup-problem').textContent = problem;
  };

  async function refresh() {
    problem = '';
    [leveling, character] = await Promise.all([api.getLeveling(), api.getCharacter()]);
    render();
    if (!leagues.length) {
      api.catalog().then((c) => { leagues = c.leagues; render(); }).catch(() => { /* offline: the current league */ });
    }
  }

  $('setup-done').addEventListener('click', () => run(save({ setupDone: true }).then(done)));
  const shown = () => $('setup').classList.contains('on');
  api.onLeveling((next) => { leveling = next; if (shown()) render(); });
  api.onCharacter((next) => { character = next; if (shown()) render(); });
  return () => run(refresh());
}
