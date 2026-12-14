import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import {
  atLeast, between, buildRegex, canBeOn, EXAMPLES, labelOf, MAX_SEARCH, newState, readState, saveState, TARGETS, wouldMatch,
  type RegexData, type RegexOption, type RegexState,
} from '../src/shared/regex.ts';

const data = JSON.parse(fs.readFileSync('static/regex-data.json', 'utf8')) as RegexData;
const build = (target: string, more: Partial<RegexState> = {}) => buildRegex(newState(target, more), data);
const one = (target: string, more: Partial<RegexState> = {}) => {
  const { searches, problems } = build(target, more);
  assert.deepEqual(problems, []);
  assert.equal(searches.length, 1);
  return searches[0];
};
/** Replaces each # with a number, the way normal and advanced descriptions show it. */
const plain = (text: string, n = 37) => text.replaceAll('#', String(n));
const advanced = (text: string, n = 37) => text.replaceAll('#', `${n}(${n - 1}-${n + 3000})`);

test('number ranges match every number from the lowest up, and none below it', () => {
  for (const min of [1, 2, 5, 9, 10, 11, 20, 35, 84, 89, 90, 99, 100, 101, 110, 120, 199, 250, 900, 999, 1000, 1500]) {
    const digits = 4;
    const re = new RegExp(`^(${atLeast(min, digits)})$`);
    for (let n = 1; n < 3000; n++) assert.equal(re.test(String(n)), n >= min, `${n} for ${min}: ${re}`);
  }
  assert.equal(atLeast(84), '8[4-9]|9\\d|\\d{3}');
  assert.equal(atLeast(84, 2), '8[4-9]|9\\d');
  for (const [a, b] of [[1, 17], [14, 16], [16, 17], [9, 11], [17, 17], [1, 9]]) {
    const re = new RegExp(`^(${between(a, b)})$`);
    for (let n = 0; n < 30; n++) assert.equal(re.test(String(n)), n >= a && n <= b, `${n} for ${a}-${b}: ${re}`);
  }
});

for (const [id, pool] of Object.entries(data.pools)) {
  test(`${id}: every option finds itself and nothing else`, () => {
    assert.ok(pool.options.length > 5);
    const linesOf = (o: RegexOption) => [o.key, ...(o.more ?? [])];
    const wrong: string[] = [];
    pool.options.forEach((option, i) => {
      const re = new RegExp(option.match, 'im');
      const others = [...pool.noise, ...pool.options.flatMap((o, j) => (j === i ? [] : linesOf(o)))].join('\n');
      for (const show of [plain, advanced]) {
        if (!re.test(show(option.key))) wrong.push(`${option.match} misses ${show(option.key)}`);
        const hit = show(others).split('\n').find((l) => re.test(l));
        if (hit) wrong.push(`${option.match} (${option.key}) also finds ${hit}`);
      }
      if (option.match.length > 80) wrong.push(`${option.match} is long`);
    });
    assert.deepEqual(wrong.slice(0, 10), []);
  });

  test(`${id}: lowest values are exact and only count that option's number`, () => {
    const target = TARGETS.find((t) => t.pool === id)!;
    const wrong: string[] = [];
    pool.options.forEach((option, i) => {
      if (!option.value) return;
      const min = option.tiers![0][0];
      const search = one(target.id, { picks: { [option.key]: { min } } });
      for (const sign of ['', '+', '-']) {
        for (const show of [plain, advanced]) {
          const key = option.key.replace('#', `${sign}#`);
          if (!wouldMatch(search, show(key, min))) wrong.push(`${search} misses ${show(key, min)}`);
          if (min > 1 && wouldMatch(search, show(key, min - 1))) wrong.push(`${search} finds ${show(key, min - 1)}`);
        }
      }
      const others = [...pool.noise, ...pool.options.flatMap((o, j) => (j === i ? [] : [o.key]))].join('\n');
      for (const show of [plain, advanced]) {
        if (wouldMatch(search, show(others, 2900))) wrong.push(`${search} (${option.key}) finds another option`);
      }
    });
    assert.deepEqual(wrong.slice(0, 10), []);
  });
}

