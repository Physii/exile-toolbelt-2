// Turns an item into trade search filters, and the chosen filters into a search.
import { isStackable, parseItem, TRADE, TYPE_VARIANTS } from './item.ts';
import { ARMOUR, modReader, WEAPON, type Mod, type TradeData } from './mods.ts';
import type { Filter, Item, ListingStatus, SearchForm, SearchPreset } from './types.ts';

const CATEGORY_IDS: Record<string, string> = {
  Amulet: 'accessory.amulet', Belt: 'accessory.belt', Ring: 'accessory.ring',
  'Body Armour': 'armour.chest', Boots: 'armour.boots', Gloves: 'armour.gloves', Helmet: 'armour.helmet',
  Quiver: 'armour.quiver', Shield: 'armour.shield', Focus: 'armour.focus', Buckler: 'armour.buckler',
  Bow: 'weapon.bow', Crossbow: 'weapon.crossbow', Claw: 'weapon.claw', Dagger: 'weapon.dagger', Spear: 'weapon.spear',
  Flail: 'weapon.flail', 'One Hand Axe': 'weapon.oneaxe', 'One Hand Mace': 'weapon.onemace', 'One Hand Sword': 'weapon.onesword',
  'Two Hand Axe': 'weapon.twoaxe', 'Two Hand Mace': 'weapon.twomace', 'Two Hand Sword': 'weapon.twosword',
  Warstaff: 'weapon.warstaff', Talisman: 'weapon.talisman', Wand: 'weapon.wand', Sceptre: 'weapon.sceptre', Staff: 'weapon.staff',
  Jewel: 'jewel', Flask: 'flask', Charm: 'flask.charm', Map: 'map.waystone', TowerAugment: 'map.tablet', Relic: 'sanctum.relic',
};
const SLOT_NAMES = { head: 'Any head', body: 'Any torso', arm: 'Any upper limb', leg: 'Any lower limb' };
/** Their base decides what they are, so similar items must share it. */
const BASE_MATTERS = ['Flask', 'Jewel', 'Charm', 'TowerAugment', 'Relic'];
const INFLUENCES = ['Shaper', 'Elder', 'Crusader', 'Hunter', 'Redeemer', 'Warlord'];
const round = (n: number) => Math.round(n * 100) / 100;
// ---- Stats the trade site adds up for you ----

