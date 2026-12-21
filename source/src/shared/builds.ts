// Comparing your character with someone else's build: a Path of Building code, or a link to one on a site Path of
// Building itself imports from. Pure, so it can be tested; src/main/builds.ts fetches, unpacks and runs PoB.
import { damageOf, mainSkill, skillList, type CharacterSheet, type PobResult, type PobSkill } from './character.ts';

/**
 * The sites Path of Building's own "Import from website" reads (its Modules/BuildSiteTools.lua), and where each keeps
 * the code. Not poe.ninja: it asks other apps not to use its build endpoints, so a poe.ninja build is copied as a code.
 */
export const BUILD_SITES: { label: string; match: RegExp; raw: (id: string) => string }[] = [
  { label: 'pobb.in', match: /^https?:\/\/pobb\.in\/([\w-]+)\/?(?:raw)?(?:[?#].*)?$/i, raw: (id) => `https://pobb.in/pob/${id}` },
  { label: 'pob.codes', match: /^https?:\/\/pob\.codes\/b\/([\w-]+)\/?(?:[?#].*)?$/i, raw: (id) => `https://api.pob.codes/${id}/raw` },
  { label: 'Maxroll', match: /^https?:\/\/maxroll\.gg\/poe2\/pob\/([\w-]+)\/?(?:[?#].*)?$/i, raw: (id) => `https://maxroll.gg/poe2/api/pob/${id}` },
  { label: 'poe2db', match: /^https?:\/\/poe2db\.tw\/pob\/([\w-]+)\/?(?:[?#].*)?$/i, raw: (id) => `https://poe2db.tw/pob/${id}/raw` },
  { label: 'Pastebin', match: /^https?:\/\/pastebin\.com\/(?:raw\/)?(\w+)\/?(?:[?#].*)?$/i, raw: (id) => `https://pastebin.com/raw/${id}` },
  { label: 'Rentry', match: /^https?:\/\/rentry\.co\/(\w+)\/?(?:[?#].*)?$/i, raw: (id) => `https://rentry.co/paste/${id}/raw` },
];

/** The hosts Toolbelt fetches builds from, and nothing else. */
export const BUILD_HOSTS = ['pobb.in', 'api.pob.codes', 'maxroll.gg', 'poe2db.tw', 'pastebin.com', 'rentry.co'];

/** A code is base64 (with - and _), around 2 KB to 100 KB. */
const CODE = /^[A-Za-z0-9+/_=-]{200,400000}$/;

export type BuildInput = { code: string; site?: undefined } | { url: string; site: string } | { error: string };

/** What was pasted: a build code, or a link to one. */
export function readBuildInput(text: string): BuildInput {
  const t = text.trim();
  if (!t) return { error: 'Paste a Path of Building code or a link to one.' };
  if (/^https?:\/\//i.test(t)) {
    if (/poe2?\.ninja/i.test(t)) {
      return { error: "poe.ninja doesn't let other apps load its builds. On the character's page, use its Path of Building button to copy the code, then paste that here." };
    }
    for (const site of BUILD_SITES) {
      const m = site.match.exec(t);
      if (m) return { url: site.raw(m[1]), site: site.label };
    }
    return { error: `Toolbelt can read builds from ${BUILD_SITES.map((s) => s.label).join(', ')}, or a Path of Building code.` };
  }
  const code = t.replace(/\s+/g, '');
  if (!CODE.test(code)) return { error: "That isn't a Path of Building code. In Path of Building it's Import/Export Build, then Generate and Copy." };
  return { code };
}

/** A build code is zlib-packed XML in URL-safe base64. */
export const codeBytes = (code: string) => Buffer.from(code.trim().replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** What Toolbelt keeps of a build: PoB's numbers, not the build itself. */
export interface BuildSummary {
  class?: string; ascendancy?: string; level?: number;
  stats: Record<string, number>;
  /** Each skill once, most damage first (as on the Character tab). */
  skills: PobSkill[];
  uniques: string[];
  keystones: string[];
}

export interface SavedBuild {
  id: string;
  name: string;
  /** Where it came from: the link, or "code". */
  source: string;
  addedAt: number;
  summary: BuildSummary;
}

export interface BuildsState { builds: SavedBuild[]; working?: boolean; problem?: string }

export function summaryOf(result: PobResult & { uniques?: string[] }): BuildSummary {
  const c: NonNullable<PobResult['character']> | Record<string, undefined> = result.character ?? {};
  return {
    class: c.class, ascendancy: c.ascendancy === 'None' ? undefined : c.ascendancy, level: c.level,
    stats: result.stats ?? {}, skills: skillList(result.skills ?? []),
    uniques: result.uniques ?? [], keystones: result.keystones ?? [],
  };
}

/** Your character, the same shape. */
export function summaryOfSheet(sheet: CharacterSheet): BuildSummary {
  const fromGear = sheet.gear.filter((g) => /unique/i.test(g.rarity) && !/2$/.test(g.slot)).map((g) => g.name);
  return {
    class: sheet.character.class, ascendancy: sheet.character.ascendancy, level: sheet.character.level,
    stats: sheet.stats, skills: sheet.skills,
    uniques: [...new Set(sheet.uniques ?? fromGear)].sort(), keystones: sheet.keystones ?? [],
  };
}

/** A name for a build that wasn't given one: its main skill and ascendancy. */
export function buildName(s: BuildSummary): string {
  const main = [...s.skills].sort((x, y) => damageOf(y) - damageOf(x))[0];
  return [main?.name, s.ascendancy ?? s.class].filter(Boolean).join(' ') || 'Build';
}

export interface Row {
  label: string; you?: number; them?: number;
  /** How to show it. */
  unit?: '%' | '';
  /** Which side is ahead, if either. */
  ahead?: 'you' | 'them';
}

/** Numbers side by side. Higher is better for all of them, apart from the missing max res being "lower is worse". */
export function compareRows(you: BuildSummary, them: BuildSummary, yourSkill?: string, theirSkill?: string): Row[] {
  const a = you.stats, b = them.stats;
  const ranked = (skills: PobSkill[]) => skills.filter((s) => damageOf(s) > 0).sort((x, y) => damageOf(y) - damageOf(x));
  const mine = mainSkill(ranked(you.skills), yourSkill);
  const theirs = mainSkill(ranked(them.skills), theirSkill);
  const rows: Row[] = [
    { label: 'Level', you: you.level, them: them.level },
    { label: `DPS${mine || theirs ? ` (${[mine?.name, theirs?.name].filter(Boolean).filter((n, i, all) => all.indexOf(n) === i).join(' / ')})` : ''}`,
      you: mine && damageOf(mine), them: theirs && damageOf(theirs) },
    { label: 'Life', you: a.Life, them: b.Life },
    { label: 'Energy shield', you: a.EnergyShield, them: b.EnergyShield },
    { label: 'Effective health', you: a.TotalEHP, them: b.TotalEHP },
    { label: 'Mana', you: a.Mana, them: b.Mana },
    { label: 'Spirit', you: a.Spirit, them: b.Spirit },
    { label: 'Armour', you: a.Armour, them: b.Armour },
    { label: 'Evasion', you: a.Evasion, them: b.Evasion },
    { label: 'Block chance', you: a.BlockChance, them: b.BlockChance, unit: '%' },
    { label: 'Fire res', you: a.FireResist, them: b.FireResist, unit: '%' },
    { label: 'Cold res', you: a.ColdResist, them: b.ColdResist, unit: '%' },
    { label: 'Lightning res', you: a.LightningResist, them: b.LightningResist, unit: '%' },
    { label: 'Chaos res', you: a.ChaosResist, them: b.ChaosResist, unit: '%' },
    { label: 'Movement speed', you: a.EffectiveMovementSpeedMod && Math.round(a.EffectiveMovementSpeedMod * 100), them: b.EffectiveMovementSpeedMod && Math.round(b.EffectiveMovementSpeedMod * 100), unit: '%' },
  ];
  return rows
    .filter((r) => (r.you ?? 0) !== 0 || (r.them ?? 0) !== 0)
    .map((r) => {
      const x = r.you ?? 0, y = r.them ?? 0;
      // Within 2% is the same.
      const close = Math.abs(x - y) <= Math.max(Math.abs(x), Math.abs(y)) * 0.02;
      return { ...r, ahead: close ? undefined : x > y ? 'you' : 'them' };
    });
}

/** What one side has that the other hasn't. */
export function difference(you: string[], them: string[]) {
  const a = new Set(you), b = new Set(them);
  return { onlyYou: you.filter((x) => !b.has(x)), onlyThem: them.filter((x) => !a.has(x)), both: you.filter((x) => b.has(x)) };
}

/** The supports on a skill. */
export const supportsOf = (s?: PobSkill) => (s?.gems ?? []).filter((g) => g.support).map((g) => g.name);

/** poe.ninja's builds page for this class (and skill), to browse in the browser. */
export function ninjaBuildsUrl(league: string | undefined, ascendancy?: string, skill?: string): string {
  // poe.ninja names a league by its letters and numbers: Runes of Aldur is runesofaldur.
  const slug = (league ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const params = new URLSearchParams();
  if (ascendancy) params.set('class', ascendancy);
  if (skill) params.set('skills', skill);
  const q = params.toString();
  return `https://poe.ninja/poe2/builds${slug ? `/${slug}` : ''}${q ? `?${q}` : ''}`;
}
