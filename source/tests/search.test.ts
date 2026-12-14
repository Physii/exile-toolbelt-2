import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { modReader, type TradeData } from '../src/shared/mods.ts';
import { searchBuilder, searchUrl } from '../src/shared/search.ts';
import { parseItem, tradeUrl } from '../src/shared/item.ts';
import type { SearchPreset } from '../src/shared/types.ts';
import * as items from './fixtures/poe2-items.ts';

const data = JSON.parse(fs.readFileSync('static/trade-data.json', 'utf8')) as TradeData;
const build = searchBuilder(data);
const read = modReader(data);
const text = (...lines: string[]) => lines.join('\r\n');
const find = (p: SearchPreset, label: string) => {
  const f = p.filters.find((x) => x.label.includes(label));
  assert.ok(f, `${label} is missing from: ${p.filters.map((x) => x.label).join(', ')}`);
  return f;
};
const shown = (p: SearchPreset) => p.filters.filter((f) => !f.chip && !f.extra).map((f) => [f.label, f.on]);
const query = (p: SearchPreset) => JSON.parse(new URL(searchUrl(p, 'Forbidden Rites', 'securable')).searchParams.get('q')!).query;

test('reads every kind of mod on a PoE 2 item', () => {
  const form = build(items.crossbow)!;
  assert.deepEqual(form.unknown, []);
  const [similar, base] = form.presets;
  assert.equal(similar.category, 'weapon.crossbow');
  assert.deepEqual(shown(similar), [
    ['45% increased Elemental Damage with Attacks', true], ['18% increased Physical Damage', false],
    ['Gain 30 Mana per enemy killed', false], ['Loads an additional bolt', true], ['Adds 10 to 273 Lightning Damage', true],
    ['Adds 24 to 51 Physical Damage', true], ['109% increased Elemental Damage with Attacks', true],
    ['Leeches 7.59% of Physical Damage as Mana', true], ['Gain 21 Mana per enemy killed', true],
    ['18% increased Attack Speed', true], ['Critical Hit Chance: 5', false], ['Attacks per Second: 1.89', false]]);
  assert.deepEqual(['Enchant', 'Rune', 'Implicit', 'Fractured', 'Desecrated'].map((t) => similar.filters.some((f) => f.tags[0] === t)),
    [true, true, true, true, true]);
  assert.equal(find(similar, 'Corrupted').on, true);
  // Crafting keeps the fractured mod, and only the fractured mod is searched as fractured.
  assert.deepEqual(find(base, 'Lightning Damage').ids, ['fractured.stat_3336890334']);
});

test('desecrated and fractured mods also find items with the ordinary mod', () => {
  const [similar] = build(items.crossbow)!.presets;
  assert.deepEqual(find(similar, 'Gain 21 Mana').ids?.map((i) => i.split('.')[0]), ['desecrated', 'explicit']);
  assert.deepEqual(find(similar, 'Lightning Damage').ids?.map((i) => i.split('.')[0]), ['fractured', 'explicit']);
});

test('weapon damage per second counts each element\'s own line', () => {
  const [similar] = build(items.crossbow)!.presets;
  // 74-231 physical and 10-273 lightning at 1.89 attacks per second
  assert.deepEqual([find(similar, 'Physical DPS').min, find(similar, 'Elemental DPS').min], [288.2, 267.4]);
  const [bow] = build(items.bow)!.presets;
  assert.equal(find(bow, 'Elemental DPS').min, 103.2); // "Elemental Damage: 27-36 (fire), 9-13 (cold), 5-82 (lightning)"
  const cold = find(bow, 'Adds 9 to 13 Cold Damage');
  assert.deepEqual([cold.min, cold.tags], [11, ['Explicit', 'Uses the average']]);
});

test('turns the chosen filters into a PoE 2 trade search', () => {
  const [similar, base] = build(items.bodyArmour)!.presets;
  const q = query(similar);
  assert.deepEqual(q.filters.type_filters.filters, { rarity: { option: 'nonunique' }, category: { option: 'armour.chest' } });
  assert.equal(q.filters.equipment_filters, undefined);
  find(similar, 'Armour: 3075').on = true;
  assert.deepEqual(query(similar).filters.equipment_filters.filters, { ar: { min: 3075 } });
  const b = query(base);
  assert.equal(b.type, 'Soldier Cuirass');
  assert.deepEqual(b.filters.type_filters.filters.ilvl, { min: 80 });
  assert.match(searchUrl(base, 'Forbidden Rites', 'any'), /^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\/Forbidden%20Rites\?q=/);
});

