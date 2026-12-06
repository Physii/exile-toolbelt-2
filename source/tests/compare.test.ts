import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { canCompare, gggSlot, judge, judgeSlot, verdictTail, type PobCompare, type PobSlot } from '../src/shared/compare.ts';
import { parseItem } from '../src/shared/item.ts';
import { bow, waystone } from './fixtures/poe2-items.ts';

// What Path of Building answered for a ring, boots and a bow against a real character, with Twister as the main skill.
const [ring, boots, longbow] = JSON.parse(fs.readFileSync('tests/fixtures/pob-compare.json', 'utf8')) as PobCompare[];

const slot = (before: Record<string, number>, after: Record<string, number>, more: Partial<PobSlot> = {}): PobSlot => ({
  slot: 'Helmet', label: 'Helmet', replacing: { name: 'Old Cap, Iron Hat', rarity: 'RARE' }, lines: [],
  before: { Damage: 1000, TotalEHP: 10000, FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 0, ...before },
  after: { Damage: 1000, TotalEHP: 10000, FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 0, ...after }, ...more,
});

test('a ring is compared in both ring slots, best first, with the game\'s slot names', () => {
  const c = judge(ring, 'Twister');
  assert.equal(c.item.name, 'Test Loop');
  assert.equal(c.item.rarity, 'Rare');
  assert.deepEqual(c.slots.map((s) => s.slot), ['Ring2', 'Ring']);
  assert.deepEqual(c.slots.map((s) => s.name), ['Right ring', 'Left ring']);
  assert.equal(c.slots[1].replacing, 'Golem Grip');
  // More life and resistances, but less damage: a trade-off in both.
  assert.deepEqual(c.slots.map((s) => s.verdict), ['mixed', 'mixed']);
  assert.deepEqual(c.slots[1].changes.slice(0, 3).map((x) => [x.text, x.good]),
    [['−38% Twister damage', false], ['+17% effective health', true], ['+84 life', true]]);
  assert.ok(c.slots[0].changes.some((x) => x.text === 'Fire resistance drops to 63%' && !x.good));
  assert.ok(c.slots[1].lines.some((l) => l.text === '+84 Total Life (+5.5%)' && l.good === true));
});

test('boots trade effective health for movement speed', () => {
  const [b] = judge(boots).slots;
  assert.equal(b.verdict, 'mixed');
  assert.ok(b.changes.some((x) => x.text === '+29% movement speed' && x.good));
  assert.ok(b.changes.some((x) => x.text === 'Cold resistance drops to 35%' && !x.good));
});

test('a bow is worse for a spear skill', () => {
  const [w] = judge(longbow, 'Twister').slots;
  assert.equal(w.slot, 'Weapon');
  assert.equal(w.verdict, 'worse');
  assert.equal(w.changes[0].text, '−100% Twister damage');
});

test('better, worse, about the same, and attributes it would leave short', () => {
  assert.equal(judgeSlot(slot({}, { Damage: 1200, TotalEHP: 10050 })).verdict, 'better');
  assert.equal(judgeSlot(slot({}, { Damage: 1004, TotalEHP: 9990 })).verdict, 'same');
  assert.equal(judgeSlot(slot({}, { TotalEHP: 9000 })).verdict, 'worse');
  // An uncapped resistance is worse even when the other numbers barely move.
  const uncapped = judgeSlot(slot({}, { ColdResist: 70, Damage: 1005 }));
  assert.equal(uncapped.verdict, 'worse');
  assert.equal(uncapped.changes[0].text, 'Cold resistance drops to 70%');
  const heavy = judgeSlot(slot({ Str: 100, ReqStr: 90, Dex: 50, ReqDex: 60 }, { Damage: 1500, Str: 100, ReqStr: 120, Dex: 50, ReqDex: 60 }));
  assert.equal(heavy.cantUse, 'Needs 20 more Strength'); // Dexterity was already short, so that isn't this item's doing
  assert.equal(heavy.verdict, 'better');
});

test('PoB\'s slot names become the game\'s', () => {
  assert.equal(gggSlot('Weapon 1'), 'Weapon');
  assert.equal(gggSlot('Weapon 2 Swap'), 'Offhand2');
  assert.equal(gggSlot('Body Armour'), 'BodyArmour');
  assert.equal(gggSlot('Flask 2'), 'Flask1');
  assert.equal(gggSlot('Charm 1'), 'Flask2');
});

test('only identified gear is compared', () => {
  assert.equal(canCompare(parseItem(bow)), true);
  assert.equal(canCompare(parseItem(waystone)), false);
  assert.equal(canCompare(parseItem(bow.replace('Item Level: 80', 'Item Level: 80\r\n--------\r\nUnidentified'))), false);
  assert.equal(canCompare(undefined), false);
});

test('the verdict reads as a sentence', () => {
  const [right] = judge(ring).slots;
  assert.equal(verdictTail(right), 'against your right ring');
  assert.equal(verdictTail({ ...right, verdict: 'better' }), 'than your right ring');
  assert.equal(verdictTail({ ...right, replacing: undefined }), 'for your empty right ring slot');
  assert.deepEqual(judge({ error: 'Path of Building doesn\'t know this item.' }).error, 'Path of Building doesn\'t know this item.');
});
