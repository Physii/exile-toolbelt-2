// Money maths for selling and the Currency Exchange. Prices are in Exalted Orbs, like the rest of the app.

const round = (n: number, places = 0) => Math.round(n * 10 ** places) / 10 ** places;

/** How much of one currency another amount is worth, from their prices in Exalted Orbs. */
export function convert(amount: number, fromEx: number, toEx: number): number {
  return (amount * fromEx) / toEx;
}

/**
 * Two small whole numbers for a trade at this rate, such as 1 : 449 or 5 : 22, the way the Currency Exchange asks
 * for them. `rate` is how much you get for one of what you give.
 */
export function ratio(rate: number, most = 1000): [give: number, get: number] {
  if (!(rate > 0) || !Number.isFinite(rate)) return [0, 0];
  // Giving more than you get is the same trade the other way round, so both ways give the same numbers.
  if (rate < 1) {
    const [give, get] = ratio(1 / rate, most);
    return [get, give];
  }
  let best: [number, number] = [1, Math.max(1, Math.round(rate))];
  let error = Math.abs(best[1] / best[0] - rate) / rate;
  for (let give = 1; give <= most; give++) {
    const get = Math.round(give * rate);
    if (get < 1 || get > most) continue;
    const e = Math.abs(get / give - rate) / rate;
    // A little more accuracy isn't worth much bigger numbers.
    if (e < error - 0.005) {
      best = [give, get];
      error = e;
    }
    if (error < 0.005) break;
  }
  return best;
}

/**
 * A price note for the stash, such as "~b/o 12 exalted" or "~b/o 1.5 divine". `fast` asks 10% less, to sell sooner.
 * Under one Exalted Orb, it asks a fraction, such as "~b/o 1/4 exalted".
 */
export function priceNote(each: number, exPerDivine: number | undefined, fast = false): string | undefined {
  if (!(each > 0)) return undefined;
  const ask = fast ? each * 0.9 : each;
  if (exPerDivine && ask >= exPerDivine * 0.95) return `~b/o ${round(ask / exPerDivine, 1)} divine`;
  if (ask >= 1) return `~b/o ${round(ask)} exalted`;
  return `~b/o 1/${Math.max(2, Math.round(1 / ask))} exalted`;
}
