import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  actAreas, applyLog, areaName, clock, emptyLeveling, logCandidates, mappingSession, nextAreas, readLogLine, steamLibraries, type AreaData, type LogEvent,
} from '../src/shared/client-log.ts';

const data = JSON.parse(fs.readFileSync('static/areas.json', 'utf8')) as AreaData;
const at = (time: string) => new Date(`2026-12-11T${time}`).getTime();
const area = (time: string, id: string, level = 1): LogEvent => ({ kind: 'area', at: at(time), id, level });

test('reads area and level lines from both kinds of log line', () => {
  // Real lines from a PoE 2 Client.txt. Older lines don't have the two numbers after the time.
  assert.deepEqual(readLogLine('2025/02/01 21:24:20 [DEBUG Client 8316] Generating level 60 area "HideoutCanal" with seed 1'),
    { kind: 'area', at: new Date(2025, 1, 1, 21, 24, 20).getTime(), id: 'HideoutCanal', level: 60, seed: 1 });
  assert.deepEqual(readLogLine('2026/06/07 17:42:21 1226542984 2caa233f [DEBUG Client 36884] Generating level 73 area "MapSinkhole" with seed 348342956'),
    { kind: 'area', at: new Date(2026, 5, 7, 17, 42, 21).getTime(), id: 'MapSinkhole', level: 73, seed: 348342956 });
  assert.deepEqual(readLogLine('2025/04/04 21:47:06 1056111625 3ef23365 [INFO Client 12032] : HuntingForTheCleet (Huntress) is now level 2'),
    { kind: 'level', at: new Date(2025, 3, 4, 21, 47, 6).getTime(), name: 'HuntingForTheCleet', className: 'Huntress', level: 2 });
  for (const line of ['', 'hello', '2025/02/01 21:23:54 [DEBUG Client 8316] [SCENE] Height Map Texture: 525 x 3000',
    '2025/02/01 21:23:54 [INFO Client 8316] @From Someone: Hi, is now level 99']) {
    assert.equal(readLogLine(line), undefined, line);
  }
});

test('knows the campaign areas, and where each one leads', () => {
  assert.equal(data.areas.G1_1.name, 'The Riverbank');
  assert.deepEqual([data.areas.G1_town.town, data.areas.G1_town.act], [true, 1]);
  assert.deepEqual(nextAreas('G1_town', data).map((a) => a.id), ['G1_1', 'G1_2', 'G2_1']);
  assert.ok(!nextAreas('G1_4', data).some((a) => /Expedition/.test(a.id)));
  assert.equal(areaName('HideoutCanal', data), 'Canal Hideout');
  assert.equal(areaName('HideoutSomethingNew', data), 'Hideout');
  assert.equal(areaName('MapBloomingFieldNew_NoBoss', data), 'Blooming Field New');
});

test('a run starts in the first area, and each new act is a split', () => {
  let s = applyLog(emptyLeveling(), [area('20:00:00', 'G1_1'), area('20:05:00', 'G1_town', 15)], data);
  assert.equal(s.run?.start, at('20:00:00'));
  s = applyLog(s, [{ kind: 'level', at: at('20:06:00'), name: 'Kiwi', className: 'Huntress', level: 9 }], data);
  s = applyLog(s, [area('20:40:00', 'G2_1', 16), area('20:50:00', 'G2_town', 20), area('21:00:00', 'G1_town', 15),
    area('21:01:00', 'G2_town', 20), area('21:30:00', 'HideoutCanal', 60), area('21:40:00', 'G3_1', 33)], data);
  assert.deepEqual(s.run?.splits, [{ act: 2, at: at('20:40:00') }, { act: 3, at: at('21:40:00') }]);
  assert.deepEqual(s.character, { name: 'Kiwi', className: 'Huntress', level: 9 });
  assert.equal(s.area?.id, 'G3_1');
  assert.deepEqual(s.recent.slice(0, 3).map((v) => v.id), ['G3_1', 'HideoutCanal', 'G2_town']);
  // Going back to the Riverbank on a levelled character doesn't restart the run.
  s = applyLog(s, [{ kind: 'level', at: at('21:50:00'), name: 'Kiwi', className: 'Huntress', level: 30 }, area('21:51:00', 'G1_1')], data);
  assert.equal(s.run?.start, at('20:00:00'));
  // A new character does.
  s = applyLog(s, [{ kind: 'level', at: at('22:00:00'), name: 'Pear', className: 'Shadow', level: 2 }, area('22:01:00', 'G1_1')], data);
  assert.deepEqual(s.run, { start: at('22:01:00'), splits: [] });
});

test('clock times', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65_000), '1:05');
  assert.equal(clock(3_723_000), '1:02:03');
});

