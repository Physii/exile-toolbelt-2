// The Character tab's sheet: gear from GGG's character data, and stats and skill damage as Path of Building works them
// out (static/pob/character.lua, run by src/main/character.ts). Everything here is pure, so it can be tested.

/** What static/pob/character.lua writes. */
export interface PobResult {
  error?: string;
  pob?: string;
  character?: { name: string; league?: string; level?: number; class?: string; ascendancy?: string };
  stats?: Record<string, number>;
  skills?: PobSkill[];
  /** The allocated keystones. */
  keystones?: string[];
  /** The unique items worn. */
  uniques?: string[];
}

export interface PobSkill {
  /** PoB's skill group and, for groups with more than one skill (Ice-Tipped Arrows and Ice Fragments), which one. */
  group: number; part: number;
  name: string;
  /** The group's name, which is its first skill gem. */
  label: string;
  slot?: string;
  gems: { name: string; level?: number; quality?: number; support: boolean }[];
  attack: boolean; spell: boolean; minion: boolean;
  /** PoB's combined DPS: hits, damage over time and ailments. */
  dps?: number;
  hitDps?: number; hit?: number; speed?: number; crit?: number; critMulti?: number; hitChance?: number;
  dot?: number; ignite?: number; bleed?: number; poison?: number;
  minionDps?: number; manaCost?: number; manaPerSecond?: number; cooldown?: number;
}

export type ModKind = 'enchant' | 'rune' | 'implicit' | 'explicit' | 'crafted' | 'desecrated' | 'fractured';

export interface WeaponStats {
  physical?: [number, number];
  elemental: [number, number][];
  chaos?: [number, number];
  aps: number;
  crit?: number;
  pdps: number; edps: number; cdps: number; dps: number;
}

export interface GearItem {
  slot: string;
  name: string; base: string; rarity: string;
  icon?: string; ilvl?: number; corrupted?: boolean;
  /** Its size in inventory cells. */
  w?: number; h?: number;
  /** Such as Spear or Body Armour, as the game shows it at the top of the tooltip. */
  itemClass?: string;
  /** augmented: changed by its mods or quality, which the game shows in blue. */
  properties: { name: string; value: string; augmented?: boolean }[];
  /** "Level 70, 41 Str, 115 Dex". */
  requirements?: string;
  /** Skills it grants, and the runes and soul cores in its sockets. */
  skills?: string[];
  socketed?: string[];
  mods: { kind: ModKind; text: string }[];
  weapon?: WeaponStats;
}

export interface CharacterSheet {
  character: { name: string; league?: string; level?: number; class?: string; ascendancy?: string };
  stats: Record<string, number>;
  /** Each skill once, most damage first. */
  skills: PobSkill[];
  gear: GearItem[];
  /** Support sockets on each skill gem, from GGG's data, by gem name. */
  sockets: Record<string, { sockets: number; used: number }>;
  pob: string;
  /** When PoB imported this character, and when Toolbelt worked it out. */
  importedAt: number;
  calculatedAt: number;
  /**
   * The level when it was imported. The sheet's own level can be higher: the game's log says when the character levels
   * up, and Toolbelt works it out at that level, with the gear, gems and passive tree from the import.
   */
  importedLevel?: number;
  /** Slots with an item equipped in Toolbelt since the import ("I equipped this"), and when. */
  equipped?: Record<string, number>;
  keystones?: string[];
  /** The unique items worn, from PoB (sheets from older versions lack it). */
  uniques?: string[];
}

export interface CharacterState {
  /** Path of Building (PoE2)'s folder, when it was found. */
  pobDir?: string;
  problem?: string;
  /** What to do next in Path of Building, before there's a character. */
  hint?: string;
  working: boolean;
  sheet?: CharacterSheet;
}

export interface Tip { level: 'fix' | 'improve'; title: string; detail: string }

/** GGG's text marks game terms as [Term] or [Term|Shown text]. */
export const plain = (text: string) => text.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');

const range = (text: string): [number, number] | undefined => {
  const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2])] : undefined;
};
const avg = (r?: [number, number]) => (r ? (r[0] + r[1]) / 2 : 0);

type ApiProperty = { name: string; values?: [string, number][] };

