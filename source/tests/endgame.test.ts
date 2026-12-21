import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyLog, deathsSince, emptyLeveling, mappingSession, noteProgress, readLogLine, type AreaData, type LogEvent } from '../src/shared/client-log.ts';
import { ascendancyOf, checklist, doneCount, emptyProgress, mapTier, milestone, noteArea } from '../src/shared/endgame.ts';

const data = JSON.parse(fs.readFileSync('static/areas.json', 'utf8')) as AreaData;
const at = (time: string) => new Date(`2026-12-11T${time}`).getTime();
const area = (time: string, id: string, level = 1, seed?: number): LogEvent => ({ kind: 'area', at: at(time), id, level, ...(seed && { seed }) });
const level = (time: string, name: string, className: string, n: number): LogEvent => ({ kind: 'level', at: at(time), name, className, level: n });
const death = (time: string, name: string): LogEvent => ({ kind: 'death', at: at(time), name });

test('reads deaths from the log', () => {
  assert.deepEqual(readLogLine('2026/12/12 20:14:30 146683140 3ef23365 [INFO Client 22036] : Rook has been slain.'),
    { kind: 'death', at: new Date(2026, 11, 12, 20, 14, 30).getTime(), name: 'Rook' });
  // Someone saying it in chat isn't a death.
  assert.equal(readLogLine('2026/12/12 20:14:30 146683140 3ef23365 [INFO Client 22036] #Kiwi: Rook has been slain.'), undefined);
});

test("a session counts only the character's own deaths and levels", () => {
  const s = applyLog(emptyLeveling(), [
    level('19:50:00', 'Rook', 'Deadeye', 80),
    area('20:00:00', 'MapSinkhole', 79, 1), death('20:04:00', 'Rook'), death('20:05:00', 'Kiwi'),
    area('20:10:00', 'MapHive', 80, 2), level('20:12:00', 'Rook', 'Deadeye', 81), death('20:15:00', 'Rook'), death('20:16:00', 'Rook'),
  ], data);
  const session = mappingSession(s.maps, at('20:20:00'), [], { name: 'Rook', deaths: s.deaths, levels: s.levels })!;
  assert.equal(session.deaths, 3);
  assert.deepEqual(session.runs.map((r) => r.deaths), [2, 1]); // newest first
  assert.equal(session.levelsGained, 1);
  assert.equal(session.level, 81);
  assert.equal(deathsSince({ name: 'Rook', deaths: s.deaths }, at('20:10:00')), 2);
  // Without knowing who's playing, no deaths count.
  assert.equal(mappingSession(s.maps, at('20:20:00'), [], { deaths: s.deaths })!.deaths, 0);
});

test('endgame progress: arenas, trials, maps and the ascendancy, for each character', () => {
  const s = applyLog(emptyLeveling(), [
    level('19:00:00', 'Rook', 'Ranger', 40),
    area('19:10:00', 'Sanctum_1_Foyer_1', 22), area('19:20:00', 'Sanctum_2_Foyer_3', 61),
    level('19:30:00', 'Rook', 'Deadeye', 41),
    area('20:00:00', 'G_Endgame_Town', 65), area('20:05:00', 'MapSinkhole', 79, 1), area('20:30:00', 'MapUberBoss_Monolith', 74),
    level('21:00:00', 'Kiwi', 'Witch', 2), area('21:01:00', 'MapHive', 70, 9),
  ], data);
  const rook = s.progress!.Rook;
  assert.deepEqual(Object.keys(rook.seen).sort(), ['G_Endgame_Town', 'MapUberBoss_Monolith', 'Sanctum_1', 'Sanctum_2']);
  assert.equal(rook.highest, 79);
  assert.equal(ascendancyOf(rook), 'Deadeye');
  assert.equal(ascendancyOf(s.progress!.Kiwi), undefined);
  assert.deepEqual(Object.keys(s.progress!.Kiwi.maps), ['MapHive']);

  const groups = checklist(rook, { 'kill:MapUberBoss_Monolith': 1, ascend2: 1 }, data);
  const all = groups.flatMap((g) => g.checks);
  const find = (label: RegExp) => all.find((c) => label.test(c.label))!;
  assert.equal(find(/^Reached the endgame/).auto, true);
  assert.equal(find(/^A tier 15 map/).auto, true);
  assert.equal(find(/^A tier 16/).auto, false);
  assert.equal(find(/^First ascension/).auto, true);
  assert.match(find(/Sekhemas/).label, /floor 2 reached/);
  assert.equal(find(/^Second ascension/).ticked, true);
  const monolith = find(/Burning Monolith/);
  assert.deepEqual([monolith.seen, monolith.ticked], [true, true]);
  assert.match(monolith.detail!, /Arbiter of Ash/);
  const { done, total } = doneCount(groups);
  assert.ok(done >= 6 && done < total);
});

test('milestones and map tiers', () => {
  assert.equal(milestone('Sanctum_3_Foyer_1'), 'Sanctum_3');
  assert.equal(milestone('MapUberBoss_IronCitadel_Quest'), 'MapUberBoss_IronCitadel');
  assert.equal(milestone('MapSinkhole'), undefined);
  assert.equal(mapTier(65), 1);
  assert.equal(mapTier(80), 16);
  // Entering again keeps the first time and the highest level.
  let p = noteArea(emptyProgress(), 'G3_10', 38, 1, false);
  p = noteArea(p, 'G3_10', 60, 2, false);
  assert.deepEqual(p.seen.G3_10, { at: 1, level: 60 });
  assert.equal(noteArea(p, 'G3_10', 40, 3, false), p);
});

test('reading the whole log once follows whoever levels up', () => {
  const { progress, character } = noteProgress({}, undefined, [
    area('18:00:00', 'MapUberBoss_Monolith', 74), level('18:10:00', 'Rook', 'Deadeye', 70), area('18:20:00', 'BreachDomain_01', 79),
  ], data);
  assert.deepEqual(Object.keys(progress[''].seen), ['MapUberBoss_Monolith']);
  assert.deepEqual(Object.keys(progress.Rook.seen), ['BreachDomain_01']);
  assert.equal(character, 'Rook');
});
