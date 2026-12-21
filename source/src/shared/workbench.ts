// The item workbench on the Character tab: an equipped item's mods with their tier and roll, and what changing them
// does to the character, as Path of Building works it out (static/pob/character.lua, its "mods" and "try" requests).
// Tiers and what can roll come from PoB's own mod data. Everything here is pure, so it can be tested.

export type AffixType = 'Prefix' | 'Suffix';
/** One tier of a mod. A family's tiers are best (highest item level) first, so the first is tier 1. */
export interface Tier { id: string; level: number; lines: string[] }
export interface Family { key: string; type: AffixType; group: string; onItem?: boolean; tiers: Tier[] }
export interface ItemMod {
  /** GGG's (and PoB's) mod id, and where it is: explicit, fractured or desecrated. */
  id: string; kind: string;
  type?: AffixType;
  /** The mod's lines as the item shows them. */
  lines: string[];
  /** Found in PoB's data and on the item, so it can be changed. */
  editable?: boolean;
  /** Where it rolled in its range, 0 to 1. Missing for a fixed value. */
  roll?: number;
  tier?: number;
  family?: string;
}
export interface ItemMods {
  slot: string;
  error?: string;
  item: { name: string; base: string; rarity: string; ilvl?: number; limit: number };
  mods: ItemMod[];
  /** Lines no known mod accounts for, such as a unique's. */
  other: string[];
  families: Family[];
}
/** PoB's numbers by its names (Life, TotalEHP, FireResist…), and Damage: the main skill's DPS. */
export type Numbers = Record<string, number>;
/** One change to an item. Mods are counted from 0, in the order ItemMods gives them. */
export interface Edit {
  remove?: number[];
  set?: { i: number; id: string; roll: number }[];
  add?: { id: string; roll: number }[];
  /** Also answer with the item's mod lines after the change. */
  lines?: boolean;
}
export type TriedResult = Partial<Numbers> & { error?: string; lines?: string[] };
export interface Tried { error?: string; before?: Numbers; results?: TriedResult[] }

/** The mods PoB can change on an item, from GGG's character data. */
export function affixRefs(item: any): { id: string; kind: string }[] {
  return ['fractured', 'explicit', 'desecrated'].flatMap((kind) => (Array.isArray(item?.mods?.[kind]) ? item.mods[kind] : [])
    .filter((m: any) => typeof m?.id === 'string' && /^[\w-]{1,100}$/.test(m.id)).map((m: any) => ({ id: m.id, kind })));
}

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;
const decimals = (s: string) => (s.split('.')[1] ?? '').length;

/** A mod's line at a roll, as near as Toolbelt can tell before PoB answers: "(5-7)" at 0.5 is 6. */
export function rollLine(line: string, roll: number): string {
  return line.replace(RANGE, (_, a: string, b: string) => {
    const places = Math.max(decimals(a), decimals(b));
    const value = Number(a) + (Number(b) - Number(a)) * roll;
    return places ? value.toFixed(places) : String(Math.round(value));
  });
}


export const familyMap = (m: ItemMods) => new Map(m.families.map((f) => [f.key, f]));

/** The best tier an item of this level can roll, or the best of all without a level. */
export const bestTier = (f: Family, ilvl?: number) => f.tiers.find((t) => ilvl === undefined || t.level <= ilvl);

/** How many more prefixes and suffixes the item has room for. */
export function openAffixes(m: ItemMods, edit?: Edit): Record<AffixType, number> {
  const fams = familyMap(m);
  const removed = new Set(edit?.remove ?? []);
  const count = (type: AffixType) => m.mods.filter((x, i) => x.type === type && !removed.has(i)).length
    + (edit?.add ?? []).filter((a) => typeFor(m, fams, a.id) === type).length;
  return { Prefix: Math.max(0, m.item.limit - count('Prefix')), Suffix: Math.max(0, m.item.limit - count('Suffix')) };
}

