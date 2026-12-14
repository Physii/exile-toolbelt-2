// Rebuilds static/regex-data.json: what each kind of PoE 2 item can have on it, and text that tells each one apart.
// Sources: RePoE's PoE 2 export (https://github.com/repoe-fork/repoe, MIT code; its game data belongs to Grinding Gear
// Games) for modifiers and descriptions, and Exiled Exchange 2 (MIT) for gem and bulk item names.
// Usage: npm run update-regex-data. Run it after a patch changes modifiers, and after npm run update-data, then npm test.
import fs from 'node:fs';
import { asLine, patterns, pieces } from '../src/shared/regex-match.ts';

const REPOE = 'https://repoe-fork.github.io/poe2';
const trade = JSON.parse(fs.readFileSync('static/trade-data.json', 'utf8'));
const ref = trade.source.split('@')[1].split(' ')[0];
async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: error ${res.status}`);
  return res.text();
}
const json = async (name) => JSON.parse(await get(`${REPOE}/${name}.min.json`));
const [version, allMods, baseItems, itemClasses, itemText, licence] = await Promise.all([
  get(`${REPOE}/version.txt`), json('mods'), json('base_items'), json('item_classes'),
  get(`https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/${ref}/renderer/public/data/en/items.ndjson`),
  get('https://raw.githubusercontent.com/repoe-fork/repoe/master/LICENSE.md'),
]);
const mods = Object.entries(allMods).filter(([id, m]) => m.text && !/Royale/.test(id)).map(([, m]) => m);
const bases = Object.values(baseItems).filter((b) => b.release_state !== 'unreleased' && !/UNUSED|DO NOT USE/.test(b.name));
const named = itemText.trim().split('\n').map((l) => JSON.parse(l));

// ---- Modifier text ----

const NUMBER = /[+-]?\(-?[\d.]+--?[\d.]+\)|(?<![\w.])[+-]?\d+(?:\.\d+)?/g;
/** "+(130-139) to maximum Life" becomes "# to maximum Life", its label and its roll. */
function readLine(line) {
  const ranges = [];
  const key = line.replace(NUMBER, (n) => {
    const [a, b] = [...n.replace(/^[+-](?=\()/, '').matchAll(/-?[\d.]+(?=-|\)|$)|[\d.]+/g)].map((m) => Math.abs(Number(m[0])));
    ranges.push([Math.min(a, b ?? a), Math.max(a, b ?? a)]);
    return '#';
  });
  const label = line.replace(NUMBER, (n) => (n[0] === '+' || n[0] === '-' ? `${n[0]}#` : '#'));
  return { key, label, range: ranges.length === 1 ? ranges[0] : undefined };
}
const linesOf = (mod) => mod.text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').replace(/\r/g, '').split('\n')
  .map((l) => l.trim()).filter(Boolean);

const isAffix = (m) => m.generation_type === 'prefix' || m.generation_type === 'suffix';
/** PoE uses the first tag that the item has. */
const canSpawn = (mod, tags) => (mod.spawn_weights.find((w) => tags.has(w.tag))?.weight ?? 0) > 0;

// ---- Text that's on every item, including labels from the advanced descriptions ----

