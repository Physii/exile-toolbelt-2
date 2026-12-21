// The item workbench and upgrade finder on the Character tab: what each mod on an item is worth, what its highest roll
// or a better tier would add, and what fills its open affixes, all as Path of Building works it out
// (src/shared/workbench.ts, static/pob/character.lua).
import { slotName } from '../shared/character.ts';
import {
  deltas, findTier, gain, openAffixes, pctText, probes, rankUpgrades, rollLine,
  type AffixType, type Delta, type Edit, type ItemMods, type Probe, type Tried, type TriedResult, type Upgrade,
} from '../shared/workbench.ts';
import { api, el, errorText, icon } from './dom.ts';

/** Gear the finder looks at: what's worn now. The second weapon set isn't used, so it changes nothing. */
const FINDER_SLOTS = ['Weapon', 'Offhand', 'Helm', 'BodyArmour', 'Gloves', 'Boots', 'Amulet', 'Ring', 'Ring2', 'Belt'];

interface Working { set: Map<number, { id: string; roll: number }>; remove: Set<number>; add: { id: string; roll: number }[] }
const emptyEdit = (): Working => ({ set: new Map(), remove: new Set(), add: [] });
const toEdit = (w: Working): Edit => ({
  remove: [...w.remove], set: [...w.set].map(([i, v]) => ({ i, ...v })), add: w.add.map((a) => ({ ...a })),
});
const changed = (w: Working) => !!(w.set.size || w.remove.size || w.add.length);

/** The two numbers that matter most in a list of changes, as text. */
const topText = (list: Delta[], n = 2) => list.slice(0, n).map((d) => d.text).join(' · ');

