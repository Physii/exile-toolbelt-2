import test from 'node:test';
import assert from 'node:assert/strict';
import { categoriesFor, matchRows, parseItem, tradeUrl, wikiUrl } from '../src/shared/item.ts';
import { CATEGORIES } from '../src/shared/categories.ts';
import { copyKeys, itemKeyCode } from '../src/shared/hotkey.ts';
import type { Row } from '../src/shared/types.ts';
import * as items from './fixtures/poe2-items.ts';

const item = (...lines: string[]) => parseItem(lines.join('\r\n'))!;
const query = (url: string) => JSON.parse(new URL(url).searchParams.get('q')!).query;
const row = (name: string, detail?: string, chaos = 1): Row => ({ name, detail, chaos });
const lists = (i: ReturnType<typeof item>) => categoriesFor(i, CATEGORIES);
const currency = (itemClass: string, name: string) => item(`Item Class: ${itemClass}`, 'Rarity: Currency', name, '--------', 'Stack Size: 1/10');

test('ignores text that is not an item', () => {
  assert.equal(parseItem('hello'), undefined);
  assert.equal(parseItem(''), undefined);
});

test('reads PoE 2 items', () => {
  const bow = parseItem(items.bow)!;
  assert.deepEqual([bow.rarity, bow.name, bow.baseType, bow.itemLevel, bow.corrupted], ['Rare', 'Oblivion Strike', 'Rider Bow', 80, false]);
  const crossbow = parseItem(items.crossbow)!;
  assert.deepEqual([crossbow.baseType, crossbow.quality, crossbow.corrupted], ['Gemini Crossbow', 20, true]);
  const waystone = parseItem(items.waystone)!;
  assert.deepEqual([waystone.itemClass, waystone.baseType], ['Waystones', 'Waystone (Tier 14)']);
  assert.equal(parseItem(items.unidentifiedWand)!.identified, false);
});

test('reads stacks with thousands separators', () => {
  const orbs = item('Item Class: Stackable Currency', 'Rarity: Currency', 'Exalted Orb', '--------', 'Stack Size: 1,234/20');
  assert.equal(orbs.stack, 1234);
});

test('each kind of item looks in its own poe.ninja list first', () => {
  const first = (i: ReturnType<typeof item>) => lists(i)[0];
  assert.equal(first(currency('Stackable Currency', 'Divine Orb')), 'Currency');
  assert.equal(first(currency('Socketable', 'Adept Rune')), 'Runes');
  assert.equal(first(currency('Socketable', 'Atziri\'s Soul Core of Vitality')), 'SoulCores');
  assert.equal(first(currency('Socketable', 'Idol of Egrin')), 'Idols');
  assert.equal(first(currency('Omen', 'Omen of Chance')), 'Ritual');
  assert.equal(first(currency('Stackable Currency', 'Greater Essence of Flames')), 'Essences');
  assert.equal(first(currency('Stackable Currency', 'Flesh Catalyst')), 'Breach');
  assert.equal(first(currency('Stackable Currency', 'Ancient Diluted Liquid Greed')), 'Delirium');
  assert.equal(first(currency('Stackable Currency', 'Chilling Flux')), 'Expedition');
  assert.equal(first(currency('Stackable Currency', 'Sovereign Alloy')), 'Verisium');
  assert.equal(first(currency('Stackable Currency', 'Preserved Jawbone')), 'Abyss');
  assert.equal(first(parseItem(items.uncutGem)!), 'UncutGems');
  assert.equal(first(currency('Map Fragments', 'Ancient Crisis Fragment')), 'Fragments');
  assert.equal(first(item('Item Class: Support Gems', 'Rarity: Gem', 'Ahn\'s Citadel', '--------', 'Level: 1')), 'LineageSupportGems');
  for (const n of [1, 2]) assert.ok(lists(currency('Stackable Currency', `Mystery ${n}`)).length <= 8); // one check can't download every list
});

test('uniques look in the list for their kind of item', () => {
  const unique = (itemClass: string, base: string) => lists(item(`Item Class: ${itemClass}`, 'Rarity: Unique', 'X', base))[0];
  assert.equal(unique('Body Armours', 'Silk Robe'), 'UniqueArmours');
  assert.equal(unique('Foci', 'Crystal Focus'), 'UniqueArmours');
  assert.equal(unique('Bucklers', 'Array Buckler'), 'UniqueArmours');
  assert.equal(unique('Crossbows', 'Gemini Crossbow'), 'UniqueWeapons');
  assert.equal(unique('Rings', 'Ruby Ring'), 'UniqueAccessories');
  assert.equal(unique('Charms', 'Silver Charm'), 'UniqueCharms');
  assert.equal(unique('Jewels', 'Sapphire'), 'UniqueJewels');
  assert.equal(unique('Relics', 'Urn Relic'), 'UniqueSanctumRelics');
  assert.equal(unique('Tablet', 'Ritual Tablet'), 'UniqueTablets');
});

test('does not price rares by name', () => {
  assert.deepEqual(lists(parseItem(items.ring)!), []);
});

