// The Character tab: the character last imported in Path of Building (PoE2), with PoB's numbers (src/main/character.ts).
import { damageOf, gearCaption, mainSkill, slotName, tips, type CharacterSheet, type CharacterState, type GearItem, type PobSkill } from '../shared/character.ts';
import { VERDICTS, type Compared } from '../shared/compare.ts';
import { compareDetails } from './compare.ts';
import { $, api, el, errorText, format, icon } from './dom.ts';

const POB_SITE = 'https://pathofbuilding.community/';
const whole = (v?: number) => (v === undefined ? '–' : Math.round(v).toLocaleString('en-US'));
const pct = (v?: number) => (v === undefined ? '–' : `${format(v)}%`);
const when = (ms: number) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function skillFacts(s: PobSkill): string[] {
  const facts: string[] = [];
  if (s.minionDps && !s.dps) facts.push('minion damage');
  if (s.hit) facts.push(`${whole(s.hit)} a hit`);
  if (s.speed) facts.push(`${format(s.speed)} ${s.attack ? 'attacks' : s.spell ? 'casts' : 'uses'} a second`);
  if (s.crit) facts.push(`${format(s.crit)}% crit${s.critMulti ? `, ×${format(s.critMulti)}` : ''}`);
  if (s.attack && s.hitChance !== undefined) facts.push(`hits ${format(s.hitChance)}%`);
  const dots = [['ignite', s.ignite], ['bleeding', s.bleed], ['poison', s.poison]].filter(([, v]) => (v as number) > 0);
  for (const [name, v] of dots) facts.push(`${whole(v as number)} ${name} DPS`);
  if (s.manaCost) facts.push(`${whole(s.manaCost)} mana`);
  return facts;
}

/** Where each slot sits, laid out like the game's character screen: [slot, grid-area as row / column / row end / column end]. */
const DOLL: [string, string][] = [
  ['Weapon', '1 / 1 / 5 / 3'], ['Helm', '1 / 4 / 3 / 6'], ['Amulet', '2 / 6 / 3 / 7'], ['Offhand', '1 / 7 / 5 / 9'],
  ['Ring', '4 / 3 / 5 / 4'], ['BodyArmour', '3 / 4 / 6 / 6'], ['Ring2', '4 / 6 / 5 / 7'],
  ['Gloves', '5 / 1 / 7 / 3'], ['Belt', '6 / 4 / 7 / 6'], ['Boots', '5 / 7 / 7 / 9'],
];
const EMPTY: Record<string, string> = {
  Weapon: 'Weapon', Offhand: 'Off hand', Weapon2: 'Weapon', Offhand2: 'Off hand', Helm: 'Helmet', Amulet: 'Amulet',
  Ring: 'Ring', Ring2: 'Ring', BodyArmour: 'Body armour', Gloves: 'Gloves', Belt: 'Belt', Boots: 'Boots',
};
/** A mark on the slot as well as its colour: up, down, both ways, level. */
const VERDICT_MARK = { better: '▲', worse: '▼', mixed: '◆', same: '=' };