test('every builder has its data, and each option can be picked', () => {
  assert.equal(new Set(TARGETS.map((t) => t.id)).size, TARGETS.length);
  for (const target of TARGETS) {
    if (target.pool) assert.ok(data.pools[target.pool], target.id);
    assert.equal(new Set(target.filters.map((f) => f.id)).size, target.filters.length, target.id);
  }
  assert.match(data.source, /^repoe-fork\/repoe PoE 2 \d+\.\d+/);
  const boots = data.pools.boots.options.find((o) => o.key === '#% increased Movement Speed')!;
  assert.deepEqual(boots.tiers, [[35, 35], [30, 30], [25, 25], [20, 20], [15, 15], [10, 10]]);
  assert.ok(data.pools.waystones.options.length >= 25);
  assert.ok(data.pools.tablets.options.length >= 60);
  assert.ok(data.pools.runes.options.some((o) => labelOf(o) === 'Adept Rune'));
});

// A tier 15 waystone as PoE 2 copies it, with today's totals.
const WAYSTONE = (...mods: string[]) => ['Item Class: Waystones', 'Rarity: Rare', 'Blood Progression', 'Waystone (Tier 15)', '--------',
  'Revives Available: 0', 'Item Rarity: +15% (augmented)', 'Pack Size: +16% (augmented)', 'Monster Rarity: +25% (augmented)',
  'Monster Effectiveness: +26% (augmented)', 'Waystone Drop Chance: +95% (augmented)', '--------', 'Item Level: 82', '--------',
  '{ Prefix Modifier "Painful" (Tier: 1) }', ...mods, '--------',
  'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'].join('\r\n');
const RECOVERY = 'Players have #% less Recovery Rate of Life and Energy Shield';
const MAX_RES = '#% maximum Player Resistances';

test('waystone searches avoid bad modifiers, and nothing else', () => {
  const search = one('waystones', { picks: { [RECOVERY]: { avoid: true }, [MAX_RES]: { avoid: true } } });
  assert.match(search, /^"![^"]+"$/);
  assert.equal(wouldMatch(search, WAYSTONE(plain(RECOVERY, 20))), false);
  assert.equal(wouldMatch(search, WAYSTONE('-10(-10--10)% maximum Player Resistances')), false);
  assert.equal(wouldMatch(search, WAYSTONE('16(15-19)% increased Monster Damage')), true);
});

test('waystone totals and tiers', () => {
  const waystone = WAYSTONE('16% increased Monster Damage');
  for (const [filters, expected] of [
    [{ drops: '95' }, true], [{ drops: '96' }, false], [{ pack: '16' }, true], [{ pack: '17' }, false], [{ 'item-rarity': '15' }, true],
    [{ 'item-rarity': '16' }, false], [{ 'monster-rarity': '25' }, true], [{ effectiveness: '27' }, false], [{ revives: '1' }, false],
    [{ tier: '15' }, true], [{ tier: '16' }, false], [{ tier: '1', 'tier-max': '14' }, false], [{ 'tier-max': '15' }, true],
    [{ 'tier-max': '5' }, false], [{ rarity: 'rare' }, true], [{ rarity: 'unique' }, false], [{ corrupted: 'no' }, true],
    [{ corrupted: 'yes' }, false], [{ identified: 'yes' }, true], [{ identified: 'no' }, false],
  ] as [Record<string, string>, boolean][]) {
    assert.equal(wouldMatch(one('waystones', { filters }), waystone), expected, JSON.stringify(filters));
  }
  // A modifier's "(Tier: 1)" isn't the waystone's tier.
  assert.equal(wouldMatch(one('waystones', { filters: { tier: '1', 'tier-max': '1' } }), waystone), false);
  assert.equal(build('waystones', { filters: { tier: '16', 'tier-max': '3' } }).problems.length, 1);
});

test('tablets can be searched by their modifiers and uses left', () => {
  const tablet = (uses: number, ...mods: string[]) => ['Item Class: Tablet', 'Rarity: Rare', 'Eerie Writ', 'Ritual Tablet', '--------',
    'Tablet', '--------', 'Item Level: 79', '--------', `Adds Ritual Altars to a Map (implicit)`, `${uses} uses remaining (implicit)`, '--------', ...mods].join('\r\n');
  const xp = data.pools.tablets.options.find((o) => o.key === '#% increased Experience gain in Map')!;
  const search = one('tablets', { picks: { [xp.key]: { min: 15 } }, filters: { uses: '5' } });
  assert.equal(wouldMatch(search, tablet(10, '17(12-18)% increased Experience gain in Map')), true);
  assert.equal(wouldMatch(search, tablet(10, '13% increased Experience gain in Map')), false);
  assert.equal(wouldMatch(search, tablet(1, '17% increased Experience gain in Map')), false);
});

