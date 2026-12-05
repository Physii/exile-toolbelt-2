import test from 'node:test';
import assert from 'node:assert/strict';
import { addChecked, byValue } from '../src/shared/session.ts';
import type { CheckResult, Item } from '../src/shared/types.ts';

const item = (name: string, stack = 1, rarity = 'Currency'): Item => ({
  itemClass: 'Stackable Currency', rarity, name, baseType: name, sockets: 0, quality: 0, stack, corrupted: false, identified: true,
});
const result = (i: Item, chaos?: number): CheckResult => ({ item: i, exact: chaos ? [{ name: i.name, chaos }] : [], other: [], divineInChaos: 450 });

test('keeps priced checks, newest first, and the same item only once', () => {
  let list = addChecked([], result(item('Exalted Orb', 20), 1), 1);
  list = addChecked(list, result(item('Rare thing', 1, 'Rare')), 2); // no average price, so not kept
  list = addChecked(list, result(item('Divine Orb', 2), 450), 3);
  list = addChecked(list, result(item('Exalted Orb', 5), 1), 4);
  assert.deepEqual(list.map((c) => [c.name, c.stack]), [['Exalted Orb', 5], ['Divine Orb', 2]]);
  // Most valuable first, counting the whole stack.
  assert.deepEqual(byValue(list).map((c) => c.name), ['Divine Orb', 'Exalted Orb']);
  const many = Array.from({ length: 120 }, (_, n) => n).reduce((l, n) => addChecked(l, result(item(`X${n}`), 1), n), [] as ReturnType<typeof addChecked>);
  assert.equal(many.length, 100);
});