function typeFor(m: ItemMods, fams: Map<string, Family>, id: string): AffixType | undefined {
  for (const f of fams.values()) if (f.tiers.some((t) => t.id === id)) return f.type;
  return m.mods.find((x) => x.id === id)?.type;
}

/** The family and tier number of a mod id. */
export function findTier(m: ItemMods, id: string): { family: Family; tier: number } | undefined {
  for (const family of m.families) {
    const i = family.tiers.findIndex((t) => t.id === id);
    if (i >= 0) return { family, tier: i + 1 };
  }
  return undefined;
}

// ---- Numbers ----

const LABELS: [key: string, label: string, kind: 'count' | 'percent' | 'points'][] = [
  ['Damage', 'DPS', 'count'], ['TotalEHP', 'effective health', 'count'], ['Life', 'Life', 'count'],
  ['EnergyShield', 'energy shield', 'count'], ['Mana', 'Mana', 'count'], ['Spirit', 'Spirit', 'count'],
  ['Armour', 'Armour', 'count'], ['Evasion', 'Evasion', 'count'], ['BlockChance', 'block chance', 'points'],
  ['FireResist', 'fire resistance', 'points'], ['ColdResist', 'cold resistance', 'points'],
  ['LightningResist', 'lightning resistance', 'points'], ['ChaosResist', 'chaos resistance', 'points'],
  ['EffectiveMovementSpeedMod', 'movement speed', 'percent'], ['Str', 'Strength', 'count'], ['Dex', 'Dexterity', 'count'],
  ['Int', 'Intelligence', 'count'],
];

export interface Delta { key: string; label: string; before: number; after: number; diff: number; pct?: number; text: string; good: boolean }

/** A number as the tab shows it: small ones with a decimal, so 2.4 DPS doesn't read as 2. */
export const amount = (raw: number) => {
  const v = Math.round(raw * 100) / 100;
  const abs = Math.abs(v);
  return abs >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString('en-US') : abs >= 10 ? v.toFixed(1) : v.toFixed(2).replace(/0$/, '');
};
const signed = (v: number) => `${v > 0 ? '+' : '−'}${amount(Math.abs(v))}`;
export const pctText = (v: number) => `${v > 0 ? '+' : '−'}${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))}%`;

/** What changed between two sets of numbers, DPS and effective health first. Unchanged numbers are left out. */
export function deltas(before: Partial<Numbers> = {}, after: Partial<Numbers> = {}): Delta[] {
  const out: Delta[] = [];
  for (const [key, label, kind] of LABELS) {
    const b = before[key] ?? 0;
    const a = after[key] ?? 0;
    const diff = kind === 'percent' ? (a - b) * 100 : a - b;
    if (Math.abs(diff) < (kind === 'count' && Math.abs(b) >= 100 ? 0.5 : 0.005)) continue;
    const pct = (key === 'Damage' || key === 'TotalEHP') && b > 0 ? (a / b - 1) * 100 : undefined;
    const text = kind === 'count' ? `${signed(diff)} ${label}${pct !== undefined ? ` (${pctText(pct)})` : ''}`
      : `${signed(diff)}% ${label}${kind === 'points' && key !== 'BlockChance' ? `, to ${amount(a)}%` : ''}`;
    out.push({ key, label, before: b, after: a, diff, pct, text, good: diff > 0 });
  }
  return out;
}

/** Change in % of DPS and of effective health. */
export const gain = (before: Partial<Numbers> = {}, after: Partial<Numbers> = {}) => ({
  damage: (before.Damage ?? 0) > 0 ? ((after.Damage ?? 0) / before.Damage! - 1) * 100 : 0,
  ehp: (before.TotalEHP ?? 0) > 0 ? ((after.TotalEHP ?? 0) / before.TotalEHP! - 1) * 100 : 0,
});

// ---- What to work out for an item ----

export type ProbeKind = 'worth' | 'max' | 'tier' | 'add';
export interface Probe { kind: ProbeKind; edit: Edit; mod?: number; tier?: Tier; family?: Family; label: string }

