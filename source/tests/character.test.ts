import test from 'node:test';
import assert from 'node:assert/strict';
import { gearCaption, mainSkill, makeSheet, plain, readGear, skillList, tips, weaponStats, type PobSkill } from '../src/shared/character.ts';

// A made-up character in the shape GGG's character API sends.
const spear = {
  inventoryId: 'Weapon', x: 0, rarity: 'Rare', name: 'Gloom Edge', typeLine: 'Soaring Spear', baseType: 'Soaring Spear',
  icon: 'https://web.poecdn.com/gen/image/x/Spear.png', ilvl: 80,
  properties: [
    { name: '[Spear]', values: [] },
    { name: '[Physical] Damage', values: [['100-200', 1]] },
    { name: 'Lightning Damage', values: [['10-90', 6]] },
    { name: '[Critical|Critical Hit] Chance', values: [['5.00%', 0]] },
    { name: 'Attacks per Second', values: [['2.00', 1]] },
  ],
  runeMods: ['+10% to [Resistances|Cold Resistance]'],
  explicitMods: ['+120 to [Accuracy|Accuracy Rating]'],
  craftedMods: ['+31% to [Resistances|Lightning Resistance]'],
};
const boots = {
  inventoryId: 'Boots', rarity: 'Magic', name: '', typeLine: 'Swift Treerunner Shoes', baseType: 'Treerunner Shoes',
  properties: [{ name: '[Evasion|Evasion Rating]', values: [['234', 1]] }], explicitMods: ['+50 to maximum Life'],
};
const flask = {
  inventoryId: 'Flask', x: 1, rarity: 'Magic', typeLine: 'Ultimate Mana Flask',
  properties: [{ name: 'Recovers {0} Mana over {1} Seconds', values: [['285', 0], ['3.50', 0]] }],
};
const char = {
  name: 'Kiwi', class: 'Huntress', level: 80, league: 'Standard', equipment: [boots, flask, spear],
  skills: [
    { typeLine: 'Twister', gemSockets: ['W', 'W', 'W'], socketedItems: [{ typeLine: 'Prolonged Duration II' }] },
    { typeLine: 'Herald of Ice', gemSockets: ['W', 'W'], socketedItems: [{}, {}] },
  ],
};
const skill = (name: string, more: Partial<PobSkill> = {}): PobSkill => ({
  group: 1, part: 1, name, label: name, gems: [{ name, support: false }], attack: true, spell: false, minion: false, ...more,
});

test('game terms lose their markup', () => {
  assert.equal(plain('+31% to [Resistances|Lightning Resistance] and [Spirit]'), '+31% to Lightning Resistance and Spirit');
});

test('weapon DPS is worked out like the item tooltip', () => {
  const w = weaponStats(spear.properties as never)!;
  assert.equal(w.pdps, 300);
  assert.equal(w.edps, 100);
  assert.equal(w.dps, 400);
  assert.equal(w.crit, 5);
  assert.equal(weaponStats([{ name: 'Ring', values: [] }]), undefined);
});

test('gear comes in slot order with its mods, and flasks last', () => {
  const gear = readGear(char.equipment);
  assert.deepEqual(gear.map((g) => g.slot), ['Weapon', 'Boots', 'Flask1']);
  assert.deepEqual(gear[0].mods.map((m) => m.kind), ['rune', 'explicit', 'crafted']);
  assert.equal(gear[0].mods[2].text, '+31% to Lightning Resistance');
  assert.equal(gear[0].weapon?.dps, 400);
  assert.equal(gear[2].properties[0].name, 'Recovers 285 Mana over 3.50 Seconds');
});

test('gear keeps what its tooltip shows, and the line above it on the character screen', () => {
  const [weapon, shoes] = readGear([
    { ...spear, w: 1, h: 4, requirements: [{ name: 'Level', values: [['70', 0]] }, { name: '[Dexterity|Dex]', values: [['115', 0]] }],
      grantedSkills: [{ name: 'Grants Skill', values: [['Spear Throw', 25]] }], socketedItems: [{ typeLine: 'Greater Iron Rune' }, { typeLine: 'Spear Throw' }] },
    boots,
  ]);
  assert.equal(weapon.itemClass, 'Spear');
  assert.deepEqual([weapon.w, weapon.h], [1, 4]);
  assert.equal(weapon.requirements, 'Level 70, 115 Dex');
  assert.deepEqual(weapon.skills, ['Spear Throw']);
  assert.deepEqual(weapon.socketed, ['Greater Iron Rune']);
  assert.equal(weapon.properties[0].augmented, true);
  assert.equal(weapon.properties.find((p) => p.name === 'Critical Hit Chance')?.augmented, undefined);
  assert.equal(gearCaption(weapon), '400 DPS');
  assert.equal(gearCaption(shoes), '234 EV');
  assert.equal(gearCaption({ ...shoes, properties: [{ name: 'Armour', value: '120' }, { name: 'Energy Shield', value: '40' }] }), '120 AR · 40 ES');
  assert.equal(gearCaption({ ...shoes, properties: [] }), '');
});

