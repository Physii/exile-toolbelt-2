// Builds search text for PoE 2's stash, vendor and other search boxes. Spaces mean AND, quotes group words, ! excludes
// and | means OR. Since 3.29, search also reads advanced descriptions, so "35% increased" can be "35(31-35)% increased".
import { asLine, cover, pieces as piecesOf, type Rules } from './regex-match.ts';

export const MAX_SEARCH = 250;

// ---- Data (static/regex-data.json) ----

export interface RegexOption {
  /** The line's text, with # for numbers. Saved searches use this, so they still work after the data is updated. */
  key: string;
  label?: string;
  section?: string;
  /** Text that's only on this option. */
  match: string;
  /** For a lowest value: what's just before and after the number. */
  value?: [before: string, after: string];
  /** What it can roll, highest first. */
  tiers?: [min: number, max: number][];
  /** The rest of this item's own text. */
  more?: string[];
  /** The types of item it can be on (see RegexKind). Missing means every type. */
  kinds?: string[];
}
/**
 * A type of item in a pool, such as a cluster jewel's enchantment or a flask's kind. Choosing one leaves out the
 * modifiers that can't be on it.
 */
export interface RegexKind {
  id: string; label: string;
  /** For grouping the list, such as "Large cluster jewels". */
  group?: string;
  /** A search term that finds this type and nothing else in the pool. Without one, the type only shortens the list. */
  match?: string;
}
export interface RegexPool extends Rules {
  options: RegexOption[];
  /** Other text these items can have. */
  noise: string[];
  /** Options nothing can tell apart from something else. */
  left: string[];
  /** Picks can share a piece of text. */
  share?: boolean;
  /** The options are whole items, so one item can't be two of them. */
  names?: boolean;
  kinds?: RegexKind[];
}
export interface RegexData { source: string; pools: Record<string, RegexPool> }

export const labelOf = (o: RegexOption) => o.label ?? o.key;

// ---- Numbers ----

/** Matches whole numbers from `min` up: 84 becomes 8[4-9]|9\d|\d{3}. `digits` is the most digits it could have. */
export function atLeast(min: number, digits = 3): string {
  const text = String(Math.max(0, Math.floor(min)));
  const out: string[] = [];
  const rest = (n: number) => '\\d'.repeat(n);
  const from = (n: number) => (n === 0 ? '\\d' : n === 9 ? '9' : `[${n}-9]`);
  const size = text.length;
  if (/^\d0*$/.test(text)) {
    out.push(from(Number(text[0]) || (size > 1 ? 1 : 0)) + rest(size - 1));
  } else {
    for (let i = size - 1; i >= 0; i--) {
      const digit = Number(text[i]);
      if (i === size - 1) out.push(text.slice(0, i) + from(digit));
      else if (digit < 9) out.push(text.slice(0, i) + from(digit + 1) + rest(size - 1 - i));
    }
  }
  if (digits > size) out.push(digits === size + 1 ? `\\d{${digits}}` : `\\d{${size + 1},}`);
  return out.join('|');
}

/** Every whole number between two others, for short ranges such as map tiers. */
export function between(min: number, max: number): string {
  const groups = new Map<string, number[]>();
  for (let n = min; n <= max; n++) {
    const tens = String(n).slice(0, -1);
    groups.set(tens, [...(groups.get(tens) ?? []), n % 10]);
  }
  return [...groups].map(([tens, ones]) => tens
    + (ones.length === 10 ? '\\d' : ones.length === 1 ? ones[0] : `[${ones[0]}${ones.length > 2 ? '-' : ''}${ones.at(-1)}]`)).join('|');
}

// ---- What you can search for ----

export interface RegexFilter {
  id: string; label: string;
  /** A list to choose from, a lowest number, or text to type. */
  choices?: [value: string, label: string][];
  max?: number;
  hint?: string;
  /** The search for a value, or undefined if the value doesn't work. `all` has every filter's value. */
  term: (value: string, all: Record<string, string>) => string | undefined;
}

