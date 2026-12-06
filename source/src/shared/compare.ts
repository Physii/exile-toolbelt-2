// Is an item better than what's equipped? Path of Building works out the character with the item in each slot it fits
// (static/pob/character.lua, serve mode), and this sums that up. Pure, so it can be tested.
import { slotName } from './character.ts';
import type { Item } from './types.ts';

/** One line of PoB's own "Equipping this item will give you" list. good is missing for lines PoB doesn't colour. */
export interface CompareLine { text: string; good?: boolean }

/** What PoB answers for one slot: its numbers before and after, by PoB's names (Life, TotalEHP, Damage…). */
export interface PobSlot {
  slot: string;
  label: string;
  replacing?: { name: string; rarity: string };
  lines: CompareLine[];
  before: Record<string, number>;
  after: Record<string, number>;
}

export interface PobCompare {
  id?: number;
  error?: string;
  item?: { name: string; rarity: string; base?: string };
  slots?: PobSlot[];
}

export type Verdict = 'better' | 'worse' | 'mixed' | 'same';
export interface Change { text: string; good: boolean }

export interface SlotVerdict {
  /** The slot as GGG names it (Ring, Ring2, Weapon…), to match the gear on the Character tab. */
  slot: string;
  name: string;
  replacing?: string;
  verdict: Verdict;
  /** The changes that matter most, most important first. */
  changes: Change[];
  /** Everything PoB lists. */
  lines: CompareLine[];
  /** Equipping it would leave an attribute short, so the game wouldn't let you. */
  cantUse?: string;
  score: number;
}

export interface Comparison {
  item: { name: string; rarity: string };
  /** The skill whose damage is compared. */
  skill?: string;
  slots: SlotVerdict[];
  error?: string;
}

/** A comparison, and when it was made. */
export interface Compared extends Comparison { at: number }

const WORN = /Bow|Crossbow|Quarterstaff|Spear|Mace|Sword|Axe|Dagger|Claw|Flail|Sceptre|Staff|Wand|Shield|Buckler|Foc|Quiver|Helmet|Body Armour|Glove|Boot|Amulet|Ring|Belt|Flask|Charm|Talisman/;

/** Gear worth comparing: worn, and identified, as an unidentified item's mods are hidden. */
export const canCompare = (item?: Item) =>
  !!item && item.identified && ['Normal', 'Magic', 'Rare', 'Unique'].includes(item.rarity) && WORN.test(item.itemClass);

const POB_SLOTS: Record<string, string> = {
  'Weapon 1': 'Weapon', 'Weapon 2': 'Offhand', 'Weapon 1 Swap': 'Weapon2', 'Weapon 2 Swap': 'Offhand2', Helmet: 'Helm',
  'Body Armour': 'BodyArmour', Gloves: 'Gloves', Boots: 'Boots', Amulet: 'Amulet', 'Ring 1': 'Ring', 'Ring 2': 'Ring2',
  'Ring 3': 'Ring3', Belt: 'Belt',
};

/** PoB's slot names to GGG's. PoB numbers flasks and charms from 1, and GGG puts charms after the two flasks. */
export function gggSlot(pob: string): string {
  if (POB_SLOTS[pob]) return POB_SLOTS[pob];
  const flask = /^Flask (\d)$/.exec(pob);
  if (flask) return `Flask${Number(flask[1]) - 1}`;
  const charm = /^Charm (\d)$/.exec(pob);
  if (charm) return `Flask${Number(charm[1]) + 1}`;
  return pob;
}

const whole = (v: number) => Math.round(v).toLocaleString('en-US');
const signed = (v: number) => `${v > 0 ? '+' : '−'}${whole(Math.abs(v))}`;
const percentChange = (from = 0, to = 0) => (from > 0 ? (to / from - 1) * 100 : to > 0 ? Infinity : 0);
const pctText = (v: number) => (v === Infinity ? 'new' : `${v > 0 ? '+' : '−'}${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))}%`);

/** Damage or effective health has to move at least this much (in %) to count. */
const NOTICEABLE = 1;
const ATTRIBUTES = [['Str', 'Strength'], ['Dex', 'Dexterity'], ['Int', 'Intelligence']] as const;

