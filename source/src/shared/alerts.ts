// Watchlist price alerts: when a watched price moves far enough from where it was, tell the user once, and measure the
// next move from the new price.
import type { Watched } from './types.ts';

/** How far a price has to move, in percent, for an alert. 0 is off. */
export const ALERT_STEPS = [0, 5, 10, 20, 30, 50] as const;

export interface PriceAlert {
  name: string; detail?: string;
  /** Prices in Exalted Orbs, before and after. */
  from: number; to: number;
  at: number;
  divine?: number;
}

/** The prices each alert is measured from, by watchKey, for one league. */
export interface AlertState { league: string; baselines: Record<string, number>; recent: PriceAlert[] }

export const emptyAlerts = (): AlertState => ({ league: '', baselines: {}, recent: [] });

export const watchKey = (w: { type: string; name: string; detail?: string }) => `${w.type}|${w.name}|${w.detail ?? ''}`;

/**
 * Compares today's prices with the baselines. `price` is undefined when there's no trustworthy price (not listed, or
 * thinly traded), which keeps the old baseline. While alerts are off (move 0), baselines follow the price, so turning
 * them on doesn't alert about an old move.
 */
export function priceAlerts(watched: Watched[], price: (w: Watched) => number | undefined, state: AlertState,
  move: number, league: string, at: number, divine?: number): { state: AlertState; alerts: PriceAlert[] } {
  const old = state.league === league ? state.baselines : {};
  const baselines: Record<string, number> = {};
  const alerts: PriceAlert[] = [];
  for (const w of watched) {
    const key = watchKey(w);
    const now = price(w);
    const base = old[key];
    if (!(now !== undefined && now > 0)) {
      if (base) baselines[key] = base;
      continue;
    }
    const moved = move > 0 && base > 0 && Math.abs(now - base) / base >= move / 100;
    if (moved) alerts.push({ name: w.name, ...(w.detail && { detail: w.detail }), from: base, to: now, at, ...(divine && { divine }) });
    // The next move counts from here after an alert, or from the start while alerts are off or it's new.
    baselines[key] = move > 0 && base > 0 && !moved ? base : now;
  }
  return { state: { league, baselines, recent: [...alerts, ...(state.league === league ? state.recent : [])].slice(0, 20) }, alerts };
}

/** "Divine Orb up 12%" */
export function alertTitle(a: PriceAlert): string {
  const change = Math.round(((a.to - a.from) / a.from) * 100);
  return `${a.name}${a.detail ? ` (${a.detail})` : ''} ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}%`;
}
