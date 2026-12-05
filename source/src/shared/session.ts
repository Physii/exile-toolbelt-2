// Items price-checked since Toolbelt started, most valuable first, to decide what to list.
import type { CheckResult } from './types.ts';

export interface Checked {
  name: string; base?: string; rarity: string;
  /** Average price of one, in Exalted Orbs. */
  each: number;
  stack: number;
  divine?: number;
  at: number;
}

/** Adds a finished price check, if it found this exact item's price. The same item again replaces the older one. */
export function addChecked(list: Checked[], r: CheckResult, at: number): Checked[] {
  const best = r.exact[0];
  if (!r.item || !best || !(best.chaos > 0)) return list;
  const entry: Checked = {
    name: r.item.name, ...(r.item.baseType !== r.item.name && { base: r.item.baseType }), rarity: r.item.rarity,
    each: best.chaos, stack: r.item.stack, divine: r.divineInChaos, at,
  };
  return [entry, ...list.filter((c) => c.name !== entry.name)].slice(0, 100);
}

/** Most valuable first, counting the whole stack. */
export const byValue = (list: Checked[]) => [...list].sort((a, b) => b.each * b.stack - a.each * a.stack);