test('gear can need any or all of several mods, with lowest values', () => {
  const picks = { '#% increased Movement Speed': { min: 30 }, '# to maximum Life': { min: 85 }, '#% to Fire Resistance': {} };
  const boots = (speed: string, life: string, fire = '') => `Rarity: Rare\n${speed} increased Movement Speed\n${life} to maximum Life\n${fire}`;
  const any = one('boots', { picks });
  const all = one('boots', { picks, need: 'all' });
  const great = boots('35(31-35)%', '+99(85-99)', '+40% to Fire Resistance');
  assert.deepEqual([wouldMatch(any, great), wouldMatch(all, great)], [true, true]);
  const slow = boots('25%', '+85(85-99)', '+12% to Fire Resistance');
  assert.deepEqual([wouldMatch(any, slow), wouldMatch(all, slow)], [true, false]);
  // The top of a range doesn't count as the roll.
  assert.equal(wouldMatch(any, boots('25(25-35)%', '+80(80-99)')), false);
});

test('sockets', () => {
  const item = (sockets: string) => `Item Class: Body Armours\nRarity: Rare\nDoom Shelter\nSoldier Cuirass\nSockets: ${sockets} \nItem Level: 80`;
  const search = one('body', { filters: { sockets: '2' } });
  for (const s of ['S S', 'S S S']) assert.ok(wouldMatch(search, item(s)), s);
  assert.ok(!wouldMatch(search, item('S')));
});

test('several names share text without finding any others', () => {
  for (const id of ['essences', 'runes', 'omens', 'soul-cores', 'gems', 'currency']) {
    const { options } = data.pools[id];
    for (const start of [0, 3]) {
      const wanted = options.filter((_, i) => i % 5 === start).slice(0, 40);
      const { searches, problems } = build(id, { picks: Object.fromEntries(wanted.map((o) => [o.key, {}])) });
      assert.deepEqual(problems, []);
      const separate = wanted.map((o) => o.match).join('|').length;
      assert.ok(searches.join('').length <= separate + searches.length * 2 + 2, id);
      for (const s of searches) assert.ok(s.length <= MAX_SEARCH, `${id}: ${s.length}`);
      for (const option of options) {
        const text = [plain(option.key), ...(option.more ?? []).map((l) => plain(l))].join('\n');
        const found = searches.some((s) => wouldMatch(s, text));
        assert.equal(found, wanted.includes(option), `${id}: ${option.key}`);
      }
    }
  }
});

test('avoiding many waystone modifiers fits in one search and leaves every other waystone alone', () => {
  const { options } = data.pools.waystones.options ? data.pools.waystones : { options: [] };
  const avoided = options.filter((o) => /less Recovery|maximum Player Resistances|Penetrates|less Cooldown|reduced Flask|Extra Damage from Critical|less effect of Curses/.test(o.key));
  assert.ok(avoided.length >= 6, String(avoided.length));
  const search = one('waystones', { picks: Object.fromEntries(avoided.map((o) => [o.key, { avoid: true }])) });
  assert.ok(search.length <= MAX_SEARCH, `${search.length}`);
  for (const option of options) {
    for (const show of [plain, advanced]) assert.equal(wouldMatch(search, WAYSTONE(show(option.key))), !avoided.includes(option), option.key);
  }
});

test('long searches are split only when any wanted pick will do', () => {
  const picks = Object.fromEntries(data.pools.jewels.options.slice(0, 80).map((o) => [o.key, {}]));
  const any = build('jewels', { picks, filters: { corrupted: 'no' } });
  assert.ok(any.searches.length > 1);
  assert.deepEqual(any.problems, []);
  assert.ok(any.searches.every((s) => s.length <= MAX_SEARCH && s.endsWith('" !corrupted')));
  const all = build('jewels', { picks, need: 'all' });
  assert.equal(all.searches.length, 1);
  assert.match(all.problems[0], /characters too long/);
  assert.match(build('custom', { extra: 'x'.repeat(260) }).problems[0], /10 characters too long/);
});

