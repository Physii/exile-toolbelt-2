import test from 'node:test';
import assert from 'node:assert/strict';
import { alertTitle, emptyAlerts, priceAlerts } from '../src/shared/alerts.ts';
import type { Watched } from '../src/shared/types.ts';

const divine: Watched = { type: 'Currency', name: 'Divine Orb' };
const ring: Watched = { type: 'UniqueAccessory', name: 'Ventor\'s Gamble', detail: 'Gold Ring' };
const prices = (table: Record<string, number | undefined>) => (w: Watched) => table[w.name];

test('the first price is only remembered, and a big enough move alerts once', () => {
  let { state, alerts } = priceAlerts([divine, ring], prices({ 'Divine Orb': 400, 'Ventor\'s Gamble': 50 }), emptyAlerts(), 10, 'Dawn', 1);
  assert.equal(alerts.length, 0);
  // 8% up: not yet. The baseline stays, so small moves can add up.
  ({ state, alerts } = priceAlerts([divine, ring], prices({ 'Divine Orb': 432, 'Ventor\'s Gamble': 50 }), state, 10, 'Dawn', 2));
  assert.equal(alerts.length, 0);
  ({ state, alerts } = priceAlerts([divine, ring], prices({ 'Divine Orb': 448, 'Ventor\'s Gamble': 40 }), state, 10, 'Dawn', 3, 448));
  assert.deepEqual(alerts.map(alertTitle), ['Divine Orb up 12%', 'Ventor\'s Gamble (Gold Ring) down 20%']);
  assert.deepEqual(alerts[0], { name: 'Divine Orb', from: 400, to: 448, at: 3, divine: 448 });
  // The next move counts from the price that alerted, so the same move doesn't alert again.
  ({ state, alerts } = priceAlerts([divine, ring], prices({ 'Divine Orb': 450, 'Ventor\'s Gamble': 40 }), state, 10, 'Dawn', 4));
  assert.equal(alerts.length, 0);
  assert.equal(state.recent.length, 2);
});

test('no price keeps the old baseline, and unwatched items are forgotten', () => {
  let { state } = priceAlerts([divine, ring], prices({ 'Divine Orb': 400, 'Ventor\'s Gamble': 50 }), emptyAlerts(), 10, 'Dawn', 1);
  ({ state } = priceAlerts([divine, ring], prices({ 'Divine Orb': 400 }), state, 10, 'Dawn', 2));
  assert.equal(state.baselines['UniqueAccessory|Ventor\'s Gamble|Gold Ring'], 50);
  ({ state } = priceAlerts([divine], prices({ 'Divine Orb': 400 }), state, 10, 'Dawn', 3));
  assert.deepEqual(Object.keys(state.baselines), ['Currency|Divine Orb|']);
});

test('while alerts are off the baseline follows the price, so turning them on starts fresh', () => {
  let { state, alerts } = priceAlerts([divine], prices({ 'Divine Orb': 400 }), emptyAlerts(), 0, 'Dawn', 1);
  ({ state, alerts } = priceAlerts([divine], prices({ 'Divine Orb': 600 }), state, 0, 'Dawn', 2));
  assert.equal(alerts.length, 0);
  ({ state, alerts } = priceAlerts([divine], prices({ 'Divine Orb': 610 }), state, 5, 'Dawn', 3));
  assert.equal(alerts.length, 0);
});

test('a new league starts over', () => {
  let { state } = priceAlerts([divine], prices({ 'Divine Orb': 400 }), emptyAlerts(), 10, 'Standard', 1);
  ({ state } = priceAlerts([divine], prices({ 'Divine Orb': 400 }), state, 10, 'Standard', 2));
  const next = priceAlerts([divine], prices({ 'Divine Orb': 100 }), { ...state, recent: [{ name: 'X', from: 1, to: 2, at: 0 }] }, 10, 'Dawn', 3);
  assert.equal(next.alerts.length, 0);
  assert.deepEqual(next.state.recent, []);
  assert.equal(next.state.league, 'Dawn');
});
