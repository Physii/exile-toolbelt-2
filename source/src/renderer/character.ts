// The Character tab: the character last imported in Path of Building (PoE2), with PoB's numbers (src/main/character.ts).
import { damageOf, mainSkill, slotName, tips, type CharacterSheet, type CharacterState, type GearItem, type PobSkill } from '../shared/character.ts';
import { $, api, el, errorText, format } from './dom.ts';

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

function gearRow(g: GearItem, weapon = false): HTMLElement {
  const w = g.weapon;
  const facts = w ? [
    w.pdps ? `${whole(w.pdps)} physical DPS` : '', w.edps ? `${whole(w.edps)} elemental` : '', w.cdps ? `${whole(w.cdps)} chaos` : '',
    `${format(w.aps)} a second`, w.crit ? `${format(w.crit)}% crit` : '',
  ].filter(Boolean) : g.properties.filter((p) => p.value && !/^Quality$/.test(p.name)).map((p) => `${p.value} ${p.name.toLowerCase()}`);
  return el('li', { class: `gear r-${g.rarity.toLowerCase()}${weapon ? ' weapon' : ''}` },
    g.icon ? el('img', { class: 'gear-icon', attrs: { src: g.icon, alt: '' } }) : el('span', { class: 'gear-icon' }),
    el('div', { class: 'gear-text' },
      el('p', { class: 'gear-slot note' }, slotName(g.slot)),
      el('p', { class: 'gear-name' }, g.name, !g.name.includes(g.base) ? el('span', { class: 'note' }, ` ${g.base}`) : undefined),
      facts.length ? el('p', { class: 'gear-facts' }, facts.join(' · ')) : undefined,
      el('ul', { class: 'gear-mods' }, ...g.mods.map((m) => el('li', { class: `mod-${m.kind}` }, m.text)))));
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

export function setupCharacter(getSettings: () => { pobPath: string; mainSkills: Record<string, string> }, save: (patch: { pobPath?: string; mainSkills?: Record<string, string> }) => Promise<void>) {
  let state: CharacterState | undefined;

  const render = () => {
    if (!state) return;
    const sheet = state.sheet;
    $('char-empty').hidden = !!sheet;
    $('char-body').hidden = !sheet;
    $('char-status').textContent = state.working ? 'Working it out with Path of Building…' : state.problem ?? (sheet
      ? `Imported in Path of Building on ${when(sheet.importedAt)}. Worked out with PoB ${sheet.pob}.` : '');
    $('char-status').classList.toggle('bad', !!state.problem);
    $('char-empty-status').textContent = $('char-status').textContent;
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

    const weapons = sheet.gear.filter((g) => /^(Weapon|Offhand)2?$/.test(g.slot));
    $('char-weapons').replaceChildren(...(weapons.length ? weapons.map((g) => gearRow(g, true)) : [el('li', { class: 'note' }, 'No weapon equipped.')]));
    $('char-gear').replaceChildren(...sheet.gear.filter((g) => !/^(Weapon|Offhand)2?$/.test(g.slot)).map((g) => gearRow(g)));
  };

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
  api.onCharacter((next) => { state = next; render(); });
  return () => void api.getCharacter().then((next) => { state = next; render(); });
}
