// The endgame checklist: what each character has done, from the game's log. The log says which areas were entered and
// at what level, and the character's class on each level-up, but never that a boss died, so arenas tick themselves as
// "been there" and the player ticks "killed". Pure, so it can be tested.
import type { AreaData } from './client-log.ts';

/** What the log has shown of one character's endgame. */
export interface Progress {
  /** Arenas, trials and other milestones entered: when first, and the highest area level. */
  seen: Record<string, { at: number; level: number }>;
  /** Endgame maps entered, by area id, and the highest map area level. */
  maps: Record<string, number>;
  highest?: number;
  /** Class names from level-ups: the base class, and the ascendancy once there is one. */
  classes: string[];
}

export const emptyProgress = (): Progress => ({ seen: {}, maps: {}, classes: [] });

/** PoE 2's base classes. A class name from a level-up that isn't one of these is an ascendancy. */
const BASE_CLASSES = ['Warrior', 'Ranger', 'Huntress', 'Witch', 'Sorceress', 'Mercenary', 'Monk', 'Druid', 'Shadow', 'Marauder', 'Duelist', 'Templar'];

/** Areas worth remembering: arenas, trials and the way into the endgame. Quest versions count as the arena. */
export function milestone(id: string): string | undefined {
  if (/^Sanctum_\d/.test(id)) return id.replace(/_Foyer_\d$/, ''); // a floor of the Trial of the Sekhemas
  if (/^MapUberBoss_/.test(id)) return id.replace(/_Quest$/, '');
  if (/^(G3_10|G_Endgame_Town|TN_WorldMap|BreachDomain_01|RitualLeagueBoss|ExpeditionLeagueBoss|Abyss_Pinnacle|ChayulaLeague_TowerBoss)$/.test(id)) return id;
  if (/^Conquerors_Castle_(Ezomyte|Maraketh|Karui|Unclaimed|Vampire_Arena)$/.test(id)) return id;
  return undefined;
}

/** Notes one area entered, for the character being played. */
export function noteArea(p: Progress, id: string, level: number, at: number, isMap: boolean): Progress {
  const key = milestone(id);
  let next = p;
  if (key) {
    const had = p.seen[key];
    if (!had || level > had.level) next = { ...next, seen: { ...next.seen, [key]: { at: had?.at ?? at, level: Math.max(level, had?.level ?? 0) } } };
  }
  if (isMap) {
    next = { ...next, maps: { ...next.maps, [id]: (next.maps[id] ?? 0) + 1 }, highest: Math.max(next.highest ?? 0, level) };
  }
  return next;
}

/** Notes a class name from a level-up. */
export const noteClass = (p: Progress, className: string): Progress =>
  (p.classes.includes(className) ? p : { ...p, classes: [...p.classes, className] });

/** The ascendancy, once a level-up has shown one. */
export const ascendancyOf = (p?: Progress) => p?.classes.find((c) => !BASE_CLASSES.includes(c));

/** Map tier from area level: tier 1 is area level 65. */
export const mapTier = (level: number) => Math.max(1, level - 64);

export interface Check {
  /** What a tick is saved under. Missing for a line that only shows numbers. */
  key?: string;
  label: string;
  detail?: string;
  /** Done, as the log shows it. */
  auto?: boolean;
  /** For arenas: the log shows it was entered, and the player ticks whether the boss died. */
  seen?: boolean;
  ticked?: boolean;
}
export interface CheckGroup { name: string; checks: Check[] }

const PINNACLES: [string, string][] = [
  ['MapUberBoss_Monolith', 'the Arbiter of Ash'], ['MapUberBoss_IronCitadel', ''], ['MapUberBoss_CopperCitadel', ''],
  ['MapUberBoss_StoneCitadel', ''], ['MapUberBoss_JadeCitadel', ''], ['MapUberBoss_FallenStar', ''],
  ['MapUberBoss_Delirium', ''], ['MapUberBoss_Ritual', ''], ['MapUberBoss_Divinity', ''],
  ['BreachDomain_01', 'Breach'], ['RitualLeagueBoss', 'Ritual'], ['ExpeditionLeagueBoss', 'Expedition'],
  ['Abyss_Pinnacle', 'Abyss'], ['ChayulaLeague_TowerBoss', ''],
];
const CASTLES = ['Conquerors_Castle_Ezomyte', 'Conquerors_Castle_Maraketh', 'Conquerors_Castle_Karui', 'Conquerors_Castle_Vampire_Arena', 'Conquerors_Castle_Unclaimed'];
const TIERS = [5, 10, 15, 16];
const ASCENSIONS = [['ascend2', 'Second ascension', '4 ascendancy points'], ['ascend3', 'Third ascension', '6 points'], ['ascend4', 'Fourth ascension', '8 points']];

