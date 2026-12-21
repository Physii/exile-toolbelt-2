// Comparisons with the character's gear (src/shared/compare.ts), in the price panel and on the Character tab.
import { VERDICTS, verdictTail, type Compared, type Comparison, type SlotVerdict } from '../shared/compare.ts';
import { api, el, errorText } from './dom.ts';

/**
 * "I equipped this": after putting the item on in game, one press puts it in Toolbelt's copy of the character too, so
 * there's no need to import it in Path of Building again.
 */
function equipButton(c: Comparison, v: SlotVerdict): HTMLElement | undefined {
  const at = (c as Compared).at;
  if (!at || c.error) return undefined;
  const status = el('span', { class: 'note equip-status', attrs: { role: 'status' } });
  const button = el('button', {
    type: 'button', class: 'equip',
    title: `Wear it in ${v.name.charAt(0).toLowerCase()}${v.name.slice(1)} in Toolbelt's copy of your character, without importing in Path of Building`,
    onclick: async () => {
      button.disabled = true;
      status.textContent = 'Working it out…';
      try {
        await api.equipCompared(at, v.slot);
        button.textContent = 'Equipped';
        status.textContent = '';
      } catch (err) {
        button.disabled = false;
        status.textContent = errorText(err);
      }
    },
  }, 'I equipped this');
  return el('span', { class: 'equip-row' }, button, status);
}

const changeList = (v: SlotVerdict, limit?: number) => el('ul', { class: 'compare-changes' },
  ...v.changes.slice(0, limit).map((c) => el('li', { class: c.good ? 'good' : 'bad' }, c.text)));

const head = (v: SlotVerdict) => el('p', { class: 'compare-head' }, el('span', { class: 'verdict' }, VERDICTS[v.verdict]), ` ${verdictTail(v)}`);
const warn = (v: SlotVerdict) => (v.cantUse ? el('p', { class: 'compare-warn' }, `${v.cantUse} to wear it.`) : undefined);
const nothing = () => el('p', { class: 'note' }, 'No change Path of Building can measure.');

/** The best slot in full, and a line for each other slot it fits (the other ring). For the price panel. */
export function compareSummary(c: Comparison | undefined, comparing?: boolean): HTMLElement | undefined {
  if (comparing) return el('p', { class: 'note compare-mini' }, 'Comparing with your gear…');
  if (!c) return undefined;
  if (c.error) return el('p', { class: 'note compare-mini' }, c.error);
  if (!c.slots.length) return el('p', { class: 'note compare-mini' }, 'Path of Building found no slot for this on your character.');
  const [best, ...rest] = c.slots;
  return el('div', { class: `compare-mini v-${best.verdict}` },
    head(best), warn(best), best.changes.length ? changeList(best, 4) : nothing(), equipButton(c, best),
    ...rest.map((v) => el('div', { class: `compare-other v-${v.verdict}` },
      el('p', {}, el('span', { class: 'verdict' }, VERDICTS[v.verdict]), ` ${verdictTail(v)}`, v.changes[0] ? el('span', { class: 'note' }, `: ${v.changes[0].text}`) : ''),
      equipButton(c, v))));
}

/** Everything about each slot, for the Character tab. */
export function compareDetails(c: Comparison): HTMLElement[] {
  return c.slots.map((v) => el('div', { class: `compare-slot v-${v.verdict}`, attrs: { 'data-slot': v.slot } },
    head(v),
    v.replacing ? el('p', { class: 'note' }, `Replacing ${v.replacing}`) : undefined,
    warn(v), v.changes.length ? changeList(v) : nothing(), equipButton(c, v),
    v.lines.length ? el('details', {},
      el('summary', {}, 'Everything Path of Building lists'),
      el('ul', { class: 'compare-lines' }, ...v.lines.map((l) =>
        el('li', { class: l.good === true ? 'good' : l.good === false ? 'bad' : undefined }, l.text)))) : undefined));
}
