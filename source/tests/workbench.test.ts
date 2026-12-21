import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  affixRefs, bestTier, deltas, findTier, freshness, gain, openAffixes, probes, rankUpgrades, rollLine, type ItemMods,
} from '../src/shared/workbench.ts';

// Gloves as PoB's "mods" request answers for them (trimmed): two prefixes and a suffix, at item level 20.
const gloves = (): ItemMods => ({
  slot: 'Gloves',
  item: { name: 'Sorrow Vise, Gauze Wraps', base: 'Gauze Wraps', rarity: 'RARE', ilvl: 20, limit: 3 },
  mods: [
    { id: 'AddedPhysicalDamage2', kind: 'explicit', type: 'Prefix', lines: ['Adds 2 to 5 Physical Damage to Attacks'], editable: true, roll: 0.25, tier: 3, family: 'phys' },
    { id: 'LifeGainedFromEnemyDeath1', kind: 'explicit', type: 'Suffix', lines: ['Gain 5 Life per enemy killed'], editable: true, tier: 1, family: 'onkill' },
    { id: 'AddedColdDamage1', kind: 'fractured', type: 'Prefix', lines: ['Adds 1 to 3 Cold damage to Attacks'], editable: true, roll: 1, tier: 2, family: 'cold' },
  ],
  other: [],
  families: [
    { key: 'phys', type: 'Prefix', group: 'PhysicalDamage', onItem: true, tiers: [
      { id: 'AddedPhysicalDamage4', level: 33, lines: ['Adds (4-6) to (7-10) Physical Damage to Attacks'] },
      { id: 'AddedPhysicalDamage3', level: 16, lines: ['Adds (3-4) to (5-8) Physical Damage to Attacks'] },
      { id: 'AddedPhysicalDamage2', level: 8, lines: ['Adds (2-3) to (4-6) Physical Damage to Attacks'] },
    ] },
    { key: 'onkill', type: 'Suffix', group: 'LifeGainedFromEnemyDeath', onItem: true, tiers: [
      { id: 'LifeGainedFromEnemyDeath1', level: 1, lines: ['Gain 5 Life per enemy killed'] },
    ] },
    { key: 'cold', type: 'Prefix', group: 'ColdDamage', onItem: true, tiers: [
      { id: 'AddedColdDamage2', level: 8, lines: ['Adds (3-4) to (5-8) Cold damage to Attacks'] },
      { id: 'AddedColdDamage1', level: 1, lines: ['Adds 1 to (2-3) Cold damage to Attacks'] },
    ] },
    { key: 'life', type: 'Prefix', group: 'IncreasedLife', tiers: [
      { id: 'IncreasedLife3', level: 25, lines: ['+(40-59) to maximum Life'] },
      { id: 'IncreasedLife2', level: 6, lines: ['+(20-39) to maximum Life'] },
    ] },
    { key: 'fire', type: 'Suffix', group: 'FireResistance', tiers: [
      { id: 'FireResist2', level: 12, lines: ['+(11-15)% to Fire Resistance'] },
    ] },
  ],
});

test('affixRefs takes the mods PoB can change, fractured first', () => {
  const item = { mods: { implicit: [{ id: 'RingImplicit1' }], explicit: [{ id: 'IncreasedLife2' }, { id: 'bad id!' }], fractured: [{ id: 'FireResist1' }] } };
  assert.deepEqual(affixRefs(item), [{ id: 'FireResist1', kind: 'fractured' }, { id: 'IncreasedLife2', kind: 'explicit' }]);
  assert.deepEqual(affixRefs({}), []);
});

test('rollLine puts a roll into each range', () => {
  assert.equal(rollLine('Adds (5-7) to (9-13) Physical Damage to Attacks', 0.5), 'Adds 6 to 11 Physical Damage to Attacks');
  assert.equal(rollLine('+(85-99) to maximum Life', 1), '+99 to maximum Life');
  assert.equal(rollLine('(2.1-3.5) Life Regeneration per second', 0), '2.1 Life Regeneration per second');
  assert.equal(rollLine('Adds 1 to (2-3) Cold damage', 0), 'Adds 1 to 2 Cold damage');
});

test('tiers: best first, capped by item level', () => {
  const m = gloves();
  const phys = m.families[0];
  assert.equal(bestTier(phys)?.id, 'AddedPhysicalDamage4');
  assert.equal(bestTier(phys, 20)?.id, 'AddedPhysicalDamage3');
  assert.equal(bestTier(phys, 1), undefined);
  assert.deepEqual(findTier(m, 'AddedPhysicalDamage3')?.tier, 2);
});