const quote = (term: string) => `"${term}"`;
const choice = (id: string, label: string, options: [value: string, label: string, term: string][]): RegexFilter => ({
  id, label, choices: options.map(([value, text]) => [value, text]), term: (v) => options.find(([value]) => value === v)?.[2],
});
/** A lowest number, written just after `before` on the item. */
const lowest = (id: string, label: string, before: string, after = '', max = 999): RegexFilter => ({
  id, label, max,
  term: (v) => (/^\d+$/.test(v) && Number(v) > 0 && Number(v) <= max
    ? quote(`${before}(${atLeast(Number(v), String(max).length)})${after}`) : undefined),
});

const RARITY = choice('rarity', 'Rarity', [
  ['normal', 'Normal', '"rarity: normal"'], ['magic', 'Magic', '"rarity: magic"'], ['rare', 'Rare', '"rarity: rare"'],
  ['magic-rare', 'Magic or rare', '"rarity: (magic|rare)"'], ['unique', 'Unique', '"rarity: unique"'],
  ['not-unique', 'Not unique', '"!rarity: unique"'],
]);
const CORRUPTED = choice('corrupted', 'Corrupted', [['no', 'No', '!corrupted'], ['yes', 'Yes', 'corrupted']]);
const IDENTIFIED = choice('identified', 'Identified', [['yes', 'Yes', '!unidentified'], ['no', 'No', 'unidentified']]);
const ITEM_LEVEL = lowest('level', 'Lowest item level', 'item level: ', '', 100);
const QUALITY = lowest('quality', 'Lowest quality', 'quality[^:]*: \\+', '%', 100);
const BASICS = [RARITY, CORRUPTED, IDENTIFIED, ITEM_LEVEL];

// PoE 2 writes sockets as "Sockets: S S S".
const SOCKETS: RegexFilter[] = [
  choice('sockets', 'Sockets', [1, 2, 3].map((n) => [String(n), n === 3 ? '3' : `${n} or more`, `"sockets: (s ){${n - 1}}s"`])),
];

// A waystone's totals, such as "Waystone Drop Chance: +95% (augmented)", add up its modifiers' bonuses.
const WAYSTONE_TOTALS = [
  lowest('drops', 'Lowest waystone drop chance', 'waystone drop chance: \\+', '%'),
  lowest('item-rarity', 'Lowest item rarity', 'item rarity: \\+', '%'),
  lowest('pack', 'Lowest pack size', 'pack size: \\+', '%'),
  lowest('monster-rarity', 'Lowest monster rarity', 'monster rarity: \\+', '%'),
  lowest('effectiveness', 'Lowest monster effectiveness', 'monster effectiveness: \\+', '%'),
  lowest('revives', 'Lowest revives', 'revives available: ', '', 9),
];
const TIERS = Array.from({ length: 16 }, (_, i): [string, string] => [String(i + 1), String(i + 1)]);
const WAYSTONE_TIERS: RegexFilter[] = [
  {
    id: 'tier', label: 'Lowest tier', choices: TIERS,
    term: (v, all) => {
      const [min, max] = [Number(v), Number(all['tier-max'] || 16)];
      // Modifiers have tiers too, written "(Tier: 1)", so this needs the word waystone.
      return min <= max ? quote(`waystone \\(tier (${between(min, max)})\\)`) : undefined;
    },
  },
  { id: 'tier-max', label: 'Highest tier', choices: TIERS, term: (v, all) => (all.tier ? '' : WAYSTONE_TIERS[0].term('1', { 'tier-max': v })) },
];
const USES = choice('uses', 'Uses left', [['10', '10', '"10 uses remaining"'], ['5', '5 or more', '"([5-9]|10) uses remaining"']]);

export interface RegexTarget {
  id: string; name: string;
  /** Where new searches go, and how the list of targets is grouped. */
  folder: string;
  pool?: string;
  filters: RegexFilter[];
  /** poe.ninja lists with prices for these names. */
  prices?: string[];
  note?: string;
  /** The start of the line the picks are on, as a pattern, such as "reward: .*" when the picks are part of a longer line. */
  line?: string;
}

const gear = (id: string, name: string, more: RegexFilter[] = []): RegexTarget =>
  ({ id, name, folder: 'Gear', pool: id, filters: [...BASICS, ...more] });