export function judgeSlot(s: PobSlot, skill?: string): SlotVerdict {
  const { before: b, after: a } = s;
  const changes: Change[] = [];
  let up = false;
  let down = false;
  let score = 0;

  const damage = percentChange(b.Damage, a.Damage);
  if ((b.Damage || a.Damage) && Math.abs(damage) >= NOTICEABLE) {
    changes.push({ text: `${pctText(damage)} ${skill ?? 'damage'}${skill ? ' damage' : ''}`, good: damage > 0 });
    if (damage > 0) up = true; else down = true;
    score += Math.min(damage, 200);
  }
  const ehp = percentChange(b.TotalEHP, a.TotalEHP);
  if (Math.abs(ehp) >= NOTICEABLE && b.TotalEHP) {
    changes.push({ text: `${pctText(ehp)} effective health`, good: ehp > 0 });
    if (ehp > 0) up = true; else down = true;
    score += Math.min(ehp, 200);
  }
  for (const e of ['Fire', 'Cold', 'Lightning', 'Chaos']) {
    const from = b[`${e}Resist`] ?? 0;
    const to = a[`${e}Resist`] ?? 0;
    if (to < from) {
      changes.push({ text: `${e} resistance drops to ${to}%`, good: false });
      if (e !== 'Chaos' || to < 0) down = true;
      score -= (from - to) * (e === 'Chaos' ? 0.5 : 1);
    }
  }
  const speed = ((a.EffectiveMovementSpeedMod ?? 1) - (b.EffectiveMovementSpeedMod ?? 1)) * 100;
  if (Math.abs(speed) >= 1) {
    changes.push({ text: `${pctText(speed).replace('%', '')}% movement speed`, good: speed > 0 });
    if (speed > 0) up = true; else down = true;
    score += speed * 2;
  }
  for (const [key, name] of [['Life', 'life'], ['EnergyShield', 'energy shield'], ['Mana', 'mana'], ['Spirit', 'Spirit']] as const) {
    const diff = (a[key] ?? 0) - (b[key] ?? 0);
    if (Math.abs(diff) >= 1) changes.push({ text: `${signed(diff)} ${name}`, good: diff > 0 });
  }
  for (const e of ['Fire', 'Cold', 'Lightning', 'Chaos']) {
    const from = b[`${e}Resist`] ?? 0;
    const to = a[`${e}Resist`] ?? 0;
    if (to > from) changes.push({ text: `+${to - from}% ${e.toLowerCase()} resistance, to ${to}%`, good: true });
  }
  if ((a.SpiritUnreserved ?? 0) < 0 && (a.SpiritUnreserved ?? 0) < (b.SpiritUnreserved ?? 0)) {
    changes.push({ text: `${-a.SpiritUnreserved} Spirit short for your buffs`, good: false });
    down = true;
    score -= 20;
  }

  let cantUse: string | undefined;
  const short = ATTRIBUTES.map(([key, name]) => ({ name, gap: (a[`Req${key}`] ?? 0) - (a[key] ?? 0), was: (b[`Req${key}`] ?? 0) - (b[key] ?? 0) }))
    .filter((x) => x.gap > 0 && x.gap > x.was);
  if (short.length) cantUse = `Needs ${short.map((x) => `${x.gap} more ${x.name}`).join(' and ')}`;

  const verdict: Verdict = up && !down ? 'better' : down && !up ? 'worse' : up && down ? 'mixed' : 'same';
  return {
    slot: gggSlot(s.slot), name: slotName(gggSlot(s.slot)), replacing: s.replacing?.name.replace(/, .*$/, ''), verdict,
    changes, lines: s.lines, cantUse, score,
  };
}

/** Each slot it fits, best first, or the reason it couldn't be compared. */
export function judge(result: PobCompare, skill?: string): Comparison {
  const item = { name: result.item?.name.replace(/, .*$/, '') ?? '', rarity: titleCase(result.item?.rarity ?? '') };
  if (result.error) return { item, skill, slots: [], error: result.error };
  const slots = (result.slots ?? []).map((s) => judgeSlot(s, skill)).sort((x, y) => y.score - x.score);
  return { item, skill, slots };
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

export const VERDICTS: Record<Verdict, string> = {
  better: 'Better', worse: 'Worse', mixed: 'Trade-off', same: 'About the same',
};

/** What follows the verdict: Better "than your left ring", Trade-off "against your boots". */
export function verdictTail(v: SlotVerdict): string {
  const lower = `${v.name.charAt(0).toLowerCase()}${v.name.slice(1)}`;
  if (!v.replacing) return `for your empty ${lower} slot`;
  const word = v.verdict === 'mixed' ? 'against' : v.verdict === 'same' ? 'as' : 'than';
  return `${word} your ${lower}`;
}