test('saved searches can be read back, and bad ones are refused', () => {
  const state = newState('waystones', { need: 'all', picks: { [RECOVERY]: { avoid: true }, x: { min: 5 } }, filters: { tier: '16' }, extra: '"a"' });
  assert.deepEqual(readState(saveState(state)), state);
  for (const bad of ['', '{', '[]', 'null', '{"target":"nope"}', '{"target":"maps"}']) assert.equal(readState(bad), undefined, bad);
  assert.deepEqual(readState('{"target":"waystones","picks":{"a":{"min":-2,"avoid":"yes"},"b":null},"filters":{"tier":5},"extra":7}'),
    newState('waystones', { picks: { a: {}, b: {} } }));
  assert.match(build('waystones', { picks: { 'An old modifier': {} } }).problems[0], /aren't in the game data any more, .*An old modifier/);
  assert.deepEqual(buildRegex(newState('custom', { extra: ' "two sockets" ' })), { searches: ['"two sockets"'], problems: [] });
});

test('the examples work', () => {
  for (const [file, state] of EXAMPLES) {
    const { searches, problems } = buildRegex(state, data);
    assert.deepEqual([searches.length, problems], [1, []], file);
  }
});

test('choosing a tablet\'s type lists only what can roll on it, and makes the search shorter', () => {
  const pool = data.pools.tablets;
  const breach = pool.kinds!.find((k) => k.label === 'Breach Tablet')!;
  assert.equal(breach.match, '"breach tablet"');
  const sections = new Set(pool.options.filter((o) => canBeOn(o, breach)).map((o) => o.section));
  assert.ok(sections.has('Breach tablets'));
  for (const other of ['Expedition tablets', 'Delirium tablets', 'Ritual tablets', 'Overseer tablets', 'Abyss tablets', 'Temple tablets']) {
    assert.ok(!sections.has(other), other);
  }

  const picks = Object.fromEntries(pool.options.filter((o) => o.section === 'Breach tablets').map((o) => [o.key, {}]));
  const within = one('tablets', { picks, filters: { kind: breach.id } });
  assert.ok(within.endsWith(` ${breach.match}`), within);
  const wants = within.slice(0, -breach.match!.length - 1);
  // The terms still only match the picks, among everything that can be on a Breach Tablet.
  for (const o of pool.options.filter((o) => canBeOn(o, breach) && !picks[o.key])) assert.ok(!wouldMatch(wants, o.key.replace(/#/g, '1')), o.key);
  for (const key of Object.keys(picks)) assert.ok(wouldMatch(wants, key.replace(/#/g, '1')), key);

  const ritual = pool.options.find((o) => o.section === 'Ritual tablets')!;
  const off = build('tablets', { picks: { [ritual.key]: {} }, filters: { kind: breach.id } });
  assert.match(off.problems[0], /can't be on Breach Tablet/);
});

test('gear, flasks and jewels have types too', () => {
  const types = (pool: string) => data.pools[pool].kinds!.map((k) => k.label);
  assert.ok(types('body').includes('Evasion and Energy Shield'));
  assert.deepEqual(types('shields'), ['Armour', 'Armour and Evasion', 'Armour and Energy Shield']);
  assert.ok(types('one-handed').includes('Spears') && types('two-handed').includes('Talismans'), types('one-handed').join());
  assert.equal(data.pools.flasks.kinds!.find((k) => k.id === 'LifeFlask')!.match, '"class: life flasks"');
  assert.ok(types('jewels').includes('Time-Lost Ruby'));
  // Armour types can't be told from the item's text, and "ruby" is also in "Time-Lost Ruby", so these only shorten the list.
  for (const pool of ['body', 'jewels']) assert.ok(data.pools[pool].kinds!.every((k) => !k.match), pool);
  const kind = (id: string) => data.pools.body.kinds!.find((k) => k.id === id)!;
  const es = data.pools.body.options.find((o) => o.key === '#% increased Energy Shield')!;
  assert.deepEqual([canBeOn(es, kind('dex_armour')), canBeOn(es, kind('int_armour')), canBeOn(es)], [false, true, true]);
});