/** A weapon's damage per second, worked out from its properties the way its in-game tooltip shows it. */
export function weaponStats(properties: ApiProperty[]): WeaponStats | undefined {
  let physical: [number, number] | undefined;
  let chaos: [number, number] | undefined;
  const elemental: [number, number][] = [];
  let aps = 0;
  let crit: number | undefined;
  for (const p of properties) {
    const name = plain(p.name);
    const values = (p.values ?? []).map(([v]) => v);
    if (name === 'Physical Damage') physical = range(values[0] ?? '');
    else if (name === 'Chaos Damage') chaos = range(values[0] ?? '');
    else if (/^(Elemental|Fire|Cold|Lightning) Damage$/.test(name)) {
      for (const v of values) { const r = range(v); if (r) elemental.push(r); }
    } else if (name === 'Attacks per Second') aps = Number(values[0]) || 0;
    else if (name === 'Critical Hit Chance') crit = parseFloat(values[0] ?? '') || undefined;
  }
  if (!aps) return undefined;
  const pdps = avg(physical) * aps;
  const edps = elemental.reduce((sum, r) => sum + avg(r), 0) * aps;
  const cdps = avg(chaos) * aps;
  return { physical, elemental, chaos, aps, crit, pdps, edps, cdps, dps: pdps + edps + cdps };
}

const MOD_KEYS: [string, ModKind][] = [
  ['enchantMods', 'enchant'], ['runeMods', 'rune'], ['implicitMods', 'implicit'], ['utilityMods', 'implicit'],
  ['fracturedMods', 'fractured'], ['explicitMods', 'explicit'], ['desecratedMods', 'desecrated'], ['craftedMods', 'crafted'],
];

/** A mod's text. Since PoE 2 1.0, GGG's character data gives most mods as { description }, and some still as text. */
const modText = (mod: unknown): string => (typeof mod === 'string' ? mod
  : typeof (mod as { description?: unknown })?.description === 'string' ? (mod as { description: string }).description : '');

/** Equipped items from GGG's character data. Flasks and charms come last, in their belt order. */
export function readGear(equipment: any[]): GearItem[] {
  const items = (equipment ?? []).map((e): GearItem => ({
    slot: e.inventoryId === 'Flask' ? `Flask${e.x ?? 0}` : String(e.inventoryId),
    name: plain(e.name || e.typeLine || ''),
    base: plain(e.baseType || e.typeLine || ''),
    rarity: e.rarity ?? (e.frameType === 3 ? 'Unique' : 'Normal'),
    icon: typeof e.icon === 'string' && e.icon.startsWith('https://web.poecdn.com/') ? e.icon : undefined,
    ilvl: e.ilvl || undefined,
    corrupted: !!e.corrupted,
    w: Number(e.w) || undefined, h: Number(e.h) || undefined,
    itemClass: (e.properties ?? []).filter((p: ApiProperty) => !p.values?.length).map((p: ApiProperty) => plain(p.name))[0],
    properties: (e.properties ?? []).filter((p: ApiProperty) => p.values?.length).map((p: ApiProperty) => ({
      name: plain(p.name).replace(/\{(\d)\}/g, (_, n) => p.values?.[Number(n)]?.[0] ?? ''),
      value: /\{\d\}/.test(p.name) ? '' : p.values!.map(([v]) => v).join(', '),
      augmented: p.values!.some(([, kind]) => kind === 1) || undefined,
    })),
    requirements: requirementText(e.requirements),
    skills: (e.grantedSkills ?? []).map((s: ApiProperty) => s.values?.[0]?.[0]).filter(Boolean).map(plain),
    socketed: (e.socketedItems ?? []).filter((s: any) => !s.support && /Rune|Soul Core|Idol|Talisman/i.test(`${s.typeLine} ${s.baseType ?? ''}`))
      .map((s: any) => plain(s.typeLine)),
    mods: MOD_KEYS.flatMap(([key, kind]) => (e[key] ?? []).map(modText).filter(Boolean).map((text: string) => ({ kind, text: plain(text) }))),
    weapon: /^(Weapon|Offhand)2?$/.test(e.inventoryId) ? weaponStats(e.properties ?? []) : undefined,
  }));
  return items.sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot));
}

function requirementText(reqs?: ApiProperty[]): string | undefined {
  const parts = (reqs ?? []).map((r) => {
    const value = r.values?.[0]?.[0];
    if (!value) return '';
    const name = plain(r.name);
    return name === 'Level' ? `Level ${value}` : `${value} ${name}`;
  }).filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
}

const DEFENCES: [RegExp, string][] = [[/^Armour$/, 'AR'], [/^Evasion Rating$/, 'EV'], [/^Energy Shield$/, 'ES'], [/^Block chance$/i, 'block'], [/^Spirit$/, 'Spirit']];

/**
 * The line shown above an item on the Character tab: a weapon's DPS, or the defences on armour (and a sceptre's Spirit).
 * Jewellery and flasks have none.
 */
export function gearCaption(g: GearItem): string {
  if (g.weapon) return `${Math.round(g.weapon.dps).toLocaleString('en-US')} DPS`;
  const parts: string[] = [];
  for (const [re, short] of DEFENCES) {
    const p = g.properties.find((x) => re.test(x.name));
    if (p?.value) parts.push(`${p.value} ${short}`);
  }
  return parts.join(' · ');
}