test('each skill once, most damage first, and the chosen one kept', () => {
  const list = skillList([
    skill('Spear Throw', { dps: 900 }),
    skill('Twister', { dps: 2500, gems: [{ name: 'Twister', support: false }, { name: 'Prolonged Duration II', support: true }] }),
    skill('Twister', { dps: 800, group: 9 }), // PoB's copy without supports
    skill('Wild Protector', { minion: true, attack: false, minionDps: 600 }),
    skill('Herald of Ice'),
  ]);
  assert.deepEqual(list.map((s) => s.name), ['Twister', 'Spear Throw', 'Wild Protector', 'Herald of Ice']);
  assert.equal(list[0].gems.length, 2);
  assert.equal(mainSkill(list)?.name, 'Twister');
  assert.equal(mainSkill(list, 'Spear Throw')?.name, 'Spear Throw');
  assert.equal(mainSkill(list, 'Gone')?.name, 'Twister');
});

test('tips say what is lacking, most urgent first', () => {
  const stats = {
    Life: 1500, EnergyShield: 1000, FireResist: 75, FireResistMax: 75, ColdResist: 61, ColdResistMax: 75, LightningResist: 60,
    LightningResistMax: 75, ChaosResist: -10, Str: 50, ReqStr: 80, Dex: 100, ReqDex: 90, SpiritUnreserved: -5,
    PhysicalDamageReduction: 3, EvadeChance: 10, EffectiveMovementSpeedMod: 1.05, ManaRegenRecovery: 40,
  };
  const sheet = makeSheet(char, { stats, skills: [], pob: '0.23.1' }, 1, 2);
  const main = skill('Twister', { dps: 2500, hitChance: 85, manaPerSecond: 200 });
  const list = tips(sheet, main);
  const titles = list.map((t) => t.title);
  assert.deepEqual(list.map((t) => t.level), [...list.filter((t) => t.level === 'fix'), ...list.filter((t) => t.level === 'improve')].map((t) => t.level));
  assert.ok(titles.includes('Cold and Lightning resistance are under the cap'), titles.join(' / '));
  assert.match(list.find((t) => t.title.includes('resistance are'))!.detail, /Cold 61% \(14 short of 75%\)/);
  assert.ok(titles.includes('Chaos resistance is negative'));
  assert.ok(titles.includes('30 more Strength needed'));
  assert.ok(!titles.some((t) => t.includes('Dexterity')));
  assert.ok(titles.includes('Skills reserve more Spirit than you have'));
  assert.ok(titles.some((t) => /^Nothing in \d+ slots$/.test(t)));
  assert.ok(titles.includes('Twister misses 15% of the time'));
  assert.ok(titles.includes('Twister has 2 empty support sockets'));
  assert.ok(titles.includes('Twister costs more mana than you get back'));
  assert.ok(titles.includes('Low life and energy shield for your level'));
  assert.ok(titles.includes('Little protection from physical hits'));
  assert.match(list.find((t) => t.title === 'Slow movement speed')!.detail, /Your boots have no movement speed/);

  // A finished build gets no tips.
  const good = makeSheet({ ...char, equipment: ['Weapon', 'Helm', 'BodyArmour', 'Gloves', 'Amulet', 'Ring', 'Ring2', 'Belt']
    .map((inventoryId) => ({ inventoryId, typeLine: 'x', properties: [] }))
    .concat([{ ...boots, explicitMods: ['30% increased Movement Speed'] }] as never) }, {
    stats: { Life: 4000, FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 20, EvadeChance: 50, EffectiveMovementSpeedMod: 1.3 },
    skills: [], pob: '0.23.1',
  }, 1, 2);
  assert.deepEqual(tips(good, skill('Herald of Ice', { dps: 100 })), []);
});

test('reads PoE 2 1.0 character data, where most mods come as { description }', () => {
  const [spear, charm] = readGear([
    {
      inventoryId: 'Weapon', name: '', typeLine: 'Hardwood Spear', baseType: 'Hardwood Spear', frameType: 0,
      implicitMods: [{ description: 'Adds 1 to 4 [Physical|Physical] Damage to [Attack|Attacks]' }],
      explicitMods: [{ description: 'Adds 1 to 3 [Physical|Physical] Damage to [Attack|Attacks]' }, { other: 1 }],
      runeMods: ['14% increased [Physical] Damage'],
    },
    { inventoryId: 'Flask', x: 2, typeLine: 'Thawing Charm', baseType: 'Thawing Charm', utilityMods: ['+25% to [Resistances|Cold Resistance]'] },
  ]);
  assert.deepEqual(spear.mods, [
    { kind: 'rune', text: '14% increased Physical Damage' },
    { kind: 'implicit', text: 'Adds 1 to 4 Physical Damage to Attacks' },
    { kind: 'explicit', text: 'Adds 1 to 3 Physical Damage to Attacks' },
  ]);
  assert.deepEqual(charm.mods, [{ kind: 'implicit', text: '+25% to Cold Resistance' }]);
});

test('a character without an ascendancy yet shows only its class', () => {
  const result = { stats: {}, skills: [], pob: '0.25.0', character: { name: 'New', class: 'Shadow', ascendancy: 'None', level: 13 } };
  assert.equal(makeSheet({ name: 'New', class: 'Shadow', equipment: [] }, result as never, 1, 2).character.ascendancy, undefined);
});
