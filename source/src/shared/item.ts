// Pure item logic: parse the text PoE copies with Ctrl+C, match it to prices, build links.
import type { Category, Item, Row } from './types.ts';

const num = (s: string) => Number(s.replace(/[^\d]/g, ''));

const CANNOT_USE = 'You cannot use this item';

export function parseItem(text: string): Item | undefined {
  // PoE adds invisible characters to some copied items.
  const sections = text.replace(/[\r\u200b\ufeff]/g, '').trim().split(/\n-{4,}(?:\n|$)/)
    .map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean));
  let head = sections[0] ?? [];
  // This warning can have its own divider, which puts the name in the next section.
  if (head.at(-1)?.startsWith(CANNOT_USE)) head = [...head, ...(sections[1] ?? [])];
  // A few items have no rarity line.
  const rarityAt = head.findIndex((l) => l.startsWith('Rarity: '));
  if (rarityAt < 0 && !head[0]?.startsWith('Item Class: ')) return undefined;
  const rarity = rarityAt < 0 ? 'Normal' : head[rarityAt].slice(8);
  const itemClass = head.find((l) => l.startsWith('Item Class: '))?.slice(12) ?? '';
  const names = head.slice(Math.max(0, rarityAt) + 1).filter((l) => !l.startsWith(CANNOT_USE));
  if (!names.length) return undefined;
  const lines = sections.flat();
  const field = (label: string) => lines.find((l) => l.startsWith(`${label}: `))?.slice(label.length + 2);
  const clean = (s: string) => s.replace(/^Superior /, '');

  let name = clean(names[0]);
  const baseType = clean(names[1] ?? names[0]);
  const level = field('Level');
  const itemLevel = field('Item Level');
  return {
    itemClass, rarity, name,
    baseType: rarity === 'Gem' ? name : baseType,
    // PoE 2 writes "Sockets: S S S".
    sockets: (field('Sockets') ?? '').split(' ').filter(Boolean).length,
    itemLevel: itemLevel ? num(itemLevel) : undefined,
    gemLevel: rarity === 'Gem' && level ? num(level) : undefined,
    quality: num(field('Quality') ?? '0'),
    stack: num((field('Stack Size') ?? '1').split('/')[0]) || 1,
    corrupted: lines.includes('Corrupted'),
    identified: !lines.includes('Unidentified'),
  };
}

export const isStackable = (item: Item) => item.rarity === 'Currency' || /Stackable/.test(item.itemClass);

const CLASS_HINTS: [RegExp, string[]][] = [
  [/Socketable|Augment/, ['Runes', 'SoulCores', 'Idols']],
  [/Omen/, ['Ritual']],
  [/Uncut/, ['UncutGems']],
  [/Map Fragment|Misc Map|Pinnacle Key|Breachstone|Barya|Ultimatum/, ['Fragments', 'Breach']],
];