const bulk = (id: string, name: string, prices: string[], note?: string): RegexTarget =>
  ({ id, name, folder: 'Currency and crafting', pool: id, filters: [], prices, note });
const NAMES_ONLY = 'Toolbelt doesn\'t have all the text on these, so check the results before selling or using anything.';

export const TARGETS: RegexTarget[] = [
  {
    id: 'waystones', name: 'Waystones', folder: 'Waystones', pool: 'waystones',
    filters: [...WAYSTONE_TIERS, ...WAYSTONE_TOTALS, RARITY, CORRUPTED, IDENTIFIED],
    note: 'Unidentified waystones hide their modifiers, so Avoid can\'t rule them out. Set Identified to Yes to leave them out.',
  },
  { id: 'tablets', name: 'Precursor tablets', folder: 'Waystones', pool: 'tablets', filters: [USES, RARITY, CORRUPTED, IDENTIFIED] },
  { id: 'vendor', name: 'Vendors and leveling', folder: 'Vendors', pool: 'gear', filters: [...SOCKETS, ...BASICS] },
  gear('boots', 'Boots', SOCKETS), gear('gloves', 'Gloves', SOCKETS), gear('helmets', 'Helmets', SOCKETS),
  gear('body', 'Body armour', SOCKETS), gear('shields', 'Shields', SOCKETS), gear('bucklers', 'Bucklers', SOCKETS),
  gear('foci', 'Foci', SOCKETS), gear('belts', 'Belts'), gear('rings', 'Rings'), gear('amulets', 'Amulets'), gear('quivers', 'Quivers'),
  gear('bows', 'Bows', SOCKETS), gear('crossbows', 'Crossbows', SOCKETS), gear('wands', 'Wands', SOCKETS),
  gear('staves', 'Staves', SOCKETS), gear('sceptres', 'Sceptres', SOCKETS),
  gear('one-handed', 'One-handed weapons', SOCKETS), gear('two-handed', 'Two-handed weapons', SOCKETS),
  { id: 'jewels', name: 'Jewels', folder: 'Jewels', pool: 'jewels', filters: BASICS },
  { id: 'flasks', name: 'Flasks', folder: 'Flasks and charms', pool: 'flasks', filters: [QUALITY, ...BASICS] },
  { id: 'charms', name: 'Charms', folder: 'Flasks and charms', pool: 'charms', filters: [QUALITY, ...BASICS] },
  {
    id: 'gems', name: 'Gems', folder: 'Gems', pool: 'gems', note: NAMES_ONLY,
    filters: [lowest('gem-level', 'Lowest gem level', '^level: ', '', 40), QUALITY, CORRUPTED],
  },
  bulk('currency', 'Currency and fragments', ['Currency', 'Fragments']), bulk('essences', 'Essences', ['Essences']),
  bulk('omens', 'Omens', ['Ritual']), bulk('runes', 'Runes', ['Runes']), bulk('soul-cores', 'Soul cores', ['SoulCores']),
  bulk('idols', 'Idols', ['Idols']), bulk('catalysts', 'Catalysts', ['Breach']), bulk('emotions', 'Liquid emotions', ['Delirium']),
  { id: 'custom', name: 'Write your own', folder: 'Other', filters: [] },
];
export const FOLDERS = [...new Set(TARGETS.map((t) => t.folder))];

// ---- Saved searches ----

export interface RegexPick { avoid?: boolean; min?: number }
export interface RegexState {
  target: string;
  /** Whether an item needs one of the wanted picks, or all of them. */
  need: 'any' | 'all';
  picks: Record<string, RegexPick>;
  filters: Record<string, string>;
  /** Search text to add as it is. */
  extra: string;
}

export const newState = (target: string, more: Partial<RegexState> = {}): RegexState =>
  ({ target, need: 'any', picks: {}, filters: {}, extra: '', ...more });
export const saveState = (s: RegexState) => `${JSON.stringify(s, null, 2)}\n`;