/**
 * The changes worth knowing about for one item: what each mod is worth now (taking it off), each at its highest roll,
 * each at the best tier (average roll), and each mod that could fill an open prefix or suffix (best tier, average roll).
 * `ilvl` caps the tiers at what an item of that level can roll; leave it out for the best there is.
 */
export function probes(m: ItemMods, ilvl?: number): Probe[] {
  const out: Probe[] = [];
  const fams = familyMap(m);
  m.mods.forEach((mod, i) => {
    if (!mod.editable) return;
    const line = mod.lines.join(', ');
    out.push({ kind: 'worth', mod: i, edit: { remove: [i] }, label: `Without ${line}` });
    if (mod.kind === 'fractured') return; // fractured mods can't be changed
    if (mod.roll !== undefined && mod.roll < 0.999) {
      out.push({ kind: 'max', mod: i, edit: { set: [{ i, id: mod.id, roll: 1 }] }, label: `Highest roll: ${line}` });
    }
    const family = mod.family ? fams.get(mod.family) : undefined;
    const best = family && bestTier(family, ilvl);
    if (family && best && mod.tier && family.tiers.indexOf(best) + 1 < mod.tier) {
      out.push({
        kind: 'tier', mod: i, tier: best, family, edit: { set: [{ i, id: best.id, roll: 0.5 }] },
        label: `T${mod.tier} → T${family.tiers.indexOf(best) + 1}: ${best.lines.join(', ')}`,
      });
    }
  });
  const open = openAffixes(m);
  for (const family of m.families) {
    if (family.onItem || !open[family.type]) continue;
    const best = bestTier(family, ilvl);
    if (!best) continue;
    out.push({
      kind: 'add', tier: best, family, edit: { add: [{ id: best.id, roll: 0.5 }] },
      label: `New ${family.type.toLowerCase()}: ${best.lines.join(', ')} (T${family.tiers.indexOf(best) + 1})`,
    });
  }
  return out;
}

export interface Upgrade { slot: string; probe: Probe; damage: number; ehp: number; deltas: Delta[] }

/** Each change that helps, most DPS first (or most effective health first). */
export function rankUpgrades(rows: { slot: string; probes: Probe[]; tried: Tried }[], by: 'damage' | 'ehp' = 'damage'): Upgrade[] {
  const out: Upgrade[] = [];
  for (const { slot, probes: list, tried } of rows) {
    if (!tried.before || !tried.results) continue;
    list.forEach((probe, i) => {
      const r = tried.results![i];
      if (!r || r.error || probe.kind === 'worth') return;
      const g = gain(tried.before, r);
      if (g.damage <= 0.05 && g.ehp <= 0.05) return;
      out.push({ slot, probe, damage: g.damage, ehp: g.ehp, deltas: deltas(tried.before, r) });
    });
  }
  const other = by === 'damage' ? 'ehp' : 'damage';
  return out.filter((u) => u[by] > 0.05).sort((a, b) => b[by] - a[by] || b[other] - a[other]);
}

// ---- Which character is being played ----

export interface Playing { name: string; className: string; level: number }
export type Freshness =
  | { kind: 'unknown' }
  | { kind: 'current' }
  | { kind: 'other'; playing: Playing }
  | { kind: 'behind'; playing: Playing; levels: number };

/**
 * Whether Toolbelt's copy is the character being played, from the game's log (its last "is now level" line). The log
 * only names a character when it levels up, so a character that hasn't yet this session is unknown.
 */
export function freshness(sheet: { name: string; level?: number } | undefined, playing?: Playing): Freshness {
  if (!playing) return { kind: 'unknown' };
  if (!sheet || sheet.name !== playing.name) return { kind: 'other', playing };
  const levels = playing.level - (sheet.level ?? 0);
  return levels > 0 ? { kind: 'behind', playing, levels } : { kind: 'current' };
}
