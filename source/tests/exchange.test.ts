import test from 'node:test';
import assert from 'node:assert/strict';
import { convert, priceNote, ratio } from '../src/shared/exchange.ts';

test('converts between currencies at their prices', () => {
  assert.ok(Math.abs(convert(3, 449.6, 1) - 1348.8) < 1e-9); // 3 divines in exalts
  assert.equal(convert(900, 1, 450), 2);
});

test('finds small whole numbers for an exchange rate', () => {
  assert.deepEqual(ratio(449.6), [1, 450]);
  assert.deepEqual(ratio(1 / 449.6), [450, 1]); // exalts for a divine, the other way round
  const [give, get] = ratio(4.39);
  assert.ok(Math.abs(get / give - 4.39) / 4.39 < 0.01, `${give}:${get}`);
  assert.ok(give <= 1000 && get <= 1000);
  const [g2, r2] = ratio(1 / 41.8); // runes for exalts, the other way round
  assert.ok(Math.abs(r2 / g2 - 1 / 41.8) / (1 / 41.8) < 0.02, `${g2}:${r2}`);
  assert.deepEqual(ratio(0), [0, 0]);
});

test('writes price notes in exalts, divines or a fraction', () => {
  assert.equal(priceNote(12.4, 450), '~b/o 12 exalted');
  assert.equal(priceNote(12.4, 450, true), '~b/o 11 exalted');
  assert.equal(priceNote(675, 450), '~b/o 1.5 divine');
  assert.equal(priceNote(440, 450), '~b/o 1 divine'); // close enough to a divine to ask for one
  assert.equal(priceNote(0.25, 450), '~b/o 1/4 exalted');
  assert.equal(priceNote(0, 450), undefined);
});