test('finds the log in the standalone install or any Steam library', () => {
  const vdf = '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"E:\\\\Steam"\n\t}\n}';
  assert.deepEqual(steamLibraries(vdf), ['C:\\Program Files (x86)\\Steam', 'E:\\Steam']);
  assert.deepEqual(logCandidates(['E:\\Steam']), [
    'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
    'E:\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  ]);
});

test('counts map runs: the same map and seed after a hideout trip is one run', () => {
  const map = (time: string, id: string, seed: number, level = 79): LogEvent => ({ kind: 'area', at: at(time), id, level, seed });
  let s = applyLog(emptyLeveling(), [map('20:00:00', 'MapSinkhole', 1), area('20:04:00', 'HideoutCanal', 65), map('20:05:00', 'MapSinkhole', 1),
    area('20:06:00', 'HideoutCanal', 65), map('20:07:00', 'MapBloomingField', 2), map('20:12:00', 'MapSinkhole', 3)], data);
  assert.deepEqual(s.maps?.map((m) => [m.id, m.seed]), [['MapSinkhole', 1], ['MapBloomingField', 2], ['MapSinkhole', 3]]);
  // Maps don't count as campaign areas.
  assert.equal(s.visited?.MapSinkhole, undefined);
  const session = mappingSession(s.maps, at('20:15:00'))!;
  assert.deepEqual([session.count, session.active, session.average], [3, true, 6 * 60_000]); // 7 and 5 minutes
  assert.equal(Math.round(session.perHour!), 12); // 3 maps in 15 minutes
  assert.deepEqual(session.runs.map((r) => r.took), [3 * 60_000, 5 * 60_000, 7 * 60_000]);
  // A long break starts a new session.
  s = applyLog(s, [map('23:00:00', 'MapSinkhole', 9)], data);
  assert.equal(mappingSession(s.maps, at('23:01:00'))!.count, 1);
  assert.equal(mappingSession([], at('23:01:00')), undefined);
});

test('loot counts for the map it was price-checked in, or the hideout trip after it', () => {
  const map = (time: string, seed: number) => ({ id: 'MapSinkhole', level: 79, seed, at: at(time) });
  const maps = [map('20:00:00', 1), map('20:10:00', 2), map('20:20:00', 3)];
  const loot = [
    { at: at('19:59:00'), value: 1000 }, // before the session: not counted
    { at: at('20:03:00'), value: 50 }, { at: at('20:09:59'), value: 30 }, // map 1, the second in the hideout after it
    { at: at('20:25:00'), value: 100 }, // map 3, still going
  ];
  const session = mappingSession(maps, at('20:30:00'), loot)!;
  assert.deepEqual(session.runs.map((r) => r.loot), [100, 0, 80]); // newest first
  assert.equal(session.loot, 180);
  assert.equal(Math.round(session.lootPerHour!), 360); // 180 ex in half an hour
  // Once the session is over, the last map's loot stops at the 30-minute gap.
  const later = mappingSession(maps, at('23:00:00'), [...loot, { at: at('20:49:00'), value: 7 }, { at: at('20:51:00'), value: 9 }])!;
  assert.equal(later.active, false);
  assert.equal(later.runs[0].loot, 107);
  // Without loot, everything is 0.
  assert.equal(mappingSession(maps, at('20:30:00'))!.loot, 0);
});

test('the act checklist knows which areas this character has been to', () => {
  let s = applyLog(emptyLeveling(), [area('20:00:00', 'G1_1'), area('20:05:00', 'G1_town', 15), area('20:10:00', 'G1_2', 2)], data);
  assert.deepEqual(Object.keys(s.visited!).sort(), ['G1_1', 'G1_2', 'G1_town']);
  const act1 = actAreas(1, data);
  assert.equal(act1[0].area.name, 'The Riverbank');
  assert.ok(act1.every((a) => !a.area.town));
  assert.ok(act1.some((a) => a.area.name === 'Ogham Manor'));
  // A new character starts a new checklist.
  s = applyLog(s, [{ kind: 'level', at: at('21:00:00'), name: 'Pear', className: 'Shadow', level: 1 }, area('21:01:00', 'G1_1')], data);
  assert.deepEqual(Object.keys(s.visited!), ['G1_1']);
});

test('reading the same map line twice counts it once', () => {
  const map: LogEvent = { kind: 'area', at: at('20:00:00'), id: 'MapSinkhole', level: 79, seed: 5 };
  const s = applyLog(applyLog(emptyLeveling(), [map], data), [map, { ...map, at: at('20:09:00') }], data);
  assert.equal(s.maps?.length, 1);
});
