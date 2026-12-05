// Turns poe.ninja's two kinds of PoE 2 price list into rows.
// poe.ninja prices PoE 2 in Divine Orbs. Rows keep them in Exalted Orbs (the "chaos" field), the small everyday currency,
// and the Divine price beside it.
import type { Row } from './types.ts';

const ICON_HOST = 'https://web.poecdn.com';

/** How many Exalted Orbs a Divine Orb is worth. Any list from the currency exchange has it. */
export function divinePrice(currency: any): number | undefined {
  return currency.core?.rates?.exalted;
}

/** Items traded on the currency exchange. */
export function exchangeRows(data: any, divine?: number): Row[] {
  const items = new Map<string, any>([...(data.core?.items ?? []), ...(data.items ?? [])].map((i: any) => [i.id, i]));
  return (data.lines ?? []).map((l: any) => {
    const item = items.get(l.id) ?? {};
    return {
      name: item.name ?? l.id, icon: item.image ? ICON_HOST + item.image : undefined,
      chaos: divine ? l.primaryValue * divine : l.primaryValue, divine: l.primaryValue,
      change: l.sparkline?.totalChange, spark: l.sparkline?.data, volume: divine ? l.volumePrimaryValue * divine : l.volumePrimaryValue,
      // Less than five of it traded in the last hour or so.
      lowConfidence: (l.volumePrimaryValue ?? 0) < 5 * l.primaryValue,
    };
  });
}

/** Items listed in players' stashes. */
export function stashRows(data: any, divine?: number): Row[] {
  return (data.lines ?? []).map((l: any) => {
    const detail = [l.baseType !== l.name && l.baseType, l.variant, l.corrupted && 'corrupted'].filter(Boolean).join(' · ');
    return {
      name: l.name, icon: l.icon, chaos: divine ? l.primaryValue * divine : l.primaryValue, divine: l.primaryValue,
      change: l.sparkLine?.totalChange, spark: l.sparkLine?.data, listings: l.listingCount,
      detail: detail || undefined, lowConfidence: (l.listingCount ?? 0) < 10,
    };
  });
}
