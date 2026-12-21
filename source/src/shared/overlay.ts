// The stream overlay's numbers: what an OBS browser source shows (src/overlay, served by src/main/overlay.ts). Pure, so
// it can be tested.
import { mappingSession, type Leveling } from './client-log.ts';
import { damageOf, mainSkill, type CharacterSheet } from './character.ts';
import type { Checked } from './session.ts';

export interface OverlayState {
  name?: string; className?: string; level?: number;
  /** The main skill and its DPS, from the Character tab, when it's the character being played. */
  skill?: string; dps?: number;
  /** This mapping session, while it's going. */
  maps?: number; mapsPerHour?: number;
  loot?: string; lootPerHour?: string;
  deaths?: number;
  /** When the session started, so the page can count up. */
  since?: number;
}

/** What the overlay can show, in the order it shows them. */
export const OVERLAY_STATS = [
  ['level', 'Level'], ['dps', 'DPS'], ['maps', 'Maps'], ['loot', 'Loot'], ['deaths', 'Deaths'], ['time', 'Session'],
] as const;
export type OverlayStat = typeof OVERLAY_STATS[number][0];

export const lootText = (ex: number, divine?: number) => (divine && ex >= divine ? `${(ex / divine).toFixed(ex / divine >= 10 ? 0 : 1)} div` : `${Math.round(ex)} ex`);

export function overlayState(l: Leveling, sheet: CharacterSheet | undefined, chosenSkill: string | undefined, checked: Checked[], now: number): OverlayState {
  const who = l.character;
  const out: OverlayState = { name: who?.name, className: who?.className, level: who?.level };
  if (sheet && (!who || sheet.character.name === who.name)) {
    const main = mainSkill(sheet.skills.filter((s) => damageOf(s) > 0), chosenSkill);
    if (main) Object.assign(out, { skill: main.name, dps: Math.round(damageOf(main)) });
    out.name ??= sheet.character.name;
    out.className ??= sheet.character.ascendancy ?? sheet.character.class;
    out.level ??= sheet.character.level;
  }
  const divine = checked.find((c) => c.divine)?.divine;
  const session = mappingSession(l.maps, now, checked.map((c) => ({ at: c.at, value: c.each * c.stack })), { name: who?.name, deaths: l.deaths, levels: l.levels });
  if (session?.active) {
    Object.assign(out, {
      maps: session.count, mapsPerHour: session.perHour && Math.round(session.perHour * 10) / 10,
      loot: lootText(session.loot, divine), lootPerHour: session.lootPerHour !== undefined ? lootText(session.lootPerHour, divine) : undefined,
      deaths: session.deaths, since: session.start,
    });
  }
  return out;
}

/** The overlay's address with the chosen stats and layout. */
export function overlayUrl(port: number, show: string[], layout: 'row' | 'column'): string {
  const known = OVERLAY_STATS.map(([k]) => k as string);
  const picked = show.filter((s) => known.includes(s));
  return `http://127.0.0.1:${port}/?show=${picked.join(',')}&layout=${layout}`;
}
