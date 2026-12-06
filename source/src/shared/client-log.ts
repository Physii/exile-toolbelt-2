// Reads Path of Exile 2's log file (logs/Client.txt) for the leveling companion. PoE writes a line each time it
// builds an area, and each time a character levels up:
//   2025/04/04 21:47:06 1056111625 3ef23365 [DEBUG Client 12032] Generating level 4 area "G1_4" with seed 2913
//   2025/04/04 21:54:08 1056533828 3ef23365 [INFO Client 12032] : Kiwi (Huntress) is now level 3
// Reading this file is how other well-known tools follow the game; it's never written to.

export interface Area { name: string; act: number; level: number; town?: boolean; waypoint?: boolean; boss?: boolean; next?: string[] }
export interface AreaData { source: string; areas: Record<string, Area> }

export type LogEvent =
  | { kind: 'area'; at: number; id: string; level: number; seed?: number }
  | { kind: 'level'; at: number; name: string; className: string; level: number };

const TIME = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) /;
const AREA = /Generating level (\d+) area "([^"]+)"(?: with seed (\d+))?/;
const LEVEL = /\] : (.+) \(([^)]+)\) is now level (\d+)\s*$/;

/** One line of the log, or undefined if it's about something else. Times are the computer's local time. */
export function readLogLine(line: string): LogEvent | undefined {
  const t = TIME.exec(line);
  if (!t) return undefined;
  const at = new Date(+t[1], +t[2] - 1, +t[3], +t[4], +t[5], +t[6]).getTime();
  const area = AREA.exec(line);
  if (area) return { kind: 'area', at, id: area[2], level: Number(area[1]), ...(area[3] && { seed: Number(area[3]) }) };
  const level = LEVEL.exec(line);
  if (level) return { kind: 'level', at, name: level[1], className: level[2], level: Number(level[3]) };
  return undefined;
}

export interface Visit { id: string; at: number }
export interface Run {
  /** When the run started, in milliseconds. */
  start: number;
  /** When each act was first entered, after the first. */
  splits: { act: number; at: number }[];
  /** When the last act was finished, if it has been. */
  end?: number;
}
/** One map, from entering it until the next map. Coming back to the same map (same seed) is the same run. */
export interface MapRun { id: string; level: number; seed?: number; at: number }
export interface Leveling {
  area?: { id: string; level: number; at: number };
  character?: { name: string; className: string; level: number };
  /** Newest first. */
  recent: Visit[];
  run?: Run;
  /** Campaign areas this run has been to, with when it first did. */
  visited?: Record<string, number>;
  /** Maps run, newest last. */
  maps?: MapRun[];
}

export const emptyLeveling = (): Leveling => ({ recent: [], visited: {}, maps: [] });

/** The first area of the campaign. Entering it at level 1 starts a run. */
export const FIRST_AREA = 'G1_1';
const isCampaign = (area?: Area) => !!area && area.act >= 1 && area.act < 10;
/** Hideouts and maps aren't part of a run. */
export const isHideout = (id: string) => /^Hideout/.test(id);
/** An endgame map, rather than a town, hideout or the campaign. */
export const isMap = (id: string, data: AreaData) => !isHideout(id) && !data.areas[id]?.town
  && (/^Map/.test(id) || data.areas[id]?.act === 10);

/** Applies some new lines of the log. */
export function applyLog(state: Leveling, events: LogEvent[], data: AreaData): Leveling {
  let next: Leveling = { ...state, recent: [...state.recent], visited: { ...state.visited }, maps: [...(state.maps ?? [])] };
  for (const e of events) {
    if (e.kind === 'level') {
      next.character = { name: e.name, className: e.className, level: e.level };
      continue;
    }
    next.area = { id: e.id, level: e.level, at: e.at };
    if (next.recent[0]?.id !== e.id) next.recent = [{ id: e.id, at: e.at }, ...next.recent].slice(0, 12);
    const area = data.areas[e.id];
    if (isMap(e.id, data)) {
      // A map is one instance: its area and seed. Coming back to it, or reading the line again, isn't a new map.
      const same = e.seed !== undefined && next.maps!.slice(-20).some((m) => m.id === e.id && m.seed === e.seed);
      if (!same) next.maps = [...next.maps!, { id: e.id, level: e.level, seed: e.seed, at: e.at }].slice(-300);
      continue;
    }
    // A new character's first step into the campaign starts the clock, and a new checklist.
    if (e.id === FIRST_AREA && (!next.run || (next.character?.level ?? 1) <= 2)) {
      next = { ...next, run: { start: e.at, splits: [] }, visited: { [e.id]: e.at } };
      continue;
    }
    if (isCampaign(area) && !next.visited![e.id]) next.visited![e.id] = e.at;
    const run = next.run;
    if (!run || run.end || !isCampaign(area)) continue;
    const reached = Math.max(1, ...run.splits.map((s) => s.act));
    if (area!.act > reached) next.run = { ...run, splits: [...run.splits, { act: area!.act, at: e.at }] };
  }
  return next;
}

