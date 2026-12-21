// "I equipped this": an item from a price check or comparison goes into Toolbelt's copy of the character, so gear changes
// need no Path of Building import. PoB works the character out with it (static/pob/character.lua), and the Character tab
// shows it from the text the game copied. Pure, so it can be tested.
import { parseItem } from './item.ts';
import { weaponStats, type GearItem, type ModKind } from './character.ts';

/** Items equipped in Toolbelt since the last import, by GGG's slot name. */
export interface Equipped {
  /** The character they were equipped on. */
  name: string;
  /** When that character was imported. A new import starts again, since it has the gear as it is in game. */
  importedAt: number;
  items: Record<string, { text: string; at: number }>;
}

export const EQUIP_SLOTS = ['Weapon', 'Offhand', 'Weapon2', 'Offhand2', 'Helm', 'BodyArmour', 'Gloves', 'Boots', 'Amulet', 'Ring', 'Ring2', 'Belt'];

const SUFFIX: [RegExp, ModKind][] = [
  [/ \(implicit\)$/, 'implicit'], [/ \(rune\)$/, 'rune'], [/ \(enchant\)$/, 'enchant'], [/ \(desecrated\)$/, 'desecrated'],
  [/ \(fractured\)$/, 'fractured'], [/ \(crafted\)$/, 'crafted'],
];
/** Lines that are about the item rather than a mod. */
const NOT_MODS = /^(Item Level|Requires|Requirements|Level|Str|Dex|Int|Sockets|Quality|Stack Size|Note|Rarity|Item Class): |^(Corrupted|Unidentified|Mirrored|Unmodifiable|Split|Sanctified)$/;

/** Advanced copies (Ctrl+Alt+C) add "{ Prefix Modifier … }" lines and each roll's range, such as "+92(85-99)". */
const clean = (line: string) => line.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, '').replace(/\s+—\s+Unscalable Value$/, '').trim();

/** What the Character tab shows for an item from its copied text, in the slot it was equipped in. */
export function gearFromText(slot: string, text: string): GearItem | undefined {
  const item = parseItem(text);
  if (!item) return undefined;
  const sections = text.replace(/[\r​﻿]/g, '').trim().split(/\n-{4,}(?:\n|$)/)
    .map((s) => s.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('{')));
  const properties: GearItem['properties'] = [];
  const mods: GearItem['mods'] = [];
  let requirements: string | undefined;
  let itemClassSeen = false;
  const api: { name: string; values: [string, number][] }[] = [];
  for (const [index, lines] of sections.entries()) {
    if (index === 0) continue; // the name
    if (!itemClassSeen && index === 1 && lines.every((l) => /^[^:]+: .+$/.test(l))) {
      itemClassSeen = true;
      for (const l of lines) {
        const [, name, value] = /^([^:]+): (.+)$/.exec(l)!;
        const augmented = / \(augmented\)/.test(value);
        const shown = value.replace(/ \((augmented|unmet)\)/g, '');
        properties.push({ name, value: shown, ...(augmented && { augmented: true }) });
        api.push({ name, values: shown.split(', ').map((v) => [v, augmented ? 1 : 0]) });
      }
      continue;
    }
    if (lines[0]?.startsWith('Requires: ')) {
      requirements = lines[0].slice(10);
      continue;
    }
    if (lines[0] === 'Requirements:') {
      requirements = lines.slice(1).map((l) => l.replace(/^Level: (.*)$/, 'Level $1').replace(/^(\w+): (\d+)$/, '$2 $1')).join(', ');
      continue;
    }
    if (lines.every((l) => NOT_MODS.test(l))) continue;
    // A unique's flavour text: its last section of plain words, after its mods.
    if (item.rarity === 'Unique' && mods.some((m) => m.kind === 'explicit') && lines.every((l) => !/\d/.test(l) && !SUFFIX.some(([re]) => re.test(l)))
      && index === sections.length - 1 - (sections.at(-1)?.every((l) => NOT_MODS.test(l)) ? 1 : 0)) continue;
    for (const raw of lines) {
      if (NOT_MODS.test(raw)) continue;
      const kind = SUFFIX.find(([re]) => re.test(raw));
      const textOnly = clean(kind ? raw.replace(kind[0], '') : raw);
      if (textOnly) mods.push({ kind: kind?.[1] ?? 'explicit', text: textOnly });
    }
  }
  return {
    slot,
    name: item.name,
    base: item.baseType,
    rarity: item.rarity,
    ilvl: item.itemLevel,
    corrupted: item.corrupted || undefined,
    itemClass: item.itemClass || undefined,
    properties: properties.filter((p) => !/^(Item Class|Rarity)$/.test(p.name)),
    requirements,
    mods,
    weapon: /^(Weapon|Offhand)2?$/.test(slot) ? weaponStats(api) : undefined,
  };
}

/** The gear with the items equipped in Toolbelt in place of the imported ones. */
export function withEquipped(gear: GearItem[], equipped: Equipped | undefined): GearItem[] {
  if (!equipped) return gear;
  const out = gear.filter((g) => !equipped.items[g.slot]);
  for (const [slot, { text }] of Object.entries(equipped.items)) {
    const g = gearFromText(slot, text);
    if (g) out.push(g);
  }
  const order = (slot: string) => (EQUIP_SLOTS.includes(slot) ? EQUIP_SLOTS.indexOf(slot) : 100 + (Number(slot.replace(/\D/g, '')) || 0));
  return out.sort((a, b) => order(a.slot) - order(b.slot));
}
