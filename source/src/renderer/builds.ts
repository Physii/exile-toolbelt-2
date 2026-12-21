// The Builds tab: your character next to someone else's build, number by number. Builds come in as a Path of
// Building code or a link to one (pobb.in, pob.codes, Maxroll...); PoB works each one out (src/main/builds.ts).
import { compareRows, difference, ninjaBuildsUrl, summaryOfSheet, supportsOf, type BuildSummary, type BuildsState, type Row } from '../shared/builds.ts';
import { damageOf, mainSkill, type CharacterState } from '../shared/character.ts';
import { $, api, el, errorText } from './dom.ts';

const whole = (v?: number, unit = '') => (v === undefined ? '–' : `${Math.round(v).toLocaleString('en-US')}${unit}`);
const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const who = (s: BuildSummary) => [s.level && `Level ${s.level}`, s.ascendancy ?? s.class].filter(Boolean).join(' ');

function diffCell(r: Row): HTMLElement {
  if (r.you === undefined || r.them === undefined) return el('td', {});
  const d = r.them - r.you;
  if (!d || !r.ahead) return el('td', { class: 'note' }, 'same');
  const pct = r.unit !== '%' && r.you > 0 ? ` (${d > 0 ? '+' : ''}${Math.round((d / r.you) * 100)}%)` : '';
  return el('td', { class: r.ahead === 'them' ? 'them' : 'you' }, `${d > 0 ? '+' : ''}${whole(d, r.unit)}${pct}`);
}

/** Three short lists: what only they have, what only you have, and what you share. */
function lists(title: string, yours: string[], theirs: string[], empty: string): HTMLElement {
  const d = difference(yours, theirs);
  const part = (label: string, names: string[], cls: string) => (names.length
    ? el('p', {}, el('span', { class: 'note' }, `${label}: `), ...names.flatMap((n, i) => [i ? ', ' : '', el('span', { class: cls }, n)]))
    : undefined);
  return el('div', { class: 'bc-list' }, el('h3', {}, title),
    !yours.length && !theirs.length ? el('p', { class: 'note' }, empty) : undefined,
    part('Only theirs', d.onlyThem, 'them'), part('Only yours', d.onlyYou, 'you'), part('Both', d.both, ''));
}

