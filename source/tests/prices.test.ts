import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { loadList, resetLists } from '../src/shared/ninja.ts';
import { divinePrice, exchangeRows, iconUrl, stashRows } from '../src/shared/rows.ts';

const realFetch = globalThis.fetch;
const MINUTE = 60 * 1000;
beforeEach(() => {
  resetLists();
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
});
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
});

/** Stands in for poe.ninja and records what was asked for. */
function fakeNinja(answer: (n: number) => Response | Promise<Response>) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  globalThis.fetch = (async (url: string, options: RequestInit) => {
    asked.push({ url, headers: options.headers as Record<string, string> });
    return answer(asked.length);
  }) as typeof fetch;
  return asked;
}
const fresh = (data: unknown, age = 0) => Response.json(data, {
  headers: { 'Cache-Control': 'public, max-age=1800, stale-while-revalidate=300', Age: String(age), ETag: 'W/abc' },
});

test('a list is kept until poe.ninja\'s copy expires, then only downloaded if it changed', async () => {
  const asked = fakeNinja((n) => (n === 1 ? fresh({ n }, 1200)
    : new Response(null, { status: 304, headers: { 'Cache-Control': 'max-age=1800', ETag: 'W/abc' } })));
  const [first, same] = await Promise.all([loadList('/leagues'), loadList('/leagues')]);
  assert.equal(first, same);
  assert.equal(first.time, Date.now() - 20 * MINUTE);
  assert.equal(asked[0].headers['User-Agent'], 'ExileToolbelt2/0.1 (contact: https://github.com/Physii/exile-toolbelt-2)');
  mock.timers.tick(10 * MINUTE - 1);
  await loadList('/leagues');
  assert.equal(asked.length, 1);
  mock.timers.tick(1);
  const again = await loadList('/leagues');
  assert.equal(asked[1].headers['If-None-Match'], 'W/abc');
  assert.deepEqual(again.data, { n: 1 });
  assert.equal(again.until, Date.now() + 30 * MINUTE);
});

test('lists download one at a time', async () => {
  let running = 0;
  let most = 0;
  fakeNinja(async () => {
    most = Math.max(most, ++running);
    await new Promise((done) => { setImmediate(done); });
    running--;
    return fresh({});
  });
  await Promise.all(['/a', '/b', '/c'].map(loadList));
  assert.equal(most, 1);
});

test('everything stops for a while when poe.ninja refuses a request', async () => {
  const asked = fakeNinja((n) => (n === 1 ? fresh({ old: true }) : new Response('', { status: 429, headers: { 'Retry-After': '600' } })));
  await loadList('/a');
  await assert.rejects(loadList('/b'), /refused a request/);
  await assert.rejects(loadList('/c'), /Try again in 10 minutes/);
  assert.equal(asked.length, 2);
  mock.timers.tick(10 * MINUTE);
  await assert.rejects(loadList('/b'), /refused a request/);
  assert.equal(asked.length, 3);
});

test('the last prices stay when poe.ninja can\'t be reached', async () => {
  fakeNinja((n) => {
    if (n > 1) throw new Error('offline');
    return fresh({ old: true });
  });
  await loadList('/a');
  mock.timers.tick(31 * MINUTE);
  const entry = await loadList('/a');
  assert.deepEqual([entry.data, entry.retryAt > Date.now()], [{ old: true }, true]);
  await assert.rejects(loadList('/b'), /Can't reach poe.ninja/);
});

test('PoE 2 prices are kept in Exalted Orbs, with the Divine price beside them', () => {
  // poe.ninja's PoE 2 lists price everything in Divine Orbs, and give the Exalted rate.
  const currency = {
    core: { items: [{ id: 'divine', name: 'Divine Orb', image: '/divine.png' }], primary: 'divine', rates: { exalted: 450, chaos: 12 } },
    lines: [{ id: 'divine', primaryValue: 1, volumePrimaryValue: 9000, sparkline: { totalChange: 2, data: [1, 2] } }],
    items: [{ id: 'adept-rune', name: 'Adept Rune', image: '/rune.png' }],
  };
  assert.equal(divinePrice(currency), 450);
  assert.deepEqual(exchangeRows(currency, 450)[0], {
    name: 'Divine Orb', icon: 'https://web.poecdn.com/divine.png', chaos: 450, divine: 1, change: 2, spark: [1, 2],
    volume: 9000 * 450, lowConfidence: false,
  });
  const runes = { ...currency, lines: [{ id: 'adept-rune', primaryValue: 0.1, volumePrimaryValue: 0.2 }] };
  assert.deepEqual(exchangeRows(runes, 450).map((r) => [r.name, r.chaos, r.lowConfidence]), [['Adept Rune', 45, true]]);
  const [robe] = stashRows({ lines: [{ name: 'Temporalis', baseType: 'Silk Robe', primaryValue: 2, listingCount: 40 }] }, 450);
  assert.deepEqual([robe.chaos, robe.divine, robe.detail, robe.lowConfidence], [900, 2, 'Silk Robe', false]);
});

test('item pictures work as paths on GGG\'s image server and as poe.ninja\'s own addresses (PoE 2 1.0)', () => {
  assert.equal(iconUrl('/gen/image/divine.png'), 'https://web.poecdn.com/gen/image/divine.png');
  const ninja = 'https://assets.poe.ninja/poe2/items/stackablecurrency/vaalcatalyst.webp';
  assert.equal(iconUrl(ninja), ninja);
  assert.equal(iconUrl('https://web.poecdn.com/x.png'), 'https://web.poecdn.com/x.png');
  // Anything else would be blocked by the panel's security policy, so it isn't used.
  assert.equal(iconUrl('https://example.com/x.png'), undefined);
  assert.equal(iconUrl(undefined), undefined);
  assert.equal(exchangeRows({ lines: [{ id: 'v', primaryValue: 1 }], items: [{ id: 'v', name: 'Vaal Catalyst', image: ninja }] })[0].icon, ninja);
});