/** PoE 2's lists, checked against poe.ninja's names on 2026-12-05. */
const NAME_HINTS: [RegExp, string][] = [
  [/^Uncut /, 'UncutGems'], [/Soul Core/, 'SoulCores'], [/\bRune\b|^Aldur's Legacy$/, 'Runes'], [/Idol\b|^Carved /, 'Idols'],
  [/Essence/, 'Essences'], [/^Omen |^An Audience with the King$/, 'Ritual'],
  [/Collarbone|Jawbone|\bRib$|Cranium|'s Gaze$/, 'Abyss'], [/Catalyst|Breach Splinter|Breachstone|Breachlord/, 'Breach'],
  [/\bLiquid\b/, 'Delirium'], [/\bFlux\b/, 'Expedition'], [/Alloy|Verisium|\bOre$/, 'Verisium'],
  [/Fragment|Reliquary Key|Invitation|Fate$|Barya|Call of the Shadows/, 'Fragments'],
];
const MAX_LISTS = 8;

/**
 * Price categories worth searching for this item, likeliest first. Empty means it can't be priced by name. There's a
 * limit, so one price check can't download every list.
 */
export function categoriesFor(item: Item, categories: Category[]): string[] {
  const known = new Set(categories.map((c) => c.type));
  const pick = (types: string[]) => [...new Set(types)].filter((t) => known.has(t));
  // Lineage support gems are the only gems with their own price list.
  if (item.rarity === 'Gem') return pick(['LineageSupportGems']);
  if (item.rarity === 'Unique') {
    const c = item.itemClass;
    const first = /Charm/.test(c) ? 'UniqueCharms' : /Flask/.test(c) ? 'UniqueFlasks' : /Jewel/.test(c) ? 'UniqueJewels'
      : /Relic/.test(c) ? 'UniqueSanctumRelics' : /Tablet/.test(c) ? 'UniqueTablets'
        : /Amulet|Ring|Belt/.test(c) ? 'UniqueAccessories'
          : /Helmet|Body Armour|Glove|Boot|Shield|Quiver|Foc|Buckler/.test(c) ? 'UniqueArmours' : 'UniqueWeapons';
    return pick([first, 'UniqueArmours', 'UniqueWeapons', 'UniqueAccessories', 'UniqueJewels', 'UniqueFlasks', 'UniqueCharms',
      'UniqueSanctumRelics', 'UniqueTablets']);
  }
  if (!isStackable(item) && !/Map Fragment|Misc Map|Pinnacle Key|Omen|Socketable|Augment|Uncut|Breachstone|Barya/.test(item.itemClass)) return [];
  const hinted = CLASS_HINTS.find(([re]) => re.test(item.itemClass))?.[1] ?? ['Currency'];
  const rest = categories.filter((c) => c.source === 'exchange').map((c) => c.type);
  const named = NAME_HINTS.filter(([re]) => re.test(item.name)).map(([, type]) => type);
  return pick([...named, ...hinted, ...rest]).slice(0, MAX_LISTS);
}

/**
 * Splits the prices sharing this item's name into this exact version and the others. `uniques` is how many uniques
 * the game has on an unidentified unique's base, priced or not. PoE 2's gems (lineage gems) have one price each.
 */
export function matchRows(item: Item, rows: Row[], uniques?: number): { exact: Row[]; other: Row[] } {
  const same = rows.filter((r) => r.name === item.name);
  const split = (test: (r: Row) => boolean) => ({ exact: same.filter(test), other: same.filter((r) => !test(r)) });

  if (item.rarity === 'Unique' && !item.identified) {
    // Unidentified, it copies with only its base, which several uniques can share.
    const onBase = rows.filter((r) => (r.detail ?? '').split(' · ').includes(item.baseType));
    const names = [...new Set(onBase.map((r) => r.name))];
    // Only one unique could be it, unless the game has others nobody is pricing.
    if (names.length === 1 && (uniques ?? 1) <= 1) return matchRows({ ...item, name: names[0], identified: true }, rows);
    // One price for each unique it could be, dearest first.
    const best = names.map((n) => onBase.filter((r) => r.name === n).sort((a, b) => (b.listings ?? 0) - (a.listings ?? 0))[0]);
    return { exact: [], other: best.sort((a, b) => b.chaos - a.chaos) };
  }

  if (item.rarity === 'Unique') {
    const parts = (r: Row) => (r.detail ?? '').split(' · ');
    // Some prices don't list their base, so only compare it when some price does.
    const hasBase = same.some((r) => parts(r).includes(item.baseType));
    const result = split((r) => !hasBase || parts(r).includes(item.baseType));
    const byListings = (a: Row, b: Row) => (b.listings ?? 0) - (a.listings ?? 0);
    result.exact.sort(byListings);
    result.other.sort(byListings);
    return result;
  }
  return { exact: same, other: [] };
}

export const TRADE = 'https://www.pathofexile.com/trade2';

/** Official trade site with the item filled in. The site runs the search itself. */
export function tradeUrl(item: Item, league: string): string {
  const lg = encodeURIComponent(league);
  if (isStackable(item)) return `${TRADE}/exchange/poe2/${lg}`;
  // A magic item's name mixes the base with its affixes, so there is no clean base to search for.
  if (item.rarity === 'Magic') return `${TRADE}/search/poe2/${lg}`;

  const misc: Record<string, unknown> = {};
  const typeFilters: Record<string, unknown> = {};
  const filters: Record<string, unknown> = {};
  // Waystones are listed with their tier, such as "Waystone (Tier 14)".
  const query: Record<string, unknown> = {
    status: { option: 'any' }, type: item.baseType, stats: [{ type: 'and', filters: [] }], filters,
  };
  if (item.rarity === 'Unique' && item.identified) query.name = item.name;
  if (item.rarity === 'Gem') {
    if (item.gemLevel) misc.gem_level = { min: item.gemLevel };
    if (item.quality) typeFilters.quality = { min: item.quality };
  } else {
    typeFilters.rarity = { option: item.rarity.toLowerCase() };
    if (item.rarity !== 'Unique' && item.itemLevel) typeFilters.ilvl = { min: item.itemLevel };
  }
  if (item.corrupted) misc.corrupted = { option: 'true' };
  if (Object.keys(typeFilters).length) filters.type_filters = { filters: typeFilters };
  if (Object.keys(misc).length) filters.misc_filters = { filters: misc };
  return `${TRADE}/search/poe2/${lg}?q=${encodeURIComponent(JSON.stringify({ query, sort: { price: 'asc' } }))}`;
}

export const wikiSearch = (q: string) => `https://www.poe2wiki.net/w/index.php?search=${encodeURIComponent(q)}`;

export function wikiUrl(item: Item): string {
  if (item.rarity === 'Magic') return wikiSearch(item.name);
  const usesBase = item.rarity === 'Rare' || (item.rarity === 'Unique' && !item.identified);
  const title = usesBase ? item.baseType : item.name;
  return `https://www.poe2wiki.net/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}