export function createBench(options: {
  root: HTMLElement;
  /** A key for the character and main skill, so a new import or skill throws away what was worked out. */
  key: () => string;
  /** Only tiers an item of the item's level can roll. */
  capped: () => boolean;
  /** Something changed that the page shows (the slot picked, or the finder's progress). */
  changed: () => void;
}) {
  const modsCache = new Map<string, ItemMods>();
  const probeCache = new Map<string, { list: Probe[]; tried: Tried }>();
  let cacheKey = '';
  const fresh = () => {
    if (cacheKey !== options.key()) {
      cacheKey = options.key();
      modsCache.clear();
      probeCache.clear();
    }
  };

  async function modsOf(slot: string): Promise<ItemMods> {
    fresh();
    const had = modsCache.get(slot);
    if (had) return had;
    const answer = await api.characterMods(slot);
    if ('error' in answer && answer.error) throw new Error(answer.error);
    modsCache.set(slot, answer as ItemMods);
    return answer as ItemMods;
  }

  async function probesOf(slot: string, info: ItemMods) {
    fresh();
    const key = `${slot}|${options.capped()}`;
    const had = probeCache.get(key);
    if (had) return had;
    const list = probes(info, options.capped() ? info.item.ilvl : undefined);
    const tried = list.length ? await api.characterTry(slot, list.map((p) => p.edit)) : { before: {}, results: [] };
    if (tried.error) throw new Error(tried.error);
    const out = { list, tried };
    probeCache.set(key, out);
    return out;
  }

  // ---- The workbench: one item ----

  let slot: string | undefined;
  let info: ItemMods | undefined;
  let probed: { list: Probe[]; tried: Tried } | undefined;
  let problem = '';
  let loading = false;
  let work = emptyEdit();
  let result: { before?: Partial<Record<string, number>>; after?: TriedResult; error?: string } | undefined;
  let tryTimer: ReturnType<typeof setTimeout> | undefined;
  let tryRun = 0;

  async function open(next: string, edit?: Edit) {
    slot = next;
    info = undefined;
    probed = undefined;
    problem = '';
    result = undefined;
    work = emptyEdit();
    for (const i of edit?.remove ?? []) work.remove.add(i);
    for (const s of edit?.set ?? []) work.set.set(s.i, { id: s.id, roll: s.roll });
    for (const a of edit?.add ?? []) work.add.push({ ...a });
    loading = true;
    render();
    options.root.scrollIntoView({ block: 'nearest' });
    try {
      info = await modsOf(next);
      if (slot !== next) return;
      render();
      probed = await probesOf(next, info);
    } catch (err) {
      if (slot === next) problem = errorText(err);
    }
    if (slot !== next) return;
    loading = false;
    render();
    if (changed(work)) tryNow();
  }

  function close() {
    slot = undefined;
    render();
    options.changed();
  }

  /** Works out the item with the changes made so far, a moment after the last one. */
  function tryNow() {
    clearTimeout(tryTimer);
    if (!slot || !info || !changed(work)) {
      result = undefined;
      render();
      return;
    }
    const run = ++tryRun;
    const at = slot;
    tryTimer = setTimeout(async () => {
      try {
        const tried = await api.characterTry(at, [{ ...toEdit(work), lines: true }]);
        if (run !== tryRun) return;
        result = tried.error ? { error: tried.error } : { before: tried.before, after: tried.results?.[0] };
      } catch (err) {
        if (run === tryRun) result = { error: errorText(err) };
      }
      render();
    }, 150);
  }

  /** What one probe changed, from the before numbers. */
  const probeResult = (p: Probe) => {
    if (!probed?.tried.results) return undefined;
    const r = probed.tried.results[probed.list.indexOf(p)];
    return r && !r.error ? r : undefined;
  };

  function tierSelect(familyKey: string | undefined, id: string, onPick: (id: string) => void): HTMLElement {
    const family = info?.families.find((f) => f.key === familyKey);
    const select = el('select', { attrs: { 'aria-label': 'Tier' } });
    if (!family) {
      select.append(el('option', {}, '–'));
      select.disabled = true;
      return select;
    }
    const ilvl = info?.item.ilvl;
    family.tiers.forEach((t, i) => {
      const option = el('option', {}, `T${i + 1} · item level ${t.level}${ilvl !== undefined && t.level > ilvl ? ' (higher than this item)' : ''}: ${t.lines.join(', ')}`);
      option.value = t.id;
      select.append(option);
    });
    select.value = id;
    select.addEventListener('change', () => onPick(select.value));
    return select;
  }

  function rollInput(value: number, onInput: (roll: number) => void, disabled = false): HTMLElement {
    const input = el('input', { type: 'range', attrs: { min: '0', max: '100', step: '1', 'aria-label': 'Roll' } });
    input.value = String(Math.round(value * 100));
    input.disabled = disabled;
    const label = el('span', { class: 'bench-roll-value' }, disabled ? 'fixed' : `${input.value}%`);
    input.addEventListener('input', () => {
      label.textContent = `${input.value}%`;
      onInput(Number(input.value) / 100);
    });
    return el('span', { class: 'bench-roll' }, input, label);
  }

  /** The lines a mod shows with its current changes. */
  function shownLines(i: number): string[] {
    const mod = info!.mods[i];
    const set = work.set.get(i);
    if (!set) return mod.lines;
    const tier = findTier(info!, set.id);
    return tier ? tier.family.tiers[tier.tier - 1].lines.map((l) => rollLine(l, set.roll)) : mod.lines;
  }

  function modRow(i: number): HTMLElement {
    const mod = info!.mods[i];
    const removed = work.remove.has(i);
    const set = work.set.get(i);
    const id = set?.id ?? mod.id;
    const roll = set?.roll ?? mod.roll ?? 0.5;
    const tier = findTier(info!, id);
    const worth = probed?.list.find((p) => p.kind === 'worth' && p.mod === i);
    const max = probed?.list.find((p) => p.kind === 'max' && p.mod === i);
    const worthResult = worth && probeResult(worth);
    const maxResult = max && probeResult(max);
    const before = probed?.tried.before;
    const row = el('div', { class: `bench-mod${removed ? ' removed' : ''}${set ? ' edited' : ''}${mod.kind === 'fractured' ? ' fractured' : ''}` },
      el('div', { class: 'bench-line' },
        el('span', { class: 'affix', title: mod.type ?? 'Other' }, mod.type ? mod.type[0] : '·'),
        el('span', { class: `mod-${mod.kind}` }, shownLines(i).join(', ') || '(not found on the item)'),
        tier ? el('span', { class: 'bench-tier' }, `T${tier.tier} of ${tier.family.tiers.length}`) : undefined,
        mod.editable ? el('button', {
          class: 'plain', title: removed ? 'Put it back' : 'Take it off',
          attrs: { 'aria-label': removed ? 'Put this mod back' : 'Take this mod off' },
          onclick: () => { if (removed) work.remove.delete(i); else { work.remove.add(i); work.set.delete(i); } render(); tryNow(); },
        }, removed ? '↺' : icon('close')) : undefined),
      el('div', { class: 'bench-numbers' },
        el('span', {}, el('span', { class: 'note' }, 'Gives '), worthResult && before ? topText(deltas(worthResult, before)) || 'nothing PoB measures' : loading ? '…' : '–'),
        maxResult && before ? el('span', {}, el('span', { class: 'note' }, 'Highest roll '), topText(deltas(before, maxResult)) || 'no change') : undefined));
    if (mod.editable && !removed && mod.kind !== 'fractured') {
      row.append(el('div', { class: 'bench-controls' },
        tierSelect(mod.family, id, (next) => { work.set.set(i, { id: next, roll }); render(); tryNow(); }),
        rollInput(roll, (r) => {
          work.set.set(i, { id, roll: r });
          const line = row.querySelector('.bench-line > span:nth-child(2)');
          if (line) line.textContent = shownLines(i).join(', ');
          tryNow();
        }, mod.roll === undefined && !set)));
    }
    return row;
  }

  function addedRow(a: { id: string; roll: number }, n: number): HTMLElement {
    const tier = findTier(info!, a.id);
    const lines = tier ? tier.family.tiers[tier.tier - 1].lines.map((l) => rollLine(l, a.roll)) : [a.id];
    const row = el('div', { class: 'bench-mod added' },
      el('div', { class: 'bench-line' },
        el('span', { class: 'affix', title: tier?.family.type }, tier ? tier.family.type[0] : '+'),
        el('span', { class: 'mod-explicit' }, lines.join(', ')),
        tier ? el('span', { class: 'bench-tier' }, `T${tier.tier} of ${tier.family.tiers.length}`) : undefined,
        el('button', { class: 'plain', title: 'Remove', attrs: { 'aria-label': 'Remove this mod' }, onclick: () => { work.add.splice(n, 1); render(); tryNow(); } }, icon('close'))),
      el('div', { class: 'bench-controls' },
        tierSelect(tier?.family.key, a.id, (next) => { a.id = next; render(); tryNow(); }),
        rollInput(a.roll, (r) => {
          a.roll = r;
          const line = row.querySelector('.bench-line > span:nth-child(2)');
          if (line && tier) line.textContent = tier.family.tiers[tier.tier - 1].lines.map((l) => rollLine(l, r)).join(', ');
          tryNow();
        })));
    return row;
  }

  /** A list of the mods that could go in an open prefix or suffix, best for DPS first. */
  function addPicker(type: AffixType): HTMLElement {
    const select = el('select', { attrs: { 'aria-label': `Add a ${type.toLowerCase()}` } });
    select.append(el('option', { attrs: { value: '' } }, `Add a ${type.toLowerCase()}…`));
    const before = probed?.tried.before;
    const candidates = (probed?.list ?? []).filter((p) => p.kind === 'add' && p.family?.type === type && !work.add.some((a) => findTier(info!, a.id)?.family === p.family))
      .map((p) => ({ p, r: probeResult(p) }))
      .sort((x, y) => gain(before, y.r).damage - gain(before, x.r).damage || gain(before, y.r).ehp - gain(before, x.r).ehp);
    for (const { p, r } of candidates) {
      const t = topText(deltas(before, r), 1);
      const option = el('option', {}, `${p.tier!.lines.join(', ')} (T${p.family!.tiers.indexOf(p.tier!) + 1})${t ? `: ${t}` : ''}`);
      option.value = p.tier!.id;
      select.append(option);
    }
    select.addEventListener('change', () => {
      if (!select.value) return;
      work.add.push({ id: select.value, roll: 0.5 });
      render();
      tryNow();
    });
    return select;
  }

  function render() {
    const root = options.root;
    if (!slot) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    const title = el('div', { class: 'compare-title' },
      el('h3', { class: info ? `r-${info.item.rarity.toLowerCase()}` : undefined }, info?.item.name.replace(/, .*$/, '') || slotName(slot)),
      el('button', { class: 'plain', title: 'Close', attrs: { 'aria-label': 'Close the workbench' }, onclick: close }, icon('close')));
    if (problem) {
      root.replaceChildren(title, el('p', { class: 'note bad' }, problem));
      return;
    }
    if (!info) {
      root.replaceChildren(title, el('p', { class: 'note' }, 'Reading the item with Path of Building…'));
      return;
    }
    const open = openAffixes(info, toEdit(work));
    const counts = info.item.limit ? `${info.item.limit - open.Prefix} of ${info.item.limit} prefixes, ${info.item.limit - open.Suffix} of ${info.item.limit} suffixes` : '';
    const parts: (HTMLElement | undefined)[] = [
      title,
      el('p', { class: 'note' }, [slotName(slot), info.item.base, info.item.ilvl ? `item level ${info.item.ilvl}` : '', counts].filter(Boolean).join(' · ')),
    ];
    if (!info.mods.length && !info.other.length) parts.push(el('p', { class: 'note' }, 'No mods Path of Building can change.'));
    parts.push(...info.mods.map((_, i) => modRow(i)));
    parts.push(...work.add.map((a, n) => addedRow(a, n)));
    if (info.other.length) {
      parts.push(el('div', { class: 'bench-other' }, el('p', { class: 'note' }, 'Fixed lines'), ...info.other.map((l) => el('p', {}, l))));
    }
    const pickers = (['Prefix', 'Suffix'] as AffixType[]).filter((t) => open[t] > 0).map(addPicker);
    if (pickers.length && probed) parts.push(el('div', { class: 'bench-add' }, ...pickers));
    if (loading && !probed) parts.push(el('p', { class: 'note' }, 'Working out what each mod is worth…'));
    if (result) {
      const list = result.after && !result.after.error ? deltas(result.before, result.after) : [];
      parts.push(el('div', { class: 'bench-result' },
        el('p', { class: 'compare-head' }, 'With your changes'),
        result.error || result.after?.error ? el('p', { class: 'note bad' }, result.error ?? result.after!.error!)
          : list.length ? el('ul', { class: 'compare-changes' }, ...list.map((d) => el('li', { class: d.good ? 'good' : 'bad' }, d.text)))
            : el('p', { class: 'note' }, 'No change Path of Building can measure.'),
        el('button', { type: 'button', onclick: () => { work = emptyEdit(); result = undefined; render(); } }, 'Undo changes')));
    } else if (changed(work)) {
      parts.push(el('p', { class: 'note' }, 'Working it out…'));
    }
    parts.push(el('p', { class: 'note' }, 'Numbers are Path of Building\'s, for your main skill. A new tier or added mod is worked out at the roll its slider shows, half way by default.'));
    root.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
  }

  // ---- The upgrade finder: every item ----

  let finding = false;
  let found: Upgrade[] | undefined;
  let findProblem = '';
  let progress = '';
  let by: 'damage' | 'ehp' = 'damage';
  let rows: { slot: string; probes: Probe[]; tried: Tried }[] = [];

  async function find(slots: string[]) {
    if (finding) return;
    finding = true;
    found = undefined;
    findProblem = '';
    rows = [];
    const list = FINDER_SLOTS.filter((s) => slots.includes(s));
    try {
      for (const [n, s] of list.entries()) {
        progress = `Checking your ${slotName(s).toLowerCase()} (${n + 1} of ${list.length})…`;
        options.changed();
        const m = await modsOf(s).catch(() => undefined);
        if (!m) continue;
        const p = await probesOf(s, m).catch(() => undefined);
        if (p) rows.push({ slot: s, probes: p.list, tried: p.tried });
      }
      found = rankUpgrades(rows, by);
    } catch (err) {
      findProblem = errorText(err);
    }
    finding = false;
    progress = '';
    options.changed();
  }

  function renderFinder(root: HTMLElement) {
    if (!finding && !found && !findProblem) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    const head = el('div', { class: 'upgrades-head' },
      el('h3', {}, 'Upgrades, by what they add'),
      el('div', { class: 'switch', attrs: { role: 'group', 'aria-label': 'Sort by' } },
        ...(['damage', 'ehp'] as const).map((k) => el('button', {
          type: 'button', attrs: { 'aria-pressed': String(by === k) },
          onclick: () => { by = k; found = rankUpgrades(rows, by); options.changed(); },
        }, k === 'damage' ? 'DPS' : 'Effective health'))),
      el('button', { class: 'plain', title: 'Close', attrs: { 'aria-label': 'Close the upgrades' }, onclick: () => { found = undefined; findProblem = ''; options.changed(); } }, icon('close')));
    if (finding) {
      root.replaceChildren(head, el('p', { class: 'note' }, progress));
      return;
    }
    if (findProblem) {
      root.replaceChildren(head, el('p', { class: 'note bad' }, findProblem));
      return;
    }
    const top = (found ?? []).slice(0, 30);
    const table = el('table', { class: 'upgrades-table' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Item'), el('th', {}, 'Change'), el('th', {}, 'DPS'), el('th', {}, 'Effective health'), el('th', {}, 'Also'))),
      el('tbody', {}, ...top.map((u) => {
        const tr = el('tr', { attrs: { tabindex: '0', title: 'Open it in the workbench' } },
          el('td', {}, slotName(u.slot)),
          el('td', {}, u.probe.label),
          el('td', { class: u.damage > 0.05 ? 'good' : undefined }, u.damage > 0.05 ? pctText(u.damage) : '–'),
          el('td', { class: u.ehp > 0.05 ? 'good' : u.ehp < -0.05 ? 'bad' : undefined }, Math.abs(u.ehp) > 0.05 ? pctText(u.ehp) : '–'),
          el('td', { class: 'note' }, topText(u.deltas.filter((d) => d.key !== 'Damage' && d.key !== 'TotalEHP'))));
        const go = () => void open(u.slot, u.probe.edit);
        tr.addEventListener('click', go);
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        return tr;
      })));
    root.replaceChildren(head,
      top.length ? table : el('p', { class: 'note' }, 'Nothing on your gear would add DPS or effective health that Path of Building can measure.'),
      el('p', { class: 'note' }, `${options.capped() ? 'Tiers your items\' level can roll' : 'The best tier of each mod'}, at an average roll. Highest rolls are of the mods you have. Click a row to try it.`));
  }

  return {
    open, close, find, renderFinder,
    get slot() { return slot; },
    get finding() { return finding; },
    /** Something it relies on changed (the character or main skill): work out the open item again. */
    refresh() {
      fresh();
      if (slot && cacheKey && !modsCache.has(slot)) void open(slot, toEdit(work));
    },
  };
}