test('an unidentified unique is only priced as one unique when the game has no other on its base', () => {
  const robe = item('Item Class: Body Armours', 'Rarity: Unique', 'Silk Robe', '--------', 'Item Level: 80', '--------', 'Unidentified');
  const rows = [row('Temporalis', 'Silk Robe', 2_900_000)];
  // Cloak of Flame has no price, so it might be that instead.
  assert.deepEqual(matchRows(robe, rows, 2), { exact: [], other: rows });
  assert.deepEqual(matchRows(robe, rows, 1).exact, rows);
  assert.deepEqual(matchRows(robe, rows).exact, rows);
});

test('trade links go to the PoE 2 trade site', () => {
  const rare = query(tradeUrl(parseItem(items.bow)!, 'Forbidden Rites'));
  assert.equal(rare.name, undefined);
  assert.equal(rare.type, 'Rider Bow');
  assert.match(tradeUrl(parseItem(items.bow)!, 'HC Forbidden Rites'), /trade2\/search\/poe2\/HC%20Forbidden%20Rites\?/);
  const unique = query(tradeUrl(parseItem(items.uniqueFocus)!, 'Standard'));
  assert.equal(unique.name, 'The Eternal Spark');
});

test('wiki links go to the PoE 2 wiki, using the base for rares', () => {
  assert.equal(wikiUrl(parseItem(items.bow)!), 'https://www.poe2wiki.net/wiki/Rider_Bow');
  assert.equal(wikiUrl(parseItem(items.uniqueFocus)!), 'https://www.poe2wiki.net/wiki/The_Eternal_Spark');
});

test('reads an item copied with advanced mod descriptions', () => {
  const ring = parseItem(items.ring)!;
  assert.equal(ring.baseType, 'Prismatic Ring');
  assert.equal(ring.itemLevel, 79);
});

test('item hotkeys only accept keys that are safe with Ctrl+C', () => {
  assert.equal(itemKeyCode('F5'), 0x74);
  assert.equal(itemKeyCode('F24'), 0x87);
  assert.equal(itemKeyCode('Alt+D'), 0x44);
  assert.equal(itemKeyCode('Ctrl + 1'), 0x31);
  for (const bad of ['D', 'Ctrl+C', 'Shift+F5', 'Super+D', 'F25', 'Space', '']) {
    assert.equal(itemKeyCode(bad), undefined, bad);
  }
});

test('reads items you can\'t use, wherever PoE puts the warning', () => {
  const warning = 'You cannot use this item. Its stats will be ignored';
  const same = item('Item Class: Boots', 'Rarity: Rare', warning, 'Doom Stride', 'Dunerunner Sandals', '--------', 'Item Level: 86');
  const divided = item('Item Class: Boots', 'Rarity: Rare', warning, '--------', 'Doom Stride', 'Dunerunner Sandals', '--------', 'Item Level: 86');
  for (const boots of [same, divided]) assert.deepEqual([boots.name, boots.baseType, boots.itemLevel], ['Doom Stride', 'Dunerunner Sandals', 86]);
  assert.equal(item('​Item Class: Boots', 'Rarity: Rare', 'Doom ​Stride', 'Dunerunner Sandals').name, 'Doom Stride');
});

test('copying presses Alt before Ctrl, so PoE never pins the tooltip', () => {
  const steps = (ctrl: boolean, alt: boolean) => copyKeys({ ctrl, alt }).map(([k, up]) => `${k}${up ? '↑' : '↓'}`).join(' ');
  // Pinning happens when Alt goes down while Ctrl is down.
  const pins = (ctrl: boolean, alt: boolean) => {
    const down = new Set(ctrl ? ['ctrl'] : []);
    for (const [k, up] of copyKeys({ ctrl, alt })) {
      if (k === 'alt' && !up && !alt && down.has('ctrl')) return true;
      if (up) down.delete(k); else down.add(k);
    }
    return false;
  };
  assert.equal(steps(false, false), 'alt↓ ctrl↓ c↓ c↑ ctrl↑ alt↑'); // F-keys
  assert.equal(steps(true, false), 'ctrl↑ alt↓ ctrl↓ c↓ c↑ alt↑'); // Ctrl+D: Ctrl is still held at the end
  assert.equal(steps(false, true), 'ctrl↓ c↓ c↑ ctrl↑'); // Alt+D
  assert.equal(steps(true, true), 'c↓ c↑');
  for (const [ctrl, alt] of [[false, false], [true, false], [false, true], [true, true]]) assert.equal(pins(ctrl, alt), false);
});

test('the plain trade link keeps a waystone\'s tier and uses PoE 2\'s filter groups', () => {
  const waystone = query(tradeUrl(parseItem(items.waystone)!, 'Standard'));
  assert.equal(waystone.type, 'Waystone (Tier 14)');
  assert.deepEqual(waystone.filters.type_filters.filters, { rarity: { option: 'rare' }, ilvl: { min: 80 } });
  assert.equal(waystone.filters.misc_filters, undefined);
});

test('wiki searches and lineage gem prices are PoE 2\'s', () => {
  assert.match(wikiUrl(parseItem(items.magicMace)!), /^https:\/\/www\.poe2wiki\.net\/w\/index\.php\?search=/);
  const gem = item('Item Class: Support Gems', 'Rarity: Gem', 'Ahn\'s Citadel', '--------', 'Level: 1');
  const rows = [row('Ahn\'s Citadel', undefined, 1969), row('Atziri\'s Allure')];
  assert.deepEqual(matchRows(gem, rows), { exact: [rows[0]], other: [] });
});