/** Reads a saved search, or returns undefined if it isn't one. Ignores any parts it doesn't understand. */
export function readState(text: string): RegexState | undefined {
  let saved: any;
  try {
    saved = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!saved || !TARGETS.some((t) => t.id === saved.target)) return undefined;
  const entries = (value: unknown) => (value && typeof value === 'object' ? Object.entries(value) : []);
  return newState(saved.target, {
    need: saved.need === 'all' ? 'all' : 'any',
    picks: Object.fromEntries(entries(saved.picks).map(([key, p]: [string, any]) => [key, {
      ...(p?.avoid === true && { avoid: true }), ...(Number.isInteger(p?.min) && p.min > 0 && { min: p.min }),
    }])),
    filters: Object.fromEntries(entries(saved.filters).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
    extra: typeof saved.extra === 'string' ? saved.extra : '',
  });
}

// ---- Building the search ----

export interface RegexResult {
  /** More than one when it's too long for a single search. Use them one after another. */
  searches: string[];
  problems: string[];
}

/** In advanced descriptions the roll range comes straight after the number. */
const RANGE = '(\\([^)]*\\))?';

function termFor(option: RegexOption, min?: number): string {
  if (!min || !option.value) return option.match;
  const [before, after] = option.value;
  const sign = before ? '[+-]?' : '';
  return `${before}${sign}(${atLeast(min, 4)})${RANGE}${after}`;
}

/** Whether an option can be on the chosen type of item. */
export const canBeOn = (option: RegexOption, kind?: RegexKind) => !kind || !option.kinds || option.kinds.includes(kind.id);

/**
 * The terms for some picks. They may share text, but never match anything that isn't picked. `within` is the type the
 * search makes sure of: then only that type's modifiers need avoiding, so a shorter piece of text may do.
 */
function termsFor(picked: [RegexOption, RegexPick][], pool: RegexPool, canShare: boolean, within?: RegexKind): string[] {
  const possible = pool.options.filter((o) => canBeOn(o, within));
  const textOf = (list: RegexOption[]) => [...pool.noise, ...list.flatMap((o) => [o.key, ...(o.more ?? [])])].map(asLine).join('\n');
  const shortest = (option: RegexOption) => {
    if (!within) return option.match;
    const avoid = textOf(possible.filter((o) => o !== option));
    const piece = piecesOf(asLine(option.key), pool).find((p) => !avoid.includes(p));
    return piece && piece.length < option.match.length ? piece : option.match;
  };
  const separate = picked.map(([option, pick]) => (pick.min ? termFor(option, pick.min) : shortest(option)));
  if (!canShare || !pool.share || picked.length < 2) return separate;
  const simple = picked.filter(([, pick]) => !pick.min).map(([option]) => option);
  const chosen = new Set(simple);
  const avoid = textOf(possible.filter((o) => !chosen.has(o)));
  const { pieces, missed } = cover(simple.map((o) => asLine(o.key)), avoid, pool);
  const shared = [
    ...pieces, ...simple.filter((o) => missed.includes(asLine(o.key))).map((o) => o.match),
    ...picked.filter(([, pick]) => pick.min).map(([option, pick]) => termFor(option, pick.min)),
  ];
  return shared.join('|').length < separate.join('|').length ? shared : separate;
}

export function buildRegex(state: RegexState, data?: RegexData): RegexResult {
  const target = TARGETS.find((t) => t.id === state.target)!;
  const pool = target.pool ? data?.pools[target.pool] : undefined;
  const problems: string[] = [];
  const picked: [RegexOption, RegexPick][] = [];
  const gone: string[] = [];
  if (pool) {
    const byKey = new Map(pool.options.map((o) => [o.key, o]));
    for (const [key, pick] of Object.entries(state.picks)) {
      const option = byKey.get(key);
      if (option) picked.push([option, pick]);
      else gone.push(key);
    }
  }
  if (gone.length) problems.push(`These aren't in the game data any more, so they're not in the search: ${gone.join('; ')}`);
  // The type of item, such as a cluster jewel's enchantment, leaves out what can't be on it.
  const kindId = state.filters.kind;
  const kind = kindId ? pool?.kinds?.find((k) => k.id === kindId) : undefined;
  if (kindId && pool && !kind) problems.push('The chosen type isn\'t in the game data any more, so it\'s not in the search.');
  const offType = picked.filter(([option]) => !canBeOn(option, kind));
  if (offType.length) {
    problems.push(`These can't be on ${kind!.label}, so they're not in the search: ${offType.map(([o]) => labelOf(o)).join('; ')}`);
    picked.splice(0, picked.length, ...picked.filter(([option]) => canBeOn(option, kind)));
  }
  const within = kind?.match ? kind : undefined;

  const wanted = picked.filter(([, p]) => !p.avoid);
  const avoided = picked.filter(([, p]) => p.avoid);
  const isAny = !!pool?.names || state.need === 'any';
  const fixed: string[] = [];
  // Some targets keep their picks on one line, such as a Valdo map's reward: there the line's start isn't the pick's.
  const onLine = (terms: string[]) => (target.line
    ? `${target.line}(${terms.map((t) => t.replace(/^\^/, '')).join('|')})` : terms.join('|'));
  if (within) fixed.push(within.match!);
  if (pool && avoided.length) fixed.push(quote(`!${onLine(termsFor(avoided, pool, true, within))}`));
  for (const filter of target.filters) {
    const value = state.filters[filter.id]?.trim();
    if (!value) continue;
    const term = filter.term(value, state.filters);
    if (term) fixed.push(term);
    else if (term === undefined) problems.push(`"${filter.label}" doesn't work with ${value}.`);
  }
  if (state.extra.trim()) fixed.push(state.extra.trim());

  const wants = pool && wanted.length ? termsFor(wanted, pool, isAny, within) : [];
  if (!isAny) {
    const search = [...wants.map((w) => quote(onLine([w]))), ...fixed].join(' ');
    if (search.length > MAX_SEARCH) problems.push(`This is ${search.length - MAX_SEARCH} characters too long for PoE. Remove something.`);
    return { searches: search ? [search] : [], problems };
  }

  // If one search is too long, share out the wanted terms. Everything else has to be in each of them.
  const searches: string[] = [];
  const build = (terms: string[]) => [...(terms.length ? [quote(onLine(terms))] : []), ...fixed].join(' ');
  let group: string[] = [];
  for (const term of wants) {
    if (group.length && build([...group, term]).length > MAX_SEARCH) {
      searches.push(build(group));
      group = [];
    }
    group.push(term);
  }
  const last = build(group);
  if (last) searches.push(last);
  const longest = Math.max(0, ...searches.map((s) => s.length));
  if (longest > MAX_SEARCH) problems.push(`This is ${longest - MAX_SEARCH} characters too long for PoE. Remove something.`);
  return { searches, problems };
}

// ---- Trying a search ----

/** Whether a search would highlight an item with this text, as closely as JavaScript can copy PoE's search. */
export function wouldMatch(search: string, itemText: string): boolean {
  const text = itemText.replace(/\r/g, '');
  const terms = [...search.matchAll(/(!?)"([^"]*)"|(\S+)/g)].map((m) => `${m[1] ?? ''}${m[2] ?? m[3]}`);
  return terms.length > 0 && terms.every((term) => {
    const not = term.startsWith('!');
    return new RegExp(not ? term.slice(1) : term, 'im').test(text) !== not;
  });
}

/** Examples for new users. */
export const EXAMPLES: [path: string, state: RegexState][] = [
  ['Waystones/No reduced recovery or max resistances', newState('waystones', {
    picks: {
      'Players have #% less Recovery Rate of Life and Energy Shield': { avoid: true },
      '#% maximum Player Resistances': { avoid: true },
      'Monster Damage Penetrates #% Elemental Resistances': { avoid: true },
    },
    filters: { identified: 'yes' },
  })],
  ['Waystones/Tier 15 or higher with good drops', newState('waystones', { filters: { tier: '15', drops: '80', 'item-rarity': '20' } })],
  ['Vendors/Two or more sockets', newState('vendor', { filters: { sockets: '2' } })],
  ['Vendors/Movement speed boots', newState('boots', { picks: { '#% increased Movement Speed': { min: 20 } } })],
];