test('adds up resistances the way the trade site does', () => {
  const [ring] = build(items.ring)!.presets;
  const total = find(ring, 'total Elemental Resistance');
  assert.deepEqual([total.label, total.on, total.extra], ['+39% total Elemental Resistance', false, true]); // 8 x 3 + 15
  const life = build(text('Item Class: Rings', 'Rarity: Rare', 'Doom Coil', 'Ruby Ring', '--------', 'Item Level: 80', '--------',
    '+60 to maximum Life', '+30 to Strength', '+20% to Fire and Chaos Resistances'))!.presets[0];
  find(life, '+60 total maximum Life'); // Strength isn't counted, so it's never more than the item has
  find(life, '+20% total Chaos Resistance');
  find(life, '+20% total Elemental Resistance');
});

test('every total uses stat names that exist in PoE 2', () => {
  const refs = new Set(data.stats.flatMap((s) => ('stats' in s ? s.stats : [s])).map((s) => s.ref));
  for (const ref of ['# to maximum Life', '#% to Chaos Resistance', '#% to all Elemental Resistances', '#% to Fire and Chaos Resistances']) {
    assert.ok(refs.has(ref), ref);
  }
});

test('waystones are searched by tier and what they drop', () => {
  const form = build(items.waystone)!;
  const [similar, base] = form.presets;
  assert.equal(similar.category, 'map.waystone');
  assert.equal(base.type, 'Waystone (Tier 14)');
  assert.deepEqual(shown(similar).slice(0, 4), [['Waystone Drop Chance: 75%', true], ['Pack Size: 34%', false],
    ['Rare Monsters: 28%', false], ['Revives Available: 2', false]]);
  assert.ok(similar.filters.filter((f) => f.tags[0] === 'Explicit').every((f) => !f.on));
  const q = query(similar);
  assert.deepEqual(q.filters.map_filters.filters, { map_tier: { min: 14, max: 14 }, map_bonus: { min: 75 } });
});

test('searches uniques by name, with the mods that roll', () => {
  const [p] = build(items.uniqueFocus)!.presets;
  assert.deepEqual([p.title, p.type, p.rarity], ['The Eternal Spark', 'Crystal Focus', 'unique']);
  assert.equal(query(p).name, 'The Eternal Spark');
});

test('an unidentified unique lists every unique on its base, priced or not', () => {
  const form = build(text('Item Class: Body Armours', 'Rarity: Unique', 'Silk Robe', '--------', 'Item Level: 80', '--------', 'Unidentified'))!;
  assert.deepEqual(form.uniques?.map(([name]) => name).sort(), ['Cloak of Flame', 'Temporalis']);
  assert.ok(form.uniques?.every(([, icon]) => icon.startsWith('https://web.poecdn.com/')));
  assert.equal(build(items.uniqueFocus)!.uniques, undefined);
});

test('the unique list is the trade site\'s: new uniques, real names, and only pictures from the game', () => {
  const all = Object.values(data.uniques).flat();
  assert.ok(all.every(([name, icon]) => name && name !== 'INCOMPLETE' && (icon === '' || icon.startsWith('https://web.poecdn.com/'))));
  const on = (base: string) => data.uniques[base]?.map(([name]) => name) ?? [];
  // 1.0's uniques, a misspelling fixed (Exiled Exchange 2 had "Brynabas"), and a renamed unique keeping its picture.
  assert.ok(on('Bastard Sword').includes('Shiversting'));
  assert.deepEqual(data.uniques['Wide Belt']?.find(([name]) => name === 'Byrnabas')?.[1].endsWith('/Byrnabas.png'), true);
  assert.ok(!on('Wide Belt').includes('Brynabas'));
  assert.ok(on('Raider Plate').includes('The Road Warrior'));
  const ring = build(text('Item Class: Rings', 'Rarity: Unique', 'Ring', '--------', 'Item Level: 80', '--------', 'Unidentified'))!;
  assert.ok(ring.uniques?.some(([name]) => name === "Zaida's Longevity"));
});

test('charms, magic items and unidentified rares find their base', () => {
  assert.equal(build(items.charm)!.presets[0].type, 'Silver Charm');
  assert.equal(build(items.magicMace)!.presets[1].type, 'Temple Maul');
  const [wand] = build(items.unidentifiedWand)!.presets;
  assert.equal(wand.name, 'Base item');
  assert.equal(find(wand, 'Unidentified').on, true);
});

