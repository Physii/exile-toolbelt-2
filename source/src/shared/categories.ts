// poe.ninja's PoE 2 price lists, from https://poe.ninja/docs/api (checked 2026-12-05).
// PoE 2 currency comes from GGG's Currency Exchange (updated hourly), uniques from players' stashes.
import type { Category } from './types.ts';

export const CATEGORIES: Category[] = [
  { type: 'Currency', label: 'Currency', group: 'General', source: 'exchange' },
  { type: 'Fragments', label: 'Fragments', group: 'General', source: 'exchange' },
  { type: 'Runes', label: 'Runes', group: 'Crafting', source: 'exchange' },
  { type: 'SoulCores', label: 'Soul Cores', group: 'Crafting', source: 'exchange' },
  { type: 'Idols', label: 'Idols', group: 'Crafting', source: 'exchange' },
  { type: 'Essences', label: 'Essences', group: 'Crafting', source: 'exchange' },
  { type: 'Ritual', label: 'Omens', group: 'Crafting', source: 'exchange' },
  { type: 'Abyss', label: 'Abyssal Bones', group: 'Crafting', source: 'exchange' },
  { type: 'Breach', label: 'Catalysts', group: 'Crafting', source: 'exchange' },
  { type: 'Delirium', label: 'Liquid Emotions', group: 'Crafting', source: 'exchange' },
  { type: 'Expedition', label: 'Expedition', group: 'Crafting', source: 'exchange' },
  { type: 'Verisium', label: 'Verisium', group: 'Crafting', source: 'exchange' },
  { type: 'UncutGems', label: 'Uncut Gems', group: 'Gems', source: 'exchange' },
  { type: 'LineageSupportGems', label: 'Lineage Gems', group: 'Gems', source: 'exchange' },
  { type: 'PrecursorTablets', label: 'Precursor Tablets', group: 'Atlas', source: 'stash' },
  { type: 'UniqueTablets', label: 'Unique Tablets', group: 'Atlas', source: 'stash' },
  { type: 'UniqueWeapons', label: 'Unique Weapons', group: 'Equipment', source: 'stash' },
  { type: 'UniqueArmours', label: 'Unique Armours', group: 'Equipment', source: 'stash' },
  { type: 'UniqueAccessories', label: 'Unique Accessories', group: 'Equipment', source: 'stash' },
  { type: 'UniqueFlasks', label: 'Unique Flasks', group: 'Equipment', source: 'stash' },
  { type: 'UniqueCharms', label: 'Unique Charms', group: 'Equipment', source: 'stash' },
  { type: 'UniqueJewels', label: 'Unique Jewels', group: 'Equipment', source: 'stash' },
  { type: 'UniqueSanctumRelics', label: 'Unique Relics', group: 'Equipment', source: 'stash' },
];
