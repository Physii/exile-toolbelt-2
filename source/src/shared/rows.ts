// Turns poe.ninja's two kinds of PoE 2 price list into rows.
// poe.ninja prices PoE 2 in Divine Orbs. Rows keep them in Exalted Orbs (the "chaos" field), the small everyday currency,
// and the Divine price beside it.
import type { Row } from './types.ts';

const ICON_HOST = 'https://web.poecdn.com';
/** Picture hosts the panel's security policy allows (index.html). Since PoE 2 1.0, poe.ninja gives its own full addresses. */
const ICON_HOSTS = ['https://web.poecdn.com/', 'https://assets.poe.ninja/'];

/** An item picture's address: poe.ninja gives either a path on GGG's image server or a full address. */
export function iconUrl(image: unknown): string | undefined {
  if (typeof image !== 'string' || !image) return undefined;
  if (/^https?:/.test(image)) return ICON_HOSTS.some((h) => image.startsWith(h)) ? image : undefined;
  return ICON_HOST + (image.startsWith('/') ? '' : '/') + image;
}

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
      name: item.name ?? l.id, icon: iconUrl(item.image),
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
      name: l.name, icon: iconUrl(l.icon), chaos: divine ? l.primaryValue * divine : l.primaryValue, divine: l.primaryValue,
      change: l.sparkLine?.totalChange, spark: l.sparkLine?.data, listings: l.listingCount,
      detail: detail || undefined, lowConfidence: (l.listingCount ?? 0) < 10,
    };
  });
}