const ago = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} minute${minutes === 1 ? '' : 's'} ago` : `at ${when(at)}`;
};

/** One slot: the item's art, its DPS or defences above it, and how a compared item would do there. */
function slotBox(slot: string, area: string, g: GearItem | undefined, compare?: { v: Compared['slots'][number]; best: boolean }): HTMLElement {
  const caption = g ? gearCaption(g) : '';
  const box = el('div', {
    class: `slot${g ? ` r-${g.rarity.toLowerCase()}` : ' empty'}${compare ? ` v-${compare.v.verdict}${compare.best ? ' best' : ''}` : ''}`,
    attrs: { 'data-slot': slot, ...(g ? { tabindex: '0', 'aria-label': `${slotName(slot)}: ${g.name}` } : {}) },
  },
  caption ? el('span', { class: 'slot-caption' }, caption) : undefined,
  g?.icon ? el('img', { attrs: { src: g.icon, alt: '', draggable: 'false' } }) : undefined,
  !g ? el('span', { class: 'slot-empty' }, EMPTY[slot] ?? '') : undefined,
  !g?.icon && g ? el('span', { class: 'slot-empty' }, g.name) : undefined,
  compare ? el('span', { class: 'slot-verdict', title: VERDICTS[compare.v.verdict] }, VERDICT_MARK[compare.v.verdict]) : undefined);
  if (area) box.style.gridArea = area;
  if (g?.w && g.h) box.style.setProperty('--ratio', String(g.w / g.h));
  return box;
}

/** The item as the game's tooltip shows it. */
function itemTip(g: GearItem): HTMLElement[] {
  const parts: HTMLElement[] = [];
  const section = (...children: (Node | string | undefined | false)[]) => {
    const kids = children.filter(Boolean);
    if (kids.length) parts.push(el('div', { class: 'tip-section' }, ...kids));
  };
  parts.push(el('div', { class: 'tip-head' },
    el('p', { class: 'tip-name' }, g.name),
    !g.name.includes(g.base) ? el('p', { class: 'tip-name' }, g.base) : undefined));
  const w = g.weapon;
  section(
    g.itemClass ? el('p', { class: 'tip-muted' }, g.itemClass) : undefined,
    ...g.properties.map((p) => el('p', {}, p.value ? el('span', { class: 'tip-muted' }, `${p.name}: `) : '',
      el('span', { class: p.augmented ? 'tip-aug' : undefined }, p.value || p.name))),
    w ? el('p', { class: 'tip-dps' }, [
      w.pdps ? `${whole(w.pdps)} physical` : '', w.edps ? `${whole(w.edps)} elemental` : '', w.cdps ? `${whole(w.cdps)} chaos` : '',
    ].filter(Boolean).join(' · ') + `, ${whole(w.dps)} DPS in all`) : undefined);
  section(
    g.requirements ? el('p', {}, el('span', { class: 'tip-muted' }, 'Requires '), g.requirements) : undefined,
    g.ilvl ? el('p', {}, el('span', { class: 'tip-muted' }, 'Item level: '), String(g.ilvl)) : undefined,
    g.socketed?.length ? el('p', {}, el('span', { class: 'tip-muted' }, 'Sockets: '), g.socketed.join(', ')) : undefined);
  const mods = (kinds: string[]) => g.mods.filter((m) => kinds.includes(m.kind)).map((m) => el('p', { class: `mod-${m.kind}` }, m.text));
  section(...mods(['enchant']));
  section(...mods(['rune']));
  section(...mods(['implicit']));
  section(...mods(['fractured', 'explicit', 'desecrated', 'crafted']));
  section(...(g.skills ?? []).map((s) => el('p', { class: 'tip-skill' }, `Grants skill: ${s}`)));
  section(g.corrupted ? el('p', { class: 'tip-corrupted' }, 'Corrupted') : undefined);
  return parts;
}

let tipGear: Map<string, GearItem> = new Map();

/** Shows an item's tooltip while the mouse is over it, or it has keyboard focus, beside it like the game does. */
function setupTip() {
  const tip = $('item-tip');
  const show = (box: HTMLElement) => {
    const g = tipGear.get(box.dataset.slot ?? '');
    if (!g) return;
    tip.className = `item-tip r-${g.rarity.toLowerCase()}`;
    tip.replaceChildren(...itemTip(g));
    tip.hidden = false;
    const r = box.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const right = r.right + 10 + t.width <= innerWidth - 8;
    const x = right ? r.right + 10 : Math.max(8, r.left - 10 - t.width);
    const y = Math.max(8, Math.min(r.top, innerHeight - t.height - 8));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  const hide = () => { tip.hidden = true; };
  for (const id of ['char-doll', 'char-flasks']) {
    const root = $(id);
    root.addEventListener('mouseover', (e) => {
      const box = (e.target as HTMLElement).closest<HTMLElement>('.slot');
      if (box) show(box); else hide();
    });
    root.addEventListener('mouseleave', hide);
    root.addEventListener('focusin', (e) => { const box = (e.target as HTMLElement).closest<HTMLElement>('.slot'); if (box) show(box); });
    root.addEventListener('focusout', hide);
  }
  $('character').addEventListener('scroll', hide, true);
}

function defenceRows(s: Record<string, number>): HTMLElement[] {
  const row = (name: string, value: string, extra?: string, bad = false) =>
    el('tr', { class: bad ? 'bad' : undefined }, el('th', {}, name), el('td', {}, value), el('td', { class: 'note' }, extra ?? ''));
  const rows = [
    row('Life', whole(s.Life), s.LifeUnreserved !== undefined && s.LifeUnreserved < s.Life ? `${whole(s.LifeUnreserved)} free` : undefined),
    row('Energy shield', whole(s.EnergyShield)),
    row('Mana', whole(s.Mana), s.ManaRegenRecovery ? `${format(s.ManaRegenRecovery)} a second` : undefined),
    row('Spirit', s.Spirit ? `${whole(s.SpiritUnreserved)} free` : '0', s.Spirit ? `of ${whole(s.Spirit)}` : undefined, (s.SpiritUnreserved ?? 0) < 0),
    row('Armour', whole(s.Armour), s.PhysicalDamageReduction ? `${pct(s.PhysicalDamageReduction)} less physical` : undefined),
    row('Evasion', whole(s.Evasion), s.EvadeChance ? `${pct(s.EvadeChance)} to evade` : undefined),
  ];
  if (s.BlockChance) rows.push(row('Block', pct(s.BlockChance)));
  if (s.DeflectChance) rows.push(row('Deflect', pct(s.DeflectChance)));
  if (s.EffectiveMovementSpeedMod) rows.push(row('Movement speed', `${s.EffectiveMovementSpeedMod >= 1 ? '+' : ''}${format((s.EffectiveMovementSpeedMod - 1) * 100)}%`));
  if (s.TotalEHP) rows.push(row('Effective health', whole(s.TotalEHP), 'PoB\'s estimate'));
  return rows;
}

function resistRows(s: Record<string, number>): HTMLElement[] {
  return ['Fire', 'Cold', 'Lightning', 'Chaos'].map((e) => {
    const res = s[`${e}Resist`] ?? 0;
    const max = s[`${e}ResistMax`] ?? 75;
    const over = s[`${e}ResistOverCap`] ?? 0;
    const under = res < max && (e !== 'Chaos' || res < 0);
    return el('tr', { class: under ? 'bad' : res >= max ? 'capped' : undefined },
      el('th', {}, e), el('td', {}, `${res}%`),
      el('td', { class: 'note' }, res >= max ? (over > 0 ? `capped, ${over}% over` : 'capped') : `${max - res} under ${max}%`));
  });
}

export function setupCharacter(getSettings: () => { pobPath: string; mainSkills: Record<string, string>; hotkeys: { check: string } }, save: (patch: { pobPath?: string; mainSkills?: Record<string, string> }) => Promise<void>) {
  let state: CharacterState | undefined;
  let compared: Compared | undefined;
  let comparing = false;
  let compareProblem = '';
  let weaponSet = 1;

  const render = () => {
    if (!state) return;
    const sheet = state.sheet;
    $('char-empty').hidden = !!sheet;
    $('char-body').hidden = !sheet;
    $('char-status').textContent = state.working ? 'Working it out with Path of Building…' : state.problem ?? (sheet
      ? `Imported in Path of Building on ${when(sheet.importedAt)}. Worked out with PoB ${sheet.pob}.` : '');
    $('char-status').classList.toggle('bad', !!state.problem);
    // Before the first import, say what Toolbelt is waiting for, so it's clear it found Path of Building.
    const waiting = !sheet && !state.working && !state.problem && state.pobDir
      ? state.hint ?? `Found Path of Building in ${state.pobDir}. Waiting for you to import a character there…` : '';
    $('char-empty-status').textContent = waiting || $('char-status').textContent;
    $('char-empty-status').classList.toggle('bad', !!state.problem);
    $<HTMLButtonElement>('char-refresh').disabled = !state.pobDir || state.working || !sheet;
    for (const id of ['char-open-pob', 'char-empty-open']) $(id).hidden = !state.pobDir;
    $('char-get-pob').hidden = !!state.pobDir;
    if (document.activeElement !== $('char-path')) $<HTMLInputElement>('char-path').value = getSettings().pobPath;
    if (!sheet) return;
    renderSheet(sheet);
  };

  const renderSheet = (sheet: CharacterSheet) => {
    const c = sheet.character;
    $('char-name').textContent = c.name;
    $('char-class').textContent = [c.ascendancy && c.ascendancy !== c.class ? `${c.ascendancy} (${c.class})` : c.class, c.level ? `level ${c.level}` : '', c.league ?? ''].filter(Boolean).join(' · ');

    const chosen = getSettings().mainSkills[c.name];
    const damaging = sheet.skills.filter((s) => damageOf(s) > 0);
    const main = mainSkill(damaging, chosen);
    const select = $<HTMLSelectElement>('char-skill');
    select.replaceChildren(...damaging.map((s) => {
      const option = el('option', {}, `${s.name}${s.minionDps && !s.dps ? ' (minions)' : ''}: ${whole(damageOf(s))} DPS`);
      option.value = s.name;
      return option;
    }));
    select.disabled = damaging.length < 2;
    $('char-skill-box').hidden = !main;
    if (main) {
      select.value = main.name;
      $('char-dps').textContent = whole(damageOf(main));
      $('char-dps-kind').textContent = main.minionDps && !main.dps ? 'minion DPS' : 'DPS';
      $('char-facts').textContent = skillFacts(main).join(' · ');
      const gems = main.gems.filter((g) => !g.support);
      const supports = main.gems.filter((g) => g.support);
      $('char-gems').replaceChildren(
        main.label !== main.name ? el('span', { class: 'note' }, 'From ') : '',
        ...gems.map((g) => el('span', { class: 'gem' }, g.name, g.level ? el('span', { class: 'note' }, ` level ${g.level}`) : undefined)),
        supports.length ? el('span', { class: 'note' }, ` with ${supports.map((g) => g.name).join(', ')}`) : el('span', { class: 'note' }, ' with no supports'));
    }
    $('char-no-damage').hidden = !!main;

    const list = tips(sheet, main);
    $('char-tips').replaceChildren(...(list.length ? list.map((t) => el('li', { class: t.level },
      el('p', { class: 'tip-title' }, el('span', { class: 'tip-mark' }, t.level === 'fix' ? 'Fix' : 'Could improve'), t.title),
      el('p', { class: 'note' }, t.detail))) : [el('li', { class: 'none' }, 'Nothing obvious. Resistances are capped, attributes are met and every slot has an item.')]));

    $('char-defences').replaceChildren(...defenceRows(sheet.stats));
    $('char-resists').replaceChildren(...resistRows(sheet.stats));
    const s = sheet.stats;
    $('char-attributes').textContent = `Strength ${whole(s.Str)}, Dexterity ${whole(s.Dex)}, Intelligence ${whole(s.Int)}`;

    renderDoll(sheet);
  };

  const renderDoll = (sheet: CharacterSheet) => {
    const hasSecond = sheet.gear.some((g) => /^(Weapon|Offhand)2$/.test(g.slot));
    if (!hasSecond) weaponSet = 1;
    $('char-sets').hidden = !hasSecond;
    for (const b of $('char-sets').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.set) === weaponSet));
    const verdicts = new Map((compared?.slots ?? []).map((v, i) => [v.slot, { v, best: i === 0 }]));
    const bySlot = new Map(sheet.gear.map((g) => [g.slot, g]));
    tipGear = bySlot;
    const second = weaponSet === 2 ? '2' : '';
    $('char-doll').replaceChildren(...DOLL.map(([slot, area]) => {
      const id = /^(Weapon|Offhand)$/.test(slot) ? `${slot}${second}` : slot;
      return slotBox(id, area, bySlot.get(id), verdicts.get(id));
    }));
    const flasks = sheet.gear.filter((g) => /^Flask/.test(g.slot));
    $('char-flasks').replaceChildren(...flasks.map((g) => slotBox(g.slot, '', g, verdicts.get(g.slot))));
    renderCompare();
  };

  const renderCompare = () => {
    const box = $('char-compare');
    const key = getSettings().hotkeys.check;
    const how = el('p', { class: 'note' }, key ? `In game, hover an item and press ${key} to price-check it, or press Ctrl+C and paste it here with Ctrl+V.`
      : 'In game, hover an item and press Ctrl+C, then paste it here with Ctrl+V.');
    if (comparing) {
      box.replaceChildren(el('h3', {}, 'Compare an item'), el('p', {}, 'Comparing with your gear…'));
      return;
    }
    if (!compared) {
      box.replaceChildren(el('h3', {}, 'Compare an item'), how,
        el('p', { class: 'note' }, 'Path of Building works out what it changes in each slot it fits, and the slot lights up here.'),
        ...(compareProblem ? [el('p', { class: 'note bad' }, compareProblem)] : []));
      return;
    }
    const c = compared;
    box.replaceChildren(
      el('div', { class: 'compare-title' },
        el('h3', { class: `r-${c.item.rarity.toLowerCase()}` }, c.item.name || 'Item'),
        el('button', { class: 'plain', title: 'Clear', attrs: { 'aria-label': 'Clear the comparison' }, onclick: () => { compared = undefined; compareProblem = ''; render(); } }, icon('close'))),
      el('p', { class: 'note' }, `Compared ${ago(c.at)}${c.skill ? `, with ${c.skill} as your main skill` : ''}.`),
      ...(c.slots.length ? compareDetails(c) : [el('p', { class: 'note' }, 'Path of Building found no slot for this on your character.')]),
      compareProblem ? el('p', { class: 'note bad' }, compareProblem) : how);
  };

  /** A new comparison. A weapon's shows on the weapon set it was compared with. */
  const show = (c: Compared) => {
    compared = c;
    compareProblem = '';
    const slot = c.slots[0]?.slot ?? '';
    if (/^(Weapon|Offhand)2?$/.test(slot)) weaponSet = slot.endsWith('2') ? 2 : 1;
  };

  const compareText = async (text: string) => {
    comparing = true;
    compareProblem = '';
    renderCompare();
    try {
      const result = await api.compareItem(text);
      if (result.error) compareProblem = result.error;
      else show(result);
    } catch (err) {
      compareProblem = errorText(err);
    }
    comparing = false;
    render();
  };

  // Paste an item copied in game to compare it.
  document.addEventListener('paste', (e) => {
    if (!$('character').classList.contains('on') || !state?.sheet || (e.target as HTMLElement).closest('input, textarea, select')) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!/^(Item Class|Rarity): /m.test(text)) return;
    e.preventDefault();
    void compareText(text);
  });
  $('char-sets').addEventListener('click', (e) => {
    const set = Number((e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.set);
    if (!set || !state?.sheet) return;
    weaponSet = set;
    renderDoll(state.sheet);
  });
  setupTip();
  api.onCompared((c) => { show(c); render(); });
  void api.getCompared().then((c) => { if (c && !compared) { show(c); render(); } });

  $('char-skill').addEventListener('change', () => {
    const name = state?.sheet?.character.name;
    if (!name) return;
    void save({ mainSkills: { ...getSettings().mainSkills, [name]: $<HTMLSelectElement>('char-skill').value } }).then(render);
  });
  $('char-refresh').addEventListener('click', () => void api.refreshCharacter());
  for (const id of ['char-open-pob', 'char-empty-open']) {
    $(id).addEventListener('click', () => void api.openPob().catch((err) => { $('char-status').textContent = errorText(err); }));
  }
  $('char-get-pob').addEventListener('click', () => void api.openExternal(POB_SITE));
  $('char-path-form').addEventListener('submit', (e) => {
    e.preventDefault();
    void save({ pobPath: $<HTMLInputElement>('char-path').value.trim() });
  });
  $('char-find-pob').addEventListener('click', () => void api.choosePob().then((dir) => {
    if (dir) return save({ pobPath: dir });
  }).catch((err) => { $('char-empty-status').textContent = errorText(err); }));
  api.onCharacter((next) => { state = next; render(); });
  // Each time the tab is shown: Path of Building may have been installed or opened since.
  return () => {
    void api.getCharacter().then((next) => { state = next; render(); });
    void api.findCharacter().then((next) => { state = next; render(); }).catch((err) => console.error(err));
  };
}
