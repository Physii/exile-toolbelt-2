import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gearFromText, withEquipped } from '../src/shared/equip.ts';
import type { GearItem } from '../src/shared/character.ts';

const gloves = `Item Class: Gloves
Rarity: Rare
Test Grip
Fine Bracers
--------
Quality: +20% (augmented)
Evasion Rating: 72 (augmented)
--------
Requires: Level 33, 46 Dex
--------
Item Level: 60
--------
+12% to Cold Resistance (rune)
--------
+80 to maximum Life
+30% to Fire Resistance
--------
Corrupted
`;

test('an item from its copied text', () => {
  const g = gearFromText('Gloves', gloves)!;
  assert.equal(g.name, 'Test Grip');
  assert.equal(g.base, 'Fine Bracers');
  assert.equal(g.rarity, 'Rare');
  assert.equal(g.ilvl, 60);
  assert.equal(g.corrupted, true);
  assert.equal(g.requirements, 'Level 33, 46 Dex');
  assert.deepEqual(g.properties, [{ name: 'Quality', value: '+20%', augmented: true }, { name: 'Evasion Rating', value: '72', augmented: true }]);
  assert.deepEqual(g.mods, [
    { kind: 'rune', text: '+12% to Cold Resistance' },
    { kind: 'explicit', text: '+80 to maximum Life' },
    { kind: 'explicit', text: '+30% to Fire Resistance' },
  ]);
});

test('advanced copies lose their mod headers and ranges', () => {
  const text = `Item Class: Rings
Rarity: Rare
Kiwi Loop
Ruby Ring
--------
Item Level: 75
--------
+25% to Fire Resistance (implicit)
--------
{ Prefix Modifier "Healthy" (Tier: 4) — Life }
+80(70-84) to maximum Life
{ Suffix Modifier "of the Kiln" (Tier: 2) — Elemental, Fire, Resistance }
+38(36-40)% to Fire Resistance
`;
  const g = gearFromText('Ring', text)!;
  assert.deepEqual(g.mods, [
    { kind: 'implicit', text: '+25% to Fire Resistance' },
    { kind: 'explicit', text: '+80 to maximum Life' },
    { kind: 'explicit', text: '+38% to Fire Resistance' },
  ]);
});

test("a weapon's DPS comes from its properties", () => {
  const text = `Item Class: Bows
Rarity: Rare
Rook Song
Dualstring Bow
--------
Physical Damage: 20-40 (augmented)
Lightning Damage: 1-59 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.10
--------
Item Level: 50
--------
Adds 1 to 59 Lightning Damage
`;
  const g = gearFromText('Weapon', text)!;
  assert.equal(g.weapon?.aps, 1.1);
  assert.equal(Math.round(g.weapon!.dps), 66);
});

test("a unique's flavour text isn't a mod", () => {
  const text = `Item Class: Belts
Rarity: Unique
Headhunter's Cousin
Leather Belt
--------
Item Level: 80
--------
+25 to maximum Life (implicit)
--------
+40 to Strength
Cannot be Frozen
--------
A hunter's prize is never truly won
--------
`;
  const g = gearFromText('Belt', text)!;
  assert.deepEqual(g.mods.map((m) => m.text), ['+25 to maximum Life', '+40 to Strength', 'Cannot be Frozen']);
});

test('equipped items replace the imported ones in their slots', () => {
  const imported: GearItem[] = [
    { slot: 'Gloves', name: 'Old', base: 'Fine Bracers', rarity: 'Rare', properties: [], mods: [] },
    { slot: 'Boots', name: 'Boots', base: 'Sandals', rarity: 'Rare', properties: [], mods: [] },
    { slot: 'Flask0', name: 'Flask', base: 'Life Flask', rarity: 'Magic', properties: [], mods: [] },
  ];
  const gear = withEquipped(imported, { name: 'Rook', importedAt: 1, items: { Gloves: { text: gloves, at: 2 } } });
  assert.deepEqual(gear.map((g) => `${g.slot}:${g.name}`), ['Gloves:Test Grip', 'Boots:Boots', 'Flask0:Flask']);
  assert.equal(withEquipped(imported, undefined), imported);
});