/** The areas this one leads to, with their names, leaving out side areas the data has no name for. */
export function nextAreas(id: string, data: AreaData): { id: string; area: Area }[] {
  const here = data.areas[id];
  return (here?.next ?? []).flatMap((n) => (data.areas[n] && !/Expedition|SubArea/.test(n) ? [{ id: n, area: data.areas[n] }] : []));
}

/** A name for an area the data doesn't know, such as a map from a newer patch. */
export function areaName(id: string, data: AreaData): string {
  return data.areas[id]?.name ?? (isHideout(id) ? 'Hideout' : /^Map/.test(id) ? id.replace(/^Map/, '').replace(/_NoBoss$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') : id);
}

/** 1:02:03 or 4:05 */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return parts[0] ? `${parts[0]}:${String(parts[1]).padStart(2, '0')}:${String(parts[2]).padStart(2, '0')}` : `${parts[1]}:${String(parts[2]).padStart(2, '0')}`;
}

/** Where Client.txt can be, standalone first. `steamLibraries` come from Steam's libraryfolders.vdf. */
export function logCandidates(steamLibraries: string[]): string[] {
  const tail = ['logs', 'Client.txt'];
  return [
    ['C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2', ...tail],
    ...steamLibraries.map((lib) => [lib, 'steamapps', 'common', 'Path of Exile 2', ...tail]),
  ].map((parts) => parts.join('\\'));
}

/** The library folders in Steam's libraryfolders.vdf. */
export function steamLibraries(vdf: string): string[] {
  return [...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'));
}

/** Maps with less than this between them are one session. */
const SESSION_GAP = 30 * 60 * 1000;

/** Something price-checked: when, and what the whole stack is worth in Exalted Orbs. */
export interface Loot { at: number; value: number }

/**
 * The latest mapping session: how many maps, how fast, and each map's time. With `loot`, also what was price-checked
 * during it: each item counts for the map it was checked in, or the hideout trip after it (until the next map).
 */
export function mappingSession(maps: MapRun[] = [], now: number, loot: Loot[] = []) {
  if (!maps.length) return undefined;
  let first = maps.length - 1;
  while (first > 0 && maps[first].at - maps[first - 1].at < SESSION_GAP) first--;
  const runs = maps.slice(first);
  const last = runs.at(-1)!;
  const active = now - last.at < SESSION_GAP;
  // Each map lasts until the next one starts. The last one is still going if the session is.
  const took = runs.map((m, i) => (runs[i + 1] ? runs[i + 1].at - m.at : active ? now - m.at : undefined));
  const finished = took.slice(0, -1) as number[];
  const average = finished.length ? finished.reduce((a, b) => a + b, 0) / finished.length : undefined;
  const span = (active ? now : last.at + (average ?? 0)) - runs[0].at;
  // The last map's loot ends with the session: now, or the 30-minute gap that ended it.
  const ends = runs.map((m, i) => runs[i + 1]?.at ?? (active ? Infinity : m.at + SESSION_GAP));
  const worth = runs.map((m, i) => loot.filter((l) => l.at >= m.at && l.at < ends[i]).reduce((sum, l) => sum + l.value, 0));
  const total = worth.reduce((a, b) => a + b, 0);
  return {
    start: runs[0].at, active, count: runs.length, average,
    perHour: span > 60_000 ? (runs.length / span) * 3_600_000 : undefined,
    /** Loot value in Exalted Orbs, in all and an hour. */
    loot: total, lootPerHour: span > 60_000 ? (total / span) * 3_600_000 : undefined,
    runs: runs.map((m, i) => ({ ...m, took: took[i], loot: worth[i] })).reverse(),
  };
}

/** Every campaign area in an act, in the order the data lists them. */
export function actAreas(act: number, data: AreaData): { id: string; area: Area }[] {
  return Object.entries(data.areas)
    .filter(([id, a]) => a.act === act && !a.town && /^G\d/.test(id) && !/WorldMap|_ship$/.test(id))
    .map(([id, area]) => ({ id, area }));
}