const SLOTS = ['Weapon', 'Offhand', 'Weapon2', 'Offhand2', 'Helm', 'BodyArmour', 'Gloves', 'Boots', 'Amulet', 'Ring', 'Ring2', 'Belt'];
const slotOrder = (slot: string) => {
  const i = SLOTS.indexOf(slot);
  return i >= 0 ? i : 100 + (Number(slot.replace(/\D/g, '')) || 0);
};

const SLOT_NAMES: Record<string, string> = {
  Weapon: 'Weapon', Offhand: 'Off hand', Weapon2: 'Weapon (second set)', Offhand2: 'Off hand (second set)', Helm: 'Helmet',
  BodyArmour: 'Body armour', Gloves: 'Gloves', Boots: 'Boots', Amulet: 'Amulet', Ring: 'Left ring', Ring2: 'Right ring',
  Belt: 'Belt',
};
export const slotName = (slot: string) => SLOT_NAMES[slot] ?? (/^Flask/.test(slot) ? 'Flask or charm' : slot);

/** Support sockets on each skill gem in GGG's data, to spot empty ones. */
export function supportSockets(skills: any[]): CharacterSheet['sockets'] {
  const out: CharacterSheet['sockets'] = {};
  for (const s of skills ?? []) {
    const name = plain(s.typeLine ?? '');
    if (!name || s.support) continue;
    out[name] = { sockets: (s.gemSockets ?? []).length, used: (s.socketedItems ?? []).length };
  }
  return out;
}

export const damageOf = (s: PobSkill) => Math.max(s.dps ?? 0, s.minionDps ?? 0);

/**
 * Each skill once, most damage first. PoB adds a second copy of skills that items and the ascendancy grant, without
 * their supports, so the copy with the most gems wins.
 */
export function skillList(skills: PobSkill[]): PobSkill[] {
  const best = new Map<string, PobSkill>();
  for (const s of skills) {
    const had = best.get(s.name);
    if (!had || s.gems.length > had.gems.length || (s.gems.length === had.gems.length && damageOf(s) > damageOf(had))) best.set(s.name, s);
  }
  return [...best.values()].sort((a, b) => damageOf(b) - damageOf(a) || a.name.localeCompare(b.name));
}

/** The chosen skill if it's still there, or the one with the most damage. */
export const mainSkill = (skills: PobSkill[], chosen?: string) =>
  skills.find((s) => s.name === chosen) ?? skills.find((s) => damageOf(s) > 0);

export function makeSheet(char: any, result: PobResult, importedAt: number, now: number, importedLevel?: number): CharacterSheet {
  return {
    character: {
      name: result.character?.name ?? char.name, league: result.character?.league ?? char.league,
      level: result.character?.level ?? char.level, class: result.character?.class ?? char.class,
      // PoB calls a character without an ascendancy yet "None".
      ascendancy: result.character?.ascendancy === 'None' ? undefined : result.character?.ascendancy,
    },
    stats: result.stats ?? {},
    skills: skillList(result.skills ?? []),
    gear: readGear(char.equipment),
    sockets: supportSockets(char.skills),
    pob: result.pob ?? '',
    importedAt, calculatedAt: now,
    importedLevel: importedLevel ?? char.level,
    keystones: result.keystones ?? [],
    uniques: result.uniques,
  };
}

const n = (v: number) => Math.round(v).toLocaleString('en-US');
const ELEMENTS = ['Fire', 'Cold', 'Lightning'] as const;
const NEEDED = ['Weapon', 'Helm', 'BodyArmour', 'Gloves', 'Boots', 'Amulet', 'Ring', 'Ring2', 'Belt'];
const ATTRIBUTES = [['Str', 'Strength'], ['Dex', 'Dexterity'], ['Int', 'Intelligence']] as const;

/**
 * Where the build is lacking, most urgent first. "fix" is something the game punishes directly (resistances under the
 * cap, missing attributes, an empty slot). "improve" is a rule of thumb, and says so.
 */