const when = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The checklist for one character, from what the log showed and what the player ticked. */
export function checklist(p: Progress | undefined, ticks: Record<string, number>, data: AreaData): CheckGroup[] {
  const seen = p?.seen ?? {};
  const name = (id: string) => data.areas[id]?.name ?? id;
  const mapCount = Object.keys(p?.maps ?? {}).length;
  const highest = p?.highest;
  const reached = seen.G_Endgame_Town ?? seen.TN_WorldMap;

  const atlas: Check[] = [
    { label: 'Reached the endgame', auto: !!reached || mapCount > 0, detail: reached ? when(reached.at) : undefined },
    {
      label: mapCount ? `${mapCount} different map${mapCount === 1 ? '' : 's'} run` : 'No maps yet',
      detail: highest ? `Highest: area level ${highest} (tier ${mapTier(highest)})` : undefined,
    },
    ...TIERS.map((tier) => ({ label: `A tier ${tier}${tier === 16 ? ' or higher' : ''} map`, auto: !!highest && mapTier(highest) >= tier })),
  ];

  const ascendancy = ascendancyOf(p);
  const floors = Object.keys(seen).filter((k) => /^Sanctum_\d$/.test(k)).map((k) => Number(k.slice(8)));
  const sekhemas = floors.length ? Math.max(...floors) : 0;
  const sekhemasLevel = Math.max(0, ...Object.entries(seen).filter(([k]) => /^Sanctum_\d$/.test(k)).map(([, v]) => v.level));
  const chaos = seen.G3_10;
  const ascension: Check[] = [
    { label: 'First ascension', auto: !!ascendancy, detail: ascendancy ? `You're ${/^[AEIOU]/.test(ascendancy) ? 'an' : 'a'} ${ascendancy}` : 'Shows once you level up after ascending' },
    {
      label: sekhemas ? `Trial of the Sekhemas: floor ${sekhemas} reached` : 'Trial of the Sekhemas: not tried',
      detail: sekhemas ? `Highest area level ${sekhemasLevel}` : undefined,
    },
    { label: chaos ? 'Trial of Chaos: tried' : 'Trial of Chaos: not tried', detail: chaos ? `Highest area level ${chaos.level}` : undefined },
    ...ASCENSIONS.map(([key, label, detail]) => ({ key, label, detail, ticked: !!ticks[key] })),
  ];

  const arena = (id: string, hint: string): Check => ({
    key: `kill:${id}`, label: name(id), detail: [hint, seen[id] ? `been there, area level ${seen[id].level}` : ''].filter(Boolean).join(' · ') || undefined,
    seen: !!seen[id], ticked: !!ticks[`kill:${id}`],
  });
  const groups: CheckGroup[] = [
    { name: 'Atlas', checks: atlas },
    { name: 'Ascension', checks: ascension },
    { name: 'Pinnacle bosses', checks: PINNACLES.filter(([id]) => data.areas[id]).map(([id, hint]) => arena(id, hint)) },
  ];
  const castles = CASTLES.filter((id) => data.areas[id]);
  if (castles.length) groups.push({ name: 'Conquerors castles', checks: castles.map((id) => arena(id, '')) });
  return groups;
}

/** How much of the list is done: ticked or done by the log, out of everything that can be. */
export function doneCount(groups: CheckGroup[]) {
  const all = groups.flatMap((g) => g.checks).filter((c) => c.key || c.auto !== undefined);
  return { done: all.filter((c) => c.ticked || c.auto).length, total: all.length };
}
