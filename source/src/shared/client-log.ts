// Reads Path of Exile 2's log file (logs/Client.txt) for the leveling companion. PoE writes a line each time it
// builds an area, and each time a character levels up:
//   2025/04/04 21:47:06 1056111625 3ef23365 [DEBUG Client 12032] Generating level 4 area "G1_4" with seed 2913
//   2025/04/04 21:54:08 1056533828 3ef23365 [INFO Client 12032] : Kiwi (Huntress) is now level 3
// Reading this file is how other well-known tools follow the game; it's never written to.

export interface Area { name: string; act: number; level: number; town?: boolean; waypoint?: boolean; boss?: boolean; next?: string[] }
export interface AreaData { source: string; areas: Record<string, Area> }

export type LogEvent =
  | { kind: 'area'; at: number; id: string; level: number }
  | { kind: 'level'; at: number; name: string; className: string; level: number };

const TIME = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) /;
const AREA = /Generating level (\d+) area "([^"]+)"/;
const LEVEL = /\] : (.+) \(([^)]+)\) is now level (\d+)\s*$/;

/** One line of the log, or undefined if it's about something else. Times are the computer's local time. */
export function readLogLine(line: string): LogEvent | undefined {
  const t = TIME.exec(line);
  if (!t) return undefined;
  const at = new Date(+t[1], +t[2] - 1, +t[3], +t[4], +t[5], +t[6]).getTime();
  const area = AREA.exec(line);
  if (area) return { kind: 'area', at, id: area[2], level: Number(area[1]) };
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
export interface Leveling {
  area?: { id: string; level: number; at: number };
  character?: { name: string; className: string; level: number };
  /** Newest first. */
  recent: Visit[];
  run?: Run;
}

export const emptyLeveling = (): Leveling => ({ recent: [] });

/** The first area of the campaign. Entering it at level 1 starts a run. */
export const FIRST_AREA = 'G1_1';
const isCampaign = (area?: Area) => !!area && area.act >= 1 && area.act < 10;
/** Hideouts and maps aren't part of a run. */
export const isHideout = (id: string) => /^Hideout/.test(id);

/** Applies some new lines of the log. */
export function applyLog(state: Leveling, events: LogEvent[], data: AreaData): Leveling {
  let next: Leveling = { ...state, recent: [...state.recent] };
  for (const e of events) {
    if (e.kind === 'level') {
      next.character = { name: e.name, className: e.className, level: e.level };
      continue;
    }
    next.area = { id: e.id, level: e.level, at: e.at };
    if (next.recent[0]?.id !== e.id) next.recent = [{ id: e.id, at: e.at }, ...next.recent].slice(0, 12);
    const area = data.areas[e.id];
    // A new character's first step into the campaign starts the clock.
    if (e.id === FIRST_AREA && (!next.run || (next.character?.level ?? 1) <= 2)) {
      next = { ...next, run: { start: e.at, splits: [] } };
      continue;
    }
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