const LABELS = [
  'Item Class:', 'Rarity: Normal', 'Rarity: Magic', 'Rarity: Rare', 'Rarity: Unique', 'Item Level: #', 'Quality: #%',
  'Requires: Level #, # Str, # Dex, # Int', 'Corrupted', 'Unidentified', 'Mirrored', 'Sanctified',
  'Prefix Modifier', 'Suffix Modifier', 'Implicit Modifier', 'Unique Modifier', 'Corruption Implicit Modifier',
  'Fractured Prefix Modifier', 'Fractured Suffix Modifier', 'Desecrated Prefix Modifier', 'Desecrated Suffix Modifier',
  'Unrevealed Desecrated Modifier', '(Tier: #)', 'Unscalable Value', '#% Increased', '(augmented)',
  '(implicit)', '(rune)', '(enchant)', '(fractured)', '(desecrated)', 'Fractured Item',
  // Modifier tags
  'Attribute, Life, Mana, Attack, Defences, Energy Shield, Physical, Damage, Elemental, Fire, Cold, Lightning, Chaos, Caster',
  'Speed, Block, Armour, Evasion, Minion, Flask, Gem, Critical, Drop, Resistance, Curse, Ailment, Aura, Resource',
];
const GEAR = [
  'Sockets: S S S', 'Armour: #', 'Evasion Rating: #', 'Energy Shield: #', 'Block chance: #%', 'Spirit: #',
  'Physical Damage: #-#', 'Elemental Damage: #-#', 'Fire Damage: #-#', 'Cold Damage: #-#', 'Lightning Damage: #-#',
  'Chaos Damage: #-#', 'Critical Hit Chance: #%', 'Attacks per Second: #', 'Reload Time: #', 'Grants Skill: Level #',
];

// ---- Pools ----

const KNOWN = { shortest: 5, anchorBelow: 0 };
const PARTLY = { shortest: 5, anchorBelow: 8 }; // the rest of the item's text isn't in the data
const pools = {};

/**
 * Finds text for each option. `options` maps a key to { label, more, ... }: `more` is the rest of that item's own
 * text, which other options must avoid. `noise` is text anything in this pool can have.
 */