export function setupBuilds(getSettings: () => { mainSkills: Record<string, string> }) {
  let state: BuildsState = { builds: [] };
  let character: CharacterState | undefined;
  let picked = '';
  /** Their skill to compare, by build. */
  const theirSkill: Record<string, string> = {};

  const renderCompare = () => {
    const box = $('bc-compare');
    const sheet = character?.sheet;
    const build = state.builds.find((b) => b.id === picked) ?? state.builds[0];
    if (!build) {
      box.replaceChildren(el('h2', {}, 'Compare with a build'),
        el('p', { class: 'note' }, 'Add a build on the right: a Path of Building code, or a link to one from a guide, a streamer or poe.ninja (copy its Path of Building code). Toolbelt works it out with Path of Building and shows it next to your character, number by number.'));
      return;
    }
    picked = build.id;
    const them = build.summary;
    const select = el('select', { attrs: { 'aria-label': 'Build to compare with' } }) as HTMLSelectElement;
    for (const b of state.builds) select.append(new Option(b.name, b.id, false, b.id === build.id));
    select.addEventListener('change', () => { picked = select.value; renderCompare(); });

    const damaging = them.skills.filter((s) => damageOf(s) > 0);
    const skillSelect = el('select', { attrs: { 'aria-label': 'Their skill' } }) as HTMLSelectElement;
    const theirs = mainSkill(damaging, theirSkill[build.id]);
    for (const s of damaging) skillSelect.append(new Option(`${s.name} (${whole(damageOf(s))} DPS)`, s.name, false, s.name === theirs?.name));
    skillSelect.addEventListener('change', () => { theirSkill[build.id] = skillSelect.value; renderCompare(); });

    const head = el('div', { class: 'bc-head' },
      el('label', {}, el('span', { class: 'note' }, 'Build '), select),
      damaging.length > 1 ? el('label', {}, el('span', { class: 'note' }, 'Their skill '), skillSelect) : undefined);

    if (!sheet) {
      box.replaceChildren(el('h2', {}, build.name), head, el('p', { class: 'note' }, `${who(them)}. Import your character on the Character tab to see it next to yours.`));
      return;
    }
    const you = summaryOfSheet(sheet);
    const yourSkillName = getSettings().mainSkills[sheet.character.name];
    const yours = mainSkill(you.skills.filter((s) => damageOf(s) > 0), yourSkillName);
    const rows = compareRows(you, them, yourSkillName, theirs?.name);
    const table = el('table', { class: 'bc-table' },
      el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, sheet.character.name), el('th', {}, build.name), el('th', {}, 'Difference'))),
      el('tbody', {}, ...rows.map((r) => el('tr', {},
        el('th', {}, r.label),
        el('td', { class: r.ahead === 'you' ? 'you' : undefined }, whole(r.you, r.unit)),
        el('td', { class: r.ahead === 'them' ? 'them' : undefined }, whole(r.them, r.unit)),
        diffCell(r)))));
    box.replaceChildren(
      el('h2', {}, `You and ${build.name}`), head,
      el('p', { class: 'note' }, `You: ${who(you)}. Them: ${who(them)}. Numbers from Path of Building, with each build's own configuration.`),
      table,
      el('div', { class: 'bc-lists' },
        lists('Uniques', you.uniques, them.uniques, 'Neither wears a unique.'),
        lists('Keystones', you.keystones, them.keystones, 'Neither has a keystone.'),
        lists(`Supports${yours || theirs ? ` (${[yours?.name, theirs?.name].filter((n, i, a) => n && a.indexOf(n) === i).join(' / ')})` : ''}`,
          supportsOf(yours), supportsOf(theirs), 'No supports on the main skills.')));
  };

  const renderSide = () => {
    $<HTMLButtonElement>('bc-add').disabled = !!state.working;
    $('bc-status').textContent = state.working ? 'Working it out with Path of Building…' : state.problem ?? '';
    $('bc-status').classList.toggle('bad', !state.working && !!state.problem);
    const sheet = character?.sheet;
    const skill = sheet && mainSkill(sheet.skills.filter((s) => damageOf(s) > 0), getSettings().mainSkills[sheet.character.name]);
    const asc = sheet?.character.ascendancy;
    $('bc-ninja').textContent = asc ? `Browse ${asc}${skill ? ` ${skill.name}` : ''} builds on poe.ninja` : 'Browse builds on poe.ninja';
    $('bc-list').replaceChildren(...state.builds.map((b) => {
      const name = el('button', { class: `plain bc-name${b.id === picked ? ' on' : ''}`, onclick: () => { picked = b.id; render(); } }, b.name);
      const rename = el('button', { class: 'plain', title: 'Rename', onclick: () => {
        const input = el('input', { attrs: { 'aria-label': 'Build name', maxlength: '80' } }) as HTMLInputElement;
        input.value = b.name;
        const done = () => { void api.renameBuild(b.id, input.value); };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') render(); });
        input.addEventListener('blur', done);
        name.replaceWith(input);
        input.focus();
        input.select();
      } }, 'Rename');
      const remove = el('button', { class: 'plain', title: 'Remove', onclick: () => void api.removeBuild(b.id) }, 'Remove');
      const source = /^https?:/.test(b.source)
        ? el('button', { class: 'plain', title: b.source, onclick: () => void api.openExternal(b.source) }, 'Open')
        : undefined;
      return el('li', {}, name, el('span', { class: 'note' }, `${who(b.summary)}, added ${day(b.addedAt)}`), el('span', { class: 'bc-actions' }, source, rename, remove));
    }));
    $('bc-list-head').hidden = !state.builds.length;
  };

  const render = () => { renderCompare(); renderSide(); };

  $('bc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $<HTMLTextAreaElement>('bc-code');
    const name = $<HTMLInputElement>('bc-build-name');
    try {
      const r = await api.addBuild(text.value, name.value);
      if (r.error) {
        state = { ...state, problem: r.error };
        renderSide();
        return;
      }
      if (r.id) picked = r.id;
      text.value = '';
      name.value = '';
      render();
    } catch (err) {
      state = { ...state, working: false, problem: errorText(err) };
      renderSide();
    }
  });
  $('bc-ninja').addEventListener('click', () => {
    const sheet = character?.sheet;
    const skill = sheet && mainSkill(sheet.skills.filter((s) => damageOf(s) > 0), getSettings().mainSkills[sheet.character.name]);
    void api.openExternal(ninjaBuildsUrl(sheet?.character.league, sheet?.character.ascendancy, skill?.name));
  });

  api.onBuilds((next) => { state = next; render(); });
  api.onCharacter((next) => { character = next; render(); });
  return () => {
    void Promise.all([api.getBuilds(), api.getCharacter()]).then(([b, c]) => { state = b; character = c; render(); });
  };
}