test('openAffixes counts room left, with changes', () => {
  const m = gloves();
  assert.deepEqual(openAffixes(m), { Prefix: 1, Suffix: 2 });
  assert.deepEqual(openAffixes(m, { remove: [0] }), { Prefix: 2, Suffix: 2 });
  assert.deepEqual(openAffixes(m, { add: [{ id: 'IncreasedLife2', roll: 0.5 }, { id: 'FireResist2', roll: 0.5 }] }), { Prefix: 0, Suffix: 1 });
});

test('probes: worth, highest roll, best tier and open affixes', () => {
  const list = probes(gloves(), 20);
  const kinds = list.map((p) => `${p.kind}:${p.mod ?? p.tier?.id}`);
  assert.deepEqual(kinds, [
    'worth:0', 'max:0', 'tier:0', // phys: rolled 25%, T3 where T2 can roll at item level 20
    'worth:1', // on-kill life: fixed value, only tier
    'worth:2', // cold: fractured, so it can't change
    'add:IncreasedLife2', // T1 needs item level 25
    'add:FireResist2',
  ]);
  const tier = list.find((p) => p.kind === 'tier' && p.mod === 0)!;
  assert.deepEqual(tier.edit, { set: [{ i: 0, id: 'AddedPhysicalDamage3', roll: 0.5 }] });
  assert.equal(tier.label, 'T3 → T2: Adds (3-4) to (5-8) Physical Damage to Attacks');
  // Without a level cap, the best tier of all.
  assert.ok(probes(gloves()).some((p) => p.kind === 'add' && p.tier?.id === 'IncreasedLife3'));
});

test('deltas: DPS and effective health first, with percentages', () => {
  const list = deltas(
    { Damage: 200, TotalEHP: 1000, Life: 500, FireResist: 60, EffectiveMovementSpeedMod: 1.1, Armour: 84 },
    { Damage: 210, TotalEHP: 1000, Life: 539, FireResist: 75, EffectiveMovementSpeedMod: 1.2, Armour: 84 },
  );
  assert.deepEqual(list.map((d) => d.text), ['+10 DPS (+5.0%)', '+39 Life', '+15% fire resistance, to 75%', '+10% movement speed']);
  assert.deepEqual(deltas({ Damage: 2.43 }, { Damage: 2.6 }).map((d) => d.text), ['+0.17 DPS (+7.0%)']);
  assert.deepEqual(deltas({ Life: 100 }, { Life: 100 }), []);
});

test('rankUpgrades sorts what helps, leaving out what each mod is worth', () => {
  const m = gloves();
  const list = probes(m, 20);
  const results = list.map((p) => (p.kind === 'add' && p.tier?.id === 'IncreasedLife2' ? { Damage: 100, TotalEHP: 1100 }
    : p.kind === 'tier' && p.mod === 0 ? { Damage: 120, TotalEHP: 1000 } : p.kind === 'worth' ? { Damage: 50, TotalEHP: 900 } : { Damage: 100, TotalEHP: 1000 }));
  const rows = [{ slot: 'Gloves', probes: list, tried: { before: { Damage: 100, TotalEHP: 1000 }, results } }];
  const byDamage = rankUpgrades(rows, 'damage');
  assert.deepEqual(byDamage.map((u) => [u.probe.kind, Math.round(u.damage)]), [['tier', 20]]);
  const byEhp = rankUpgrades(rows, 'ehp');
  assert.deepEqual(byEhp.map((u) => [u.probe.kind, Math.round(u.ehp)]), [['add', 10]]);
  assert.deepEqual(gain({ Damage: 0 }, { Damage: 5 }), { damage: 0, ehp: 0 });
});

test('freshness: the character in game against the imported one', () => {
  const playing = { name: 'Rook', className: 'Deadeye', level: 54 };
  assert.deepEqual(freshness({ name: 'Kiwi', level: 15 }, playing), { kind: 'other', playing });
  assert.deepEqual(freshness({ name: 'Rook', level: 48 }, playing), { kind: 'behind', playing, levels: 6 });
  assert.deepEqual(freshness({ name: 'Rook', level: 54 }, playing), { kind: 'current' });
  assert.deepEqual(freshness(undefined, playing), { kind: 'other', playing });
  assert.deepEqual(freshness({ name: 'x' }), { kind: 'unknown' });
});
