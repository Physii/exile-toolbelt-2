import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildName, codeBytes, compareRows, difference, ninjaBuildsUrl, readBuildInput, summaryOf, supportsOf, type BuildSummary } from '../src/shared/builds.ts';
import type { PobSkill } from '../src/shared/character.ts';

const skill = (name: string, dps: number, supports: string[] = []): PobSkill => ({
  group: 1, part: 1, name, label: name, attack: true, spell: false, minion: false, dps,
  gems: [{ name, support: false }, ...supports.map((s) => ({ name: s, support: true }))],
});

test('reads a pasted code or a link to one', () => {
  const xml = `<?xml version="1.0"?><PathOfBuilding2>${Array.from({ length: 60 }, (_, i) => `<Node id="${(i * 7919) % 104729}"/>`).join('')}</PathOfBuilding2>`;
  const code = zlib.deflateSync(xml).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const read = readBuildInput(`  ${code}\n`);
  assert.ok('code' in read);
  assert.equal(zlib.inflateSync(codeBytes((read as { code: string }).code)).toString(), xml);

  assert.deepEqual(readBuildInput('https://pobb.in/AbC-12_x'), { url: 'https://pobb.in/pob/AbC-12_x', site: 'pobb.in' });
  assert.deepEqual(readBuildInput('https://pob.codes/b/1Z9BxzivEci?ref=x'), { url: 'https://api.pob.codes/1Z9BxzivEci/raw', site: 'pob.codes' });
  assert.deepEqual(readBuildInput('https://maxroll.gg/poe2/pob/abc123'), { url: 'https://maxroll.gg/poe2/api/pob/abc123', site: 'Maxroll' });
  assert.deepEqual(readBuildInput('https://pastebin.com/raw/Xy12'), { url: 'https://pastebin.com/raw/Xy12', site: 'Pastebin' });

  // poe.ninja asks other apps not to use its build endpoints: say how to copy the code instead.
  assert.match((readBuildInput('https://poe.ninja/poe2/pob/abc') as { error: string }).error, /copy the code/);
  assert.ok('error' in readBuildInput('https://example.com/pob/abc'));
  assert.ok('error' in readBuildInput('hello'));
  assert.ok('error' in readBuildInput(''));
});

test('a build next to yours', () => {
  const you: BuildSummary = {
    class: 'Ranger', ascendancy: 'Deadeye', level: 88, uniques: ['Lavianga\'s Spirits', 'Widowhail'], keystones: [],
    stats: { Life: 2000, EnergyShield: 0, TotalEHP: 9000, FireResist: 75, ColdResist: 75, LightningResist: 60, ChaosResist: 10, EffectiveMovementSpeedMod: 1.3 },
    skills: [skill('Lightning Arrow', 50_000, ['Fork'])],
  };
  const them: BuildSummary = {
    class: 'Ranger', ascendancy: 'Deadeye', level: 95, uniques: ['Widowhail', 'Headhunter'], keystones: ['Iron Reflexes'],
    stats: { Life: 3000, EnergyShield: 0, TotalEHP: 20_000, FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 30, EffectiveMovementSpeedMod: 1.3 },
    skills: [skill('Bow Shot', 1000), skill('Ice Shot', 400_000, ['Fork', 'Ice Bite II'])],
  };
  const rows = compareRows(you, them);
  const row = (label: RegExp) => rows.find((r) => label.test(r.label))!;
  assert.equal(row(/^DPS/).label, 'DPS (Lightning Arrow / Ice Shot)');
  assert.equal(row(/^DPS/).them, 400_000);
  assert.equal(row(/^Life/).ahead, 'them');
  assert.equal(row(/^Fire res/).ahead, undefined);
  assert.equal(row(/^Movement/).you, 130);
  assert.equal(rows.find((r) => r.label === 'Energy shield'), undefined); // neither has any

  // Their skill can be chosen.
  assert.equal(compareRows(you, them, undefined, 'Bow Shot').find((r) => /^DPS/.test(r.label))!.them, 1000);

  assert.deepEqual(difference(you.uniques, them.uniques), { onlyYou: ["Lavianga's Spirits"], onlyThem: ['Headhunter'], both: ['Widowhail'] });
  assert.deepEqual(supportsOf(them.skills[1]), ['Fork', 'Ice Bite II']);
  assert.equal(buildName(them), 'Ice Shot Deadeye');
});

test("PoB's result as a summary", () => {
  const s = summaryOf({ character: { name: '', class: 'Ranger', ascendancy: 'None', level: 12 }, stats: { Life: 300 }, skills: [skill('Bow Shot', 10), skill('Bow Shot', 5)], uniques: ['Widowhail'] });
  assert.equal(s.ascendancy, undefined);
  assert.equal(s.skills.length, 1);
  assert.deepEqual(s.uniques, ['Widowhail']);
  assert.equal(buildName(s), 'Bow Shot Ranger');
});

test("poe.ninja's builds page for a class and skill", () => {
  assert.equal(ninjaBuildsUrl('Runes of Aldur', 'Deadeye', 'Ice Shot'), 'https://poe.ninja/poe2/builds/runesofaldur?class=Deadeye&skills=Ice+Shot');
  assert.equal(ninjaBuildsUrl(undefined), 'https://poe.ninja/poe2/builds');
});