function addPool(id, options, noise, rules, extra = {}) {
  const keys = [...options.keys()];
  const all = [...new Set(noise)].map(asLine).join('\n');
  const own = keys.map((key) => [key, ...(options.get(key).more ?? [])].map(asLine).join('\n'));
  const whole = `${all}\n${own.join('\n')}`;
  const count = (text, piece) => text.split(piece).length - 1;
  const out = [];
  const dropped = [];
  keys.forEach((key, i) => {
    const { label, more, tiers, ...rest } = options.get(key);
    const line = asLine(key);
    // Safe if it's nowhere except this option's own text.
    const isSafe = (piece) => !all.includes(piece) && count(whole, piece) === count(own[i], piece);
    // Patterns are regular expressions, so they're checked against the text itself, without the ^ and $ marks.
    const others = () => [...new Set(noise), ...keys.flatMap((k, j) => (j === i ? [] : [k, ...(options.get(k).more ?? [])]))]
      .join('\n').toLowerCase();
    const fits = (p, text) => new RegExp(p, 'm').test(text);
    const match = pieces(line, rules).find(isSafe) ?? (rules.anchorBelow ? undefined
      : patterns(line).find((p) => fits(p, key.toLowerCase()) && !fits(p, others())));
    if (!match) {
      dropped.push(label);
      return;
    }
    // For a minimum value: the text straight after the number, and before it if that isn't enough.
    let value;
    const parts = line.split('#');
    if (tiers && parts.length === 2) {
      const after = parts[1]; // ends with $, for when nothing shorter is enough
      for (const before of ['', parts[0]]) {
        for (let n = 2; n <= after.length && !value; n++) {
          const tail = after.slice(0, n);
          if (/^[a-z0-9'% ,-]+\$?$/.test(tail) && !tail.endsWith(' ') && isSafe(`${before}#${tail}`)) value = [before, tail];
        }
        if (value || !/^\^[a-z0-9'% ,-]*$/.test(before || parts[0])) break;
      }
    }
    out.push({ key, ...(label !== key && { label }), match, ...(more?.length && { more }), ...rest, ...(value && { value, tiers }) });
  });
  pools[id] = { left: dropped, options: out, noise: [...new Set(noise)], ...rules, ...extra };
  console.log(`${id}: ${out.length} options${dropped.length ? `, left out ${dropped.length}: ${dropped.slice(0, 12).join(' / ')}` : ''}`);
}

/**
 * Makes one option for each line of text, because that's what PoE searches. `groups` is [section, modifiers].
 * `extra.kinds` are the types of item in the pool, such as a tablet's kind, each with the tag sets of its bases. Each
 * option lists the types it can be on, so choosing one leaves out modifiers that can't be there. A type has a search
 * term (`match`), or a line of its own text (`line`) to find one in, or neither, when nothing on the item shows the
 * type for certain.
 */
function modPool(id, groups, noise, extra) {
  const options = new Map();
  const names = new Set();
  const kinds = extra?.kinds ?? [];
  for (const [section, list] of groups) {
    for (const mod of list) {
      if (mod.name) names.add(mod.name);
      const lines = linesOf(mod);
      const onKinds = kinds.filter((k) => k.tags.some((tags) => canSpawn(mod, tags))).map((k) => k.id);
      for (const text of lines) {
        const { key, label, range } = readLine(text);
        if (extra?.skip?.test(key)) {
          noise.push(key);
          continue;
        }
        if (!options.has(key)) options.set(key, { label, section: section(mod), ranges: new Map(), kinds: new Set() });
        for (const kind of onKinds) options.get(key).kinds.add(kind);
        if (range && range.every(Number.isInteger)) {
          // Tiers come from the modifier with this line alone and the most tiers, not from hybrids.
          const family = `${lines.length === 1 && isAffix(mod) ? 'a' : 'b'}${mod.generation_type}${mod.type}`;
          const { ranges } = options.get(key);
          if (!ranges.has(family)) ranges.set(family, []);
          ranges.get(family).push(range);
        }
      }
    }
  }
  for (const option of options.values()) {
    const families = [...option.ranges].sort(([a, x], [b, y]) => a[0].localeCompare(b[0]) || y.length - x.length);
    const tiers = [...new Map((families[0]?.[1] ?? []).map((r) => [r.join(), r])).values()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    delete option.ranges;
    if (tiers.length) option.tiers = tiers;
    // Leave it out when it can be on every type, or when the tags can't say (it then shows for every type).
    if (option.kinds.size && option.kinds.size < kinds.length) option.kinds = [...option.kinds];
    else delete option.kinds;
  }
  const { skip: _skip, kinds: _kinds, ...rest } = extra ?? {};
  const allNoise = [...noise, ...names];
  if (kinds.length) rest.kinds = kinds.map((k) => ({ id: k.id, label: k.label, ...(k.group && { group: k.group }), ...kindMatch(k, kinds, allNoise, options) }));
  addPool(id, options, allNoise, KNOWN, rest);
  if (!kinds.length) return;
  const counts = kinds.map((k) => [...options.values()].filter((o) => !o.kinds || o.kinds.includes(k.id)).length);
  console.log(`  ${kinds.length} types, ${Math.min(...counts)} to ${Math.max(...counts)} options each, ${rest.kinds.filter((k) => !k.match).length} without a search term`);
}

/** A type's search term: the one it was given, or the shortest piece of its own line that nothing else has. */
function kindMatch(kind, kinds, noise, options) {
  if (kind.match) return { match: kind.match };
  if (!kind.line) return {};
  const list = [...kinds.filter((k) => k !== kind && k.line).map((k) => k.line), ...noise, ...[...options.keys()]];
  const others = list.map(asLine).join('\n');
  const line = asLine(kind.line);
  // A plain piece, or failing that a pattern that runs across the number, or one from just before it (`near`).
  const fits = (p, text) => new RegExp(p, 'm').test(text);
  const parts = line.split('#');
  const near = kind.near && parts.length === 2 ? [`${kind.near}\\S+${parts[1]}`] : [];
  const piece = pieces(line, KNOWN).find((p) => !others.includes(p))
    ?? [...patterns(line), ...near].find((p) => fits(p, kind.line.toLowerCase()) && !fits(p, list.join('\n').toLowerCase()));
  if (!piece) console.warn(`  ${kind.label}: no search term`);
  return piece ? { match: `"${piece}"` } : {};
}

/** A type for each item class, found by the "Item Class:" line. */
const classKinds = (classes) => classes.map((c) => ({
  id: c, label: itemClasses[c]?.name ?? c, match: `"class: ${(itemClasses[c]?.name ?? c).toLowerCase()}"`,
  tags: bases.filter((b) => b.item_class === c).map((b) => new Set(b.tags)),
}));
/** Armour types, by the defence tag on their bases. Nothing on the item text shows it for certain, so no search term. */
const DEFENCES = [['str_armour', 'Armour'], ['dex_armour', 'Evasion'], ['int_armour', 'Energy Shield'], ['str_dex_armour', 'Armour and Evasion'],
  ['str_int_armour', 'Armour and Energy Shield'], ['dex_int_armour', 'Evasion and Energy Shield'], ['str_dex_int_armour', 'Armour, Evasion and Energy Shield']];
const defenceKinds = (classes) => DEFENCES.map(([tag, label]) => ({
  id: tag, label, tags: bases.filter((b) => classes.includes(b.item_class) && b.tags.includes(tag)).map((b) => new Set(b.tags)),
})).filter((k) => k.tags.length);
/** A type for each base. `match` says whether its name can find it: "Ruby" is also part of "Time-Lost Ruby". */
const baseKinds = (names, { label = (n) => n, match = true } = {}) => names.map((name) => ({
  id: name, label: label(name), ...(match && { match: `"${name.toLowerCase()}"` }),
  tags: bases.filter((b) => b.name === name).map((b) => new Set(b.tags)),
}));

const affixSection = (m) => (m.generation_type === 'prefix' ? 'Prefixes' : 'Suffixes');

// Waystones. Each modifier also has bonus lines, which PoE adds up into the waystone's own totals, such as
// "Waystone Drop Chance: +95%". Those are searched with the totals instead.
const BONUS = /^(#% more (Waystones found in Area|Rarity of Items found in this Area|Pack size|Magic and Rare Monsters)|Monsters have #% more Effectiveness|Rare Monsters have #% more chance of Monster Modifiers)$/i;
const waystoneMods = mods.filter((m) => m.domain === 'area' && isAffix(m) && m.spawn_weights.some((w) => w.weight > 0 && /^map_key_/.test(w.tag)));
modPool('waystones', [[affixSection, waystoneMods]], [
  ...LABELS, 'Waystone (Tier #)', 'Revives Available: #', 'Item Rarity: #%', 'Pack Size: #%', 'Monster Rarity: #%',
  'Monster Effectiveness: #%', 'Waystone Drop Chance: #%', 'Magic Monsters: #%', 'Rare Monsters: #%',
  'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.',
  ...mods.filter((m) => m.domain === 'area' && m.generation_type === 'corrupted').flatMap((m) => linesOf(m).map((l) => readLine(l).key)),
], { skip: BONUS, share: true });

// Precursor tablets. Most modifiers can be on any tablet; the rest only on one kind.
const TABLET_KINDS = {
  tower_augment_breach: 'Breach tablets', tower_augment_expedition: 'Expedition tablets', tower_augment_delirium: 'Delirium tablets',
  tower_augment_ritual: 'Ritual tablets', tower_augment_map_boss: 'Overseer tablets', tower_augment_abyss: 'Abyss tablets',
  tower_augment_incursion: 'Temple tablets',
};
const tabletMods = mods.filter((m) => m.domain === 'tablet' && isAffix(m) && m.spawn_weights.some((w) => w.weight > 0));
const tabletSection = (m) => TABLET_KINDS[m.spawn_weights.find((w) => w.weight > 0)?.tag] ?? `Any tablet: ${affixSection(m).toLowerCase()}`;
modPool('tablets', [[tabletSection, tabletMods]], [
  ...LABELS, 'Tablet', '# uses remaining', '# use remaining', 'Can be used in a personal Map Device to add modifiers to a Map.',
  ...bases.filter((b) => b.item_class === 'TowerAugmentation').map((b) => b.name),
  ...mods.filter((m) => m.domain === 'tablet' && m.generation_type === 'unique').flatMap((m) => linesOf(m).map((l) => readLine(l).key)),
], { share: true, kinds: baseKinds(bases.filter((b) => b.item_class === 'TowerAugmentation').map((b) => b.name)) });

// Gear
const SLOTS = {
  boots: ['Boots'], gloves: ['Gloves'], helmets: ['Helmet'], body: ['Body Armour'], shields: ['Shield', 'TowerShield', 'Targe', 'CrestShield'], bucklers: ['Buckler'],
  foci: ['Focus'], belts: ['Belt'], rings: ['Ring'], amulets: ['Amulet'], quivers: ['Quiver'], bows: ['Bow'], crossbows: ['Crossbow'],
  wands: ['Wand'], staves: ['Staff'], sceptres: ['Sceptre'],
  'one-handed': ['One Hand Sword', 'One Hand Axe', 'One Hand Mace', 'Claw', 'Dagger', 'Spear', 'Flail'],
  'two-handed': ['Two Hand Sword', 'Two Hand Axe', 'Two Hand Mace', 'Warstaff', 'Talisman'],
};
const classTags = (classes) => {
  const sets = new Map();
  for (const b of bases) if (classes.includes(b.item_class)) sets.set(b.tags.join(), new Set(b.tags));
  return [...sets.values()];
};
const itemMods = mods.filter((m) => m.domain === 'item');
const desecrated = mods.filter((m) => m.domain === 'desecrated' && isAffix(m));
/** Modifiers from other sources, such as essences and corruption, can be on any gear. */
const otherGear = [...new Set(mods.filter((m) => m.domain === 'item' && (m.is_essence_only || m.generation_type === 'corrupted'))
  .flatMap((m) => linesOf(m).map((l) => readLine(l).key)))];
const allGear = [];
for (const [id, classes] of Object.entries(SLOTS)) {
  const tagSets = classTags(classes);
  if (!tagSets.length) throw new Error(`No bases for ${id}`);
  const ordinary = itemMods.filter((m) => isAffix(m) && !m.is_essence_only && tagSets.some((tags) => canSpawn(m, tags)));
  const dark = desecrated.filter((m) => tagSets.some((tags) => canSpawn(m, tags)) && !ordinary.includes(m));
  const groups = [[affixSection, ordinary], [() => 'Desecrated', dark]];
  allGear.push(...ordinary);
  const keys = new Set(groups.flatMap(([, list]) => list.flatMap((m) => linesOf(m).map((l) => readLine(l).key))));
  const noise = [
    ...LABELS, ...GEAR, ...bases.filter((b) => classes.includes(b.item_class)).map((b) => b.name), ...otherGear,
  ].filter((l) => l && !keys.has(l));
  // Armour by its defences, and weapon slots that hold more than one class by class.
  const armour = ['boots', 'gloves', 'helmets', 'body', 'shields', 'bucklers'].includes(id);
  const kinds = armour ? defenceKinds(classes) : classes.length > 1 ? classKinds(classes) : [];
  modPool(id, groups, noise, kinds.length > 1 ? { kinds } : undefined);
}
const anyKeys = new Set(allGear.flatMap((m) => linesOf(m).map((l) => readLine(l).key)));
modPool('gear', [[affixSection, [...new Set(allGear)]]], [
  ...LABELS, ...GEAR, ...otherGear.filter((k) => !anyKeys.has(k)),
  ...bases.filter((b) => Object.values(SLOTS).flat().includes(b.item_class)).map((b) => b.name),
]);

// Everything else with modifiers
const domainPool = (id, domain, classes, more = [], extra = undefined) => {
  const tagSets = classTags(classes);
  const list = mods.filter((m) => m.domain === domain && isAffix(m) && tagSets.some((tags) => canSpawn(m, tags)));
  modPool(id, [[affixSection, list]], [...LABELS, ...more, ...bases.filter((b) => classes.includes(b.item_class)).map((b) => b.name)], extra);
};
domainPool('flasks', 'flask', ['LifeFlask', 'ManaFlask'], [
  'Recovers # Life over # Seconds', 'Recovers # Mana over # Seconds', 'Consumes # of # Charges on use', 'Currently has # Charges',
  'Right click to drink. Can only hold charges while in belt. Refill at Wells or by killing monsters.',
], { kinds: classKinds(['LifeFlask', 'ManaFlask']) });
domainPool('charms', 'flask', ['UtilityFlask'], [
  'Lasts # Seconds', 'Consumes # of # Charges on use', 'Currently has # Charges',
  'Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.',
]);
domainPool('jewels', 'misc', ['Jewel'], ['Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.'], {
  kinds: baseKinds(bases.filter((b) => b.item_class === 'Jewel' && b.name !== 'Timeless Jewel').map((b) => b.name), { match: false }),
});

// ---- Pools of names ----

const describe = new Map();
for (const b of bases) {
  const { description = '', directions = '' } = b.properties;
  const text = `${description}\n${directions}`.replace(/<[^>]*>/g, '').replace(/[{}]/g, '').replace(/\r/g, '')
    .replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');
  describe.set(b.name, text.split('\n').map((l) => l.trim().replace(/\d+/g, '#')).filter(Boolean));
}
const namePool = (id, names, rules, { groupOf, ...extra } = {}) => {
  const options = new Map([...new Set(names)].sort().map((name) => {
    // PoE search can't be relied on for accents, so these use the letters around them.
    const key = name.normalize('NFC').replace(/[^\x20-\x7e]/g, '#');
    return [key, { label: name, more: (describe.get(name) ?? []).filter((l) => l !== name), ...(groupOf && { section: groupOf(name) }) }];
  }));
  // Text that several of these share can't be one option's own.
  const seen = new Map();
  for (const o of options.values()) for (const l of new Set(o.more)) seen.set(l, (seen.get(l) ?? 0) + 1);
  const shared = [...seen].filter(([, n]) => n > 1).map(([l]) => l);
  for (const o of options.values()) o.more = o.more.filter((l) => seen.get(l) === 1);
  addPool(id, options, [...LABELS.slice(0, 2), 'Rarity: Currency', 'Stack Size: #/#', 'Currency', ...shared], rules, { share: true, names: true, ...extra });
};
const inSpace = (namespace) => named.filter((i) => i.namespace === namespace).map((i) => i.refName);
const gemKind = new Map(named.filter((i) => i.namespace === 'GEM').map((i) => [i.refName, i.craftable?.category ?? '']));
namePool('gems', inSpace('GEM'), PARTLY, { groupOf: (n) => (/Support/.test(gemKind.get(n)) ? 'Support gems' : /Meta/.test(gemKind.get(n)) ? 'Meta gems' : 'Skill gems') });

const bulk = Object.keys(trade.tags);
const KINDS = {
  essences: /Essence/, omens: /^Omen /, runes: /\bRune\b/, 'soul-cores': /Soul Core/, idols: /\bIdol\b/,
  catalysts: / Catalyst$/, emotions: /\bLiquid\b/,
};
const taken = new Set();
for (const [id, pattern] of Object.entries(KINDS)) {
  const names = bulk.filter((n) => pattern.test(n) && !taken.has(n));
  names.forEach((n) => taken.add(n));
  if (!names.length) console.warn(`${id}: none found`);
  else namePool(id, names, KNOWN);
}
const uniqueNames = new Set(inSpace('UNIQUE'));
namePool('currency', bulk.filter((n) => !taken.has(n) && !uniqueNames.has(n)), KNOWN);

const out = { source: `repoe-fork/repoe PoE 2 ${version.trim()} and ${trade.source}`, pools };
fs.writeFileSync('static/regex-data.json', JSON.stringify(out));
fs.writeFileSync('static/regex-data-LICENSE.txt', `static/regex-data.json is adapted from:
- RePoE: https://github.com/repoe-fork/repoe (licence below). The game text belongs to Grinding Gear Games.
- Exiled Exchange 2: https://github.com/Kvan7/Exiled-Exchange-2 (see trade-data-LICENSE.txt)

${licence}`);
console.log(`PoE 2 ${version.trim()}, ${Math.round(fs.statSync('static/regex-data.json').size / 1024)} KB`);
