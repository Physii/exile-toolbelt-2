// The sites in the Tools tab. Each keeps its own page open until Toolbelt quits.
export const TOOLS = [
  { id: 'trade', name: 'Trade', url: 'https://www.pathofexile.com/trade2' },
  { id: 'wiki', name: 'Wiki', url: 'https://www.poe2wiki.net/' },
  { id: 'craft', name: 'Craft of Exile', url: 'https://www.craftofexile.com/?game=poe2' },
  { id: 'poedb', name: 'PoE2DB', url: 'https://poe2db.tw/us/' },
  { id: 'regex', name: 'poe2.re', url: 'https://poe2.re/' },
  { id: 'builds', name: 'poe.ninja builds', url: 'https://poe.ninja/poe2/builds' },
  { id: 'economy', name: 'poe.ninja prices', url: 'https://poe.ninja/poe2/economy' },
  { id: 'poe', name: 'Path of Exile 2', url: 'https://pathofexile2.com/' },
];

/** The id of a tool the user added. */
export const customId = (url: string) => `custom:${url}`;

export const isWebUrl = (url: string) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);

/** GGG's own sites, which share one sign-in. */
export const isPoe = (url: string) => URL.canParse(url) && /(^|\.)pathofexile2?\.com$/.test(new URL(url).hostname);

/** Whether two pages are on the same site. Close enough for links: example.co.uk counts as co.uk. */
export function isSameSite(a: string, b: string): boolean {
  const site = (url: string) => (URL.canParse(url) ? new URL(url).hostname.split('.').slice(-2).join('.') : url);
  return site(a) === site(b);
}