const ELEMENTS = ['Fire', 'Cold', 'Lightning'];
// PoE 2's stat names leave out the leading "+", such as "#% to Fire Resistance".
const TOTALS: { id: string; label: (n: number) => string; parts: (ref: string) => number; needs?: string }[] = [
  {
    id: 'pseudo.pseudo_total_elemental_resistance', label: (n) => `+${n}% total Elemental Resistance`,
    parts: (ref) => (/^\+?#% to all Elemental Resistances$/.test(ref) ? 3
      : /^\+?#% to \w+(?: and \w+)? Resistances?$/.test(ref) ? ELEMENTS.filter((e) => ref.includes(e)).length : 0),
  },
  {
    id: 'pseudo.pseudo_total_chaos_resistance', label: (n) => `+${n}% total Chaos Resistance`,
    parts: (ref) => (/^\+?#% to (?:\w+ and )?Chaos Resistances?$/.test(ref) ? 1 : 0),
  },
  {
    // Only life lines count. Strength's share of life isn't added, so this is never more than the item really has.
    id: 'pseudo.pseudo_total_life', label: (n) => `+${n} total maximum Life`,
    parts: (ref) => (/^\+?# to maximum Life$/.test(ref) ? 1 : 0),
  },
];

/** Totals aren't written on the item, so they start hidden and unticked. */
function totals(mods: Mod[]): Filter[] {
  return TOTALS.flatMap((total): Filter[] => {
    const parts = mods.filter((m) => m.value !== undefined && total.parts(m.stat.ref) > 0);
    if (!parts.length || (total.needs && !parts.some((m) => m.stat.ref === total.needs))) return [];
    const value = Math.floor(parts.reduce((sum, m) => sum + (m.negate ? -1 : 1) * m.value! * total.parts(m.stat.ref), 0));
    if (value <= 0) return [];
    return [{
      label: total.label(value), tags: [`Worked out from ${parts.length} mod${parts.length > 1 ? 's' : ''}`],
      on: false, extra: true, min: value, ids: [total.id],
    }];
  });
}

// ---- Defences and weapon damage ----

/** Uses the numbers written on the item. They start unticked, because its mods are already part of them. */
function properties(text: string, category?: string): Filter[] {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const field = (name: string) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);
  const add = (label: string, value: number, path: [string, string], more: Partial<Filter> = {}): Filter[] => (value > 0 ? [{
    label: `${label}: ${value}`, tags: [], on: false, min: value, path, ...more,
  }] : []);
  const written = (name: string, path: [string, string]) => add(name, parseFloat(field(name) ?? '') || 0, path);

  if (category && ARMOUR.includes(category)) {
    return [
      ...written('Armour', ['equipment_filters', 'ar']), ...written('Evasion Rating', ['equipment_filters', 'ev']),
      ...written('Energy Shield', ['equipment_filters', 'es']), ...written('Block chance', ['equipment_filters', 'block']),
      ...written('Spirit', ['equipment_filters', 'spirit']),
    ];
  }
  if (category && WEAPON.includes(category)) {
    const damage = (name: string) => [...(field(name) ?? '').matchAll(/(\d+)-(\d+)/g)]
      .reduce((sum, m) => sum + (Number(m[1]) + Number(m[2])) / 2, 0);
    const speed = parseFloat(field('Attacks per Second') ?? '') || 0;
    const physical = Math.round(damage('Physical Damage') * speed * 10) / 10;
    // PoE2 can also write each element on its own line, such as "Lightning Damage: 10-273 (lightning)".
    const elemental = Math.round(['Elemental', 'Fire', 'Cold', 'Lightning'].reduce((sum, e) => sum + damage(`${e} Damage`), 0) * speed * 10) / 10;
    const worked = { extra: true, tags: ['Worked out from damage and attack speed'] };
    return [
      ...written('Critical Hit Chance', ['equipment_filters', 'crit']), ...written('Attacks per Second', ['equipment_filters', 'aps']),
      ...(physical && elemental ? add('DPS', round(physical + elemental), ['equipment_filters', 'dps'], worked) : []),
      ...add('Physical DPS', physical, ['equipment_filters', 'pdps'], worked),
      ...add('Elemental DPS', elemental, ['equipment_filters', 'edps'], worked),
      ...written('Spirit', ['equipment_filters', 'spirit']),
    ];
  }
  if (category === 'Map') {
    // Waystones write them like "Pack Size: +34% (augmented)". Drops are what a waystone is bought for, so those start ticked.
    const number = (name: string) => parseFloat((field(name) ?? '').replace('+', '')) || 0;
    const map = (name: string, on: boolean, key: string, unit = '%') => {
      const value = number(name);
      return value > 0 ? [{ label: `${name}: ${value}${unit}`, tags: [], on, min: value, path: ['map_filters', key] as [string, string] }] : [];
    };
    return [
      ...map('Waystone Drop Chance', true, 'map_bonus'), ...map('Item Rarity', true, 'map_iir'),
      ...map('Pack Size', false, 'map_packsize'), ...map('Rare Monsters', false, 'map_rare_monsters'),
      ...map('Magic Monsters', false, 'map_magic_monsters'), ...map('Gold', false, 'map_gold'),
      ...map('Experience', false, 'map_experience'), ...map('Revives Available', false, 'map_revives', ''),
    ];
  }
  return [];
}

// ---- Mods ----

const TYPE_TAGS: Record<Mod['type'], string> = {
  explicit: 'Explicit', implicit: 'Implicit', fractured: 'Fractured', crafted: 'Crafted', enchant: 'Enchant', rune: 'Rune', desecrated: 'Desecrated',
};

function modFilter(mod: Mod): Filter {
  const { value, stat, type } = mod;
  // Crafted, fractured and desecrated mods work like ordinary ones, so items with the ordinary mod are found too.
  const types: Mod['type'][] = type === 'fractured' || type === 'crafted' || type === 'desecrated' ? [type, 'explicit'] : [type];
  const filter: Filter = {
    label: mod.text, tags: [TYPE_TAGS[type], ...(mod.source ? [mod.source] : [])], tier: mod.tier, on: false,
    ids: [...new Set(types.flatMap((t) => stat.ids[t] ?? []))],
  };
  if (value === undefined) return { ...filter, flag: true };
  // The boxes use the item's own number. The trade site may count the other way round.
  if (mod.negate !== !!stat.inverted) filter.flip = true;
  const { min = value, max = value } = mod;
  if (min !== max) filter.roll = `${min} to ${max}`;
  // The trade site compares one number, so "Adds 5 to 10" is searched as 7.5.
  if ((mod.text.match(/\d+(?:\.\d+)?/g) ?? []).length > 1 && !mod.text.includes(String(Math.abs(value)))) {
    filter.tags.push('Uses the average');
  }
  // Exactly what's on the item, or better.
  const better = stat.better * (mod.negate ? -1 : 1);
  const exact = /^Adds \d+ Passive/.test(mod.text); // cluster jewels are priced for an exact number of passives
  if (better >= 0 || exact) filter.min = value;
  if (better <= 0 || exact) filter.max = value;
  return filter;
}

/** The trade site adds up mods with the same stat, so search for their sum. */
function merged(mods: Mod[]): Mod[] {
  const out: Mod[] = [];
  for (const mod of mods) {
    const same = mod.value === undefined ? undefined : out.find((m) => m.value !== undefined
      && m.stat.ref === mod.stat.ref && m.type === mod.type && m.negate === mod.negate);
    if (!same) {
      out.push({ ...mod });
      continue;
    }
    const before = same.value!;
    const sum = (a?: number, b?: number) => round((a ?? 0) + (b ?? 0));
    Object.assign(same, {
      value: sum(before, mod.value), min: sum(same.min, mod.min), max: sum(same.max, mod.max),
      tier: undefined, source: same.source ?? mod.source,
    });
    // "Adds 5 to 10" shows two numbers, not their average, so its wording stays as it is.
    if ((same.stat.ref.match(/#/g) ?? []).length === 1) same.text = same.text.replace(String(before), String(same.value));
  }
  return out;
}

// ---- The whole search ----

/**
 * Room left on a magic or rare item, and its desecrated modifiers, from the headers of an advanced copy (Ctrl+Alt+C),
 * such as { Prefix Modifier "Hale" (Tier: 8) }. The trade site counts these too.
 */
function affixFilters(lines: string[], rarity: string): Filter[] {
  const headers = lines.filter((l) => l.startsWith('{ ') && l.endsWith('}'));
  const most = rarity === 'Rare' ? 3 : rarity === 'Magic' ? 1 : 0;
  if (!most || !headers.length) return [];
  const count = (re: RegExp) => headers.filter((h) => re.test(h)).length;
  const prefixes = count(/Prefix Modifier/);
  const suffixes = count(/Suffix Modifier/);
  const unrevealed = count(/Unrevealed/);
  const desecrated = count(/Desecrated/);
  const worked = ['Worked out from the mods'];
  const row = (label: string, id: string, min: number): Filter => ({ label, tags: worked, on: false, min, ids: [id] });
  return [
    ...(most - prefixes > 0 ? [row(`Open prefixes: ${most - prefixes} or more`, 'pseudo.pseudo_number_of_empty_prefix_mods', most - prefixes)] : []),
    ...(most - suffixes > 0 ? [row(`Open suffixes: ${most - suffixes} or more`, 'pseudo.pseudo_number_of_empty_suffix_mods', most - suffixes)] : []),
    ...(desecrated ? [{ ...row(`Desecrated modifiers: ${desecrated} or more`, 'pseudo.pseudo_number_of_desecrated_mods', desecrated), extra: true }] : []),
    ...(unrevealed ? [row(`Unrevealed modifiers: ${unrevealed} or more`, 'pseudo.pseudo_number_of_unrevealed_mods', unrevealed)] : []),
  ];
}

const chip = (label: string, path: [string, string], extra: Partial<Filter>): Filter =>
  ({ label, tags: [], on: true, chip: true, path, ...extra });

const extrasLast = (a: Filter, b: Filter) => Number(!!a.extra) - Number(!!b.extra);

export function searchBuilder(data: TradeData) {
  const readMods = modReader(data);
  const baseNames = Object.keys(data.bases).sort((a, b) => b.length - a.length);

  function gemSearch(item: Item): SearchForm {
    const [variant, gem] = data.gems[item.name] ?? [];
    const filters = [chip(item.corrupted ? 'Corrupted' : 'Not corrupted', ['misc_filters', 'corrupted'], { option: String(item.corrupted) })];
    if (item.quality) {
      filters.unshift(chip(`${item.quality}% quality or more`, ['misc_filters', 'quality'], { min: item.quality }));
    }
    if (item.gemLevel) {
      filters.unshift(chip(`Level ${item.gemLevel} or more`, ['misc_filters', 'gem_level'], { min: item.gemLevel }));
    }
    return { presets: [{ name: 'Gem', type: gem ?? item.name, variant, filters }], unknown: [] };
  }

  /** Viscera (Wickerman parts) list their stats after the item level. They count as implicits. */
  function visceraSearch(item: Item, text: string): SearchForm {
    const marked = text.replace(/\r/g, '').replace(/^\{ .*\}$/gm, '{ Implicit Modifier }')
      .replace(/(^Item Level: \d+\n-{4,}\n)(?!\{)/m, '$1{ Implicit Modifier }\n');
    const { mods, unknown } = readMods(marked);
    const stats = () => merged(mods).map((mod) => ({ ...modFilter(mod), on: true }));
    const part: SearchPreset = { name: 'This part', type: item.baseType, filters: stats() };
    const slot = item.viscera?.slot;
    // If a stat can't be searched, other parts could match without it, so only search for this one.
    if (!slot || !mods.length || unknown.length) return { presets: [part], unknown };
    const anyPart: SearchPreset = {
      name: 'Same stats', category: `viscera.${slot}`, categoryName: SLOT_NAMES[slot], filters: stats(),
    };
    return { presets: [anyPart, part], unknown };
  }

  /** Filters for this item. Things sold in bulk have a tag instead. */
  return function buildSearch(text: string): SearchForm | undefined {
    const item = parseItem(text);
    if (!item) return undefined;
    if (item.beast) {
      // The kind of beast, which is usually the second name. A red beast's own name might be the kind.
      const type = [item.beast, item.name, item.baseType].find((n) => data.beasts.includes(n)) ?? item.beast;
      return { presets: [{ name: 'Beast', type, filters: [] }], unknown: [] };
    }
    if ((isStackable(item) || item.rarity === 'Normal') && Object.hasOwn(data.tags, item.name)) {
      return { presets: [], unknown: [], bulk: data.tags[item.name] };
    }
    if (isStackable(item)) return undefined;
    if (item.rarity === 'Gem') return gemSearch(item);
    if (item.viscera) return visceraSearch(item, text);

    // A magic item's name is its base with affixes around it.
    // Waystones keep their tier in the base, like "Waystone (Tier 14)".
    const named = Object.hasOwn(data.bases, item.baseType) ? item.baseType : item.baseType.replace(/ \(Tier \d+\)$/, '');
    const base = Object.hasOwn(data.bases, named) ? named
      : item.rarity === 'Magic' || /Map/.test(item.itemClass)
        ? baseNames.find((b) => ` ${named} `.includes(` ${b} `)) : named;
    if (!base) return undefined;
    const category: string | undefined = data.bases[base];
    const isMap = category === 'Map';
    const isCluster = category === 'Cluster Jewel';
    const isUnique = item.rarity === 'Unique';
    const ofBase = { type: base, ...(Object.hasOwn(TYPE_VARIANTS, base) && { variant: TYPE_VARIANTS[base] }) };
    const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());

    // Each preset gets its own copies, so a change in one doesn't affect the other.
    const about = (options: { itemLevel?: boolean; influence?: boolean }): Filter[] => {
      const tier = Number(/\(Tier (\d+)\)/.exec(item.baseType)?.[1] ?? lines.find((l) => l.startsWith('Map Tier: '))?.slice(10));
      const chips = INFLUENCES.filter((n) => lines.includes(`${n} Item`)).map((n): Filter => ({
        label: n, tags: [], on: !!options.influence, chip: true, flag: true, ids: [`pseudo.pseudo_has_${n.toLowerCase()}_influence`],
      }));
      if (item.itemLevel && !isUnique && !isMap) {
        chips.unshift(chip(`Item level ${item.itemLevel} or more`, ['type_filters', 'ilvl'], { min: item.itemLevel, on: !!options.itemLevel }));
      }
      if (item.links >= 5) chips.unshift(chip(`${item.links} links`, ['socket_filters', 'links'], { min: item.links }));
      if (tier) chips.unshift(chip(`Tier ${tier}`, ['map_filters', 'map_tier'], { min: tier, max: tier }));
      chips.push(chip(item.corrupted ? 'Corrupted' : 'Not corrupted', ['misc_filters', 'corrupted'],
        { option: String(item.corrupted) }));
      if (!item.identified) chips.push(chip('Unidentified', ['misc_filters', 'identified'], { option: 'false' }));
      return chips;
    };

    const { mods, unknown } = readMods(text, category);
    const found = merged(mods);
    const props = properties(text, category);

    if (isUnique) {
      // Mods that are the same on every copy start hidden and unticked.
      const filters = found.map((mod): Filter => {
        const f = modFilter(mod);
        const same = !f.roll && mod.type === 'explicit';
        return { ...f, on: !same, extra: same };
      });
      return {
        presets: [{
          name: 'Unique', title: item.identified ? item.name.replace(/^Foulborn /, '') : undefined,
          ...ofBase, rarity: 'unique',
          filters: [...about({}), ...filters, ...props.map((f) => ({ ...f, extra: true }))].sort(extrasLast),
        }],
        unknown,
        ...(!item.identified && { uniques: data.uniques?.[base] ?? [] }),
      };
    }

    // Every mod on the item starts ticked, except on waystones, where they rarely matter, and socketed runes, which can be swapped.
    const rows = found.map((mod) => ({ mod, filter: { ...modFilter(mod), on: !isMap && mod.type !== 'rune' } }));
    const sums = category && !/Map|Jewel|Flask/.test(category) ? totals(found) : [];
    // A crafting base is worth more with room for another mod, so these are in both searches.
    const room = isMap || !item.identified ? [] : affixFilters(lines, item.rarity);

    const categoryId = category && !BASE_MATTERS.includes(category) ? CATEGORY_IDS[category] : undefined;
    const similar: SearchPreset = {
      name: 'Similar items', rarity: 'nonunique',
      ...(categoryId ? { category: categoryId, categoryName: category } : ofBase),
      // On maps, what drops matters more than the mods.
      filters: [...about({ itemLevel: isCluster }), ...(isMap ? [...props, ...rows.map((r) => r.filter)] : [...rows.map((r) => r.filter), ...props]), ...room, ...sums]
        .sort(extrasLast),
    };
    // For crafting: the base itself, with only the mods that crafting keeps.
    const kept = rows.filter(({ mod }) => ['implicit', 'fractured', 'enchant'].includes(mod.type)).map(({ filter, mod }): Filter => ({
      ...filter, on: mod.type === 'fractured' || isCluster,
      ids: mod.type === 'fractured' ? mod.stat.ids.fractured : filter.ids,
    }));
    const crafting: SearchPreset = {
      name: 'Base item', ...ofBase, rarity: 'nonunique',
      filters: [...about({ itemLevel: true, influence: true }), ...kept, ...room.map((f) => ({ ...f })), ...(isMap ? props.map((f) => ({ ...f, on: false })) : [])],
    };
    const hasMods = item.identified && found.some((m) => m.type === 'explicit' || m.type === 'crafted' || m.type === 'fractured');
    return { presets: hasMods ? [similar, crafting] : [crafting], unknown };
  };
}

/** The search in the trade site's own format. */
export function searchQuery(preset: SearchPreset, status: ListingStatus): object {
  const filters: Record<string, { filters: Record<string, unknown> }> = {};
  const set = (group: string, key: string, value: unknown) => { (filters[group] ??= { filters: {} }).filters[key] = value; };
  const all: unknown[] = [];
  const anyOf: unknown[] = [];
  if (preset.rarity) set('type_filters', 'rarity', { option: preset.rarity });
  if (preset.category) set('type_filters', 'category', { option: preset.category });

  for (const f of preset.filters) {
    if (!f.on) continue;
    let { min, max } = f;
    if (f.flip) [min, max] = [max === undefined ? undefined : -max, min === undefined ? undefined : -min];
    const range = { ...(min !== undefined && { min }), ...(max !== undefined && { max }) };
    const hasRange = Object.keys(range).length > 0;
    if (f.path && (f.option || hasRange)) set(...f.path, f.option ? { option: f.option } : range);
    const stats = (f.ids ?? []).map((id) => ({ id, ...(!f.flag && hasRange && { value: range }) }));
    if (stats.length > 1) anyOf.push({ type: 'count', value: { min: 1 }, filters: stats });
    else all.push(...stats);
  }
  return {
    status: { option: status },
    ...(preset.title && { name: preset.title }),
    ...(preset.type && { type: preset.variant ? { discriminator: preset.variant, option: preset.type } : preset.type }),
    stats: [{ type: 'and', filters: all }, ...anyOf],
    filters,
  };
}

/** A link that opens the search on the official trade site. */
export function searchUrl(preset: SearchPreset, league: string, status: ListingStatus): string {
  const query = searchQuery(preset, status);
  return `${TRADE}/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify({ query, sort: { price: 'asc' } }))}`;
}