export function tips(sheet: CharacterSheet, main?: PobSkill): Tip[] {
  const s = sheet.stats;
  const level = sheet.character.level ?? 1;
  const out: Tip[] = [];

  const short = ELEMENTS.map((e) => ({ e, res: s[`${e}Resist`] ?? 0, max: s[`${e}ResistMax`] ?? 75 })).filter((r) => r.res < r.max);
  if (short.length) {
    out.push({
      level: 'fix',
      title: short.length === 3 ? 'All three elemental resistances are under the cap' : `${short.map((r) => r.e).join(' and ')} resistance ${short.length > 1 ? 'are' : 'is'} under the cap`,
      detail: `${short.map((r) => `${r.e} ${r.res}% (${r.max - r.res} short of ${r.max}%)`).join(', ')}. Each 1% under the cap is more damage taken from that element. Resistance on rings, belt, boots and gloves is the usual fix, or runes in armour.`,
    });
  }
  const chaos = s.ChaosResist ?? 0;
  if (chaos < 0) {
    out.push({ level: 'fix', title: 'Chaos resistance is negative', detail: `It's ${chaos}%, so chaos hits do more than their listed damage. Getting it to at least 0% is worth a ring or amulet suffix.` });
  }
  for (const [key, name] of ATTRIBUTES) {
    const need = s[`Req${key}`] ?? 0;
    const have = s[key] ?? 0;
    if (need > have) out.push({ level: 'fix', title: `${need - have} more ${name} needed`, detail: `Your gear or gems need ${need} ${name} and you have ${have}. Items you can't use don't count, so some of their stats may be missing from the sheet.` });
  }
  if ((s.SpiritUnreserved ?? 0) < 0) {
    out.push({ level: 'fix', title: 'Skills reserve more Spirit than you have', detail: `You're ${-s.SpiritUnreserved} Spirit short, so not every buff or minion can be active. More Spirit comes from amulets, body armour, sceptres and the passive tree.` });
  }
  const slots = new Set(sheet.gear.map((g) => g.slot));
  const empty = NEEDED.filter((slot) => !slots.has(slot));
  if (empty.length) out.push({ level: 'fix', title: `Nothing in ${empty.length === 1 ? 'one slot' : `${empty.length} slots`}`, detail: `${empty.map(slotName).join(', ')}. Even a plain item with life or resistances there helps.` });

  if (main) {
    if (main.attack && main.hitChance !== undefined && main.hitChance < 90) {
      out.push({ level: main.hitChance < 75 ? 'fix' : 'improve', title: `${main.name} misses ${n(100 - main.hitChance)}% of the time`, detail: 'Accuracy from gloves, helmets, rings and the passive tree raises how often your attacks hit, as Path of Building works it out against its default enemy.' });
    }
    const socket = sheet.sockets[main.label] ?? sheet.sockets[main.name];
    if (socket && socket.sockets > socket.used) {
      const open = socket.sockets - socket.used;
      out.push({ level: 'improve', title: `${main.label} has ${open} empty support socket${open === 1 ? '' : 's'}`, detail: `It has ${socket.sockets} sockets and ${socket.used} support${socket.used === 1 ? '' : 's'}. Each support gem in an empty socket is more damage or utility for free.` });
    }
    const back = (s.ManaRegenRecovery ?? 0) + (s.ManaLeechGainRate ?? 0);
    if (!main.minion && (main.manaPerSecond ?? 0) > back * 1.5 && (main.manaPerSecond ?? 0) > 20) {
      out.push({ level: 'improve', title: `${main.name} costs more mana than you get back`, detail: `Used nonstop it costs ${n(main.manaPerSecond!)} mana a second, and you regenerate or leech about ${n(back)}. Mana regeneration, mana leech or mana flasks keep it going.` });
    }
  }

  const pool = (s.Life ?? 0) + (s.EnergyShield ?? 0);
  const target = level >= 85 ? 4000 : level >= 70 ? 3000 : level >= 50 ? 1800 : 0;
  if (pool && pool < target) {
    out.push({ level: 'improve', title: 'Low life and energy shield for your level', detail: `${n(pool)} together at level ${level}. As a rough guide, aim for ${n(target)} or more at this level: life or energy shield on armour pieces, belt and rings.` });
  }
  const physical = (s.PhysicalDamageReduction ?? 0) >= 15 || (s.EvadeChance ?? 0) >= 35 || (s.BlockChance ?? 0) >= 25 || (s.DeflectChance ?? 0) >= 25;
  if (level >= 40 && !physical) {
    out.push({ level: 'improve', title: 'Little protection from physical hits', detail: `${s.PhysicalDamageReduction ?? 0}% less physical damage from armour, ${s.EvadeChance ?? 0}% chance to evade, ${s.BlockChance ?? 0}% to block. More armour or evasion on your gear, or a shield, takes the edge off big hits.` });
  }
  const speed = s.EffectiveMovementSpeedMod;
  if (speed !== undefined && level >= 30 && speed < 1.15) {
    const boots = sheet.gear.find((g) => g.slot === 'Boots');
    const has = boots?.mods.some((m) => /movement speed/i.test(m.text));
    out.push({ level: 'improve', title: 'Slow movement speed', detail: `You move ${n((speed - 1) * 100)}% faster than base.${boots && !has ? ' Your boots have no movement speed.' : ''} Boots with 20% to 35% movement speed make maps quicker and dodging easier.` });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
}