test('magic items on bases new in 1.0 are searched like any other', () => {
  // Physii's first 1.0 price check: no filters, only "Open trade site", because the base wasn't known.
  const plate = build(text('Item Class: Body Armours', 'Rarity: Magic', 'Nautilus\' Colosseum Plate', '--------',
    'Armour: 531 (augmented)', '--------', 'Requirements:', 'Level: 54', 'Str: 86', '--------', 'Item Level: 56', '--------',
    '27% increased Armour', '+29 to maximum Life'))!;
  assert.ok(plate, 'no search for Colosseum Plate');
  const [similar] = plate.presets;
  assert.equal(similar.category, 'armour.chest');
  assert.deepEqual(shown(similar), [['27% increased Armour', true], ['+29 to maximum Life', true], ['Armour: 531', false]]);
  // A base only the trade site lists yet has no class in the data, so it's taken from the item.
  const classless = searchBuilder({ ...data, bases: { ...data.bases, 'Winged Dagger': '' } });
  const dagger = classless(text('Item Class: Daggers', 'Rarity: Magic', 'Heavy Winged Dagger', '--------', 'Item Level: 70', '--------',
    '40% increased Physical Damage'))!;
  assert.ok(dagger, 'no search for Winged Dagger');
  assert.equal(dagger.presets[0].category, 'weapon.dagger');
  assert.deepEqual(dagger.presets[1].type, 'Winged Dagger');
});

test('uncut gems and currency are bulk trades', () => {
  assert.equal(build(items.uncutGem)!.bulk, 'uncut-skill-gem-19');
  assert.equal(build(text('Item Class: Stackable Currency', 'Rarity: Currency', 'Exalted Orb', '--------', 'Stack Size: 3/20'))!.bulk, 'exalted');
});

test('flips the numbers of reduced mods for the trade site', () => {
  const [p] = build(items.bodyArmour)!.presets;
  const f = find(p, 'reduced Duration of Bleeding on You');
  assert.equal(f.min, 48);
  const sent = query(p).stats[0].filters.find((s: { id: string }) => s.id === f.ids![0]).value;
  assert.deepEqual(sent, f.flip ? { max: -48 } : { min: 48 });
});

test('quality on jewellery raises its mods, but not unscalable ones', () => {
  const { mods } = read(text('Rarity: Rare', 'A', 'B', '--------', 'Item Level: 80', '--------',
    '{ Prefix Modifier "Rotund" (Tier: 3) — Life — 20% Increased }', '+75(70-79) to maximum Life',
    '{ Prefix Modifier "Rotund" (Tier: 3) — Life — 20% Increased }', '+75(70-79) to maximum Life — Unscalable Value'), 'Amulet');
  assert.deepEqual(mods.map((m) => [m.value, m.text]), [[90, '+90 to maximum Life'], [75, '+75 to maximum Life']]);
});

test('trade site links go to PoE 2\'s trade site', () => {
  const link = new URL(tradeUrl(parseItem(items.bodyArmour)!, 'Forbidden Rites'));
  assert.equal(link.pathname, '/trade2/search/poe2/Forbidden%20Rites');
  assert.equal(JSON.parse(link.searchParams.get('q')!).query.type, 'Soldier Cuirass');
  const orb = parseItem(text('Item Class: Stackable Currency', 'Rarity: Currency', 'Divine Orb', '--------', 'Stack Size: 1/20'))!;
  assert.equal(tradeUrl(orb, 'Standard'), 'https://www.pathofexile.com/trade2/exchange/poe2/Standard');
});

test('a crafting base can be searched for room to add mods', () => {
  // The ring has 1 prefix and 3 suffixes, so two prefixes are open.
  const [similar, base] = build(items.ring)!.presets;
  const open = find(similar, 'Open prefixes: 2 or more');
  assert.deepEqual([open.on, open.ids, open.min], [false, ['pseudo.pseudo_number_of_empty_prefix_mods'], 2]);
  assert.ok(!similar.filters.some((f) => f.label.startsWith('Open suffixes')));
  find(base, 'Open prefixes').on = true;
  assert.deepEqual(query(base).stats[0].filters, [{ id: 'pseudo.pseudo_number_of_empty_prefix_mods', value: { min: 2 } }]);
  // A magic mace with one prefix and one suffix is full.
  assert.ok(!build(items.magicMace)!.presets[0].filters.some((f) => f.label.startsWith('Open ')));
  // Desecrated mods are counted too.
  const desecrated = find(build(items.crossbow)!.presets[0], 'Desecrated modifiers: 1 or more');
  assert.equal(desecrated.ids![0], 'pseudo.pseudo_number_of_desecrated_mods');
});
