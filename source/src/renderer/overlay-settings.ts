// Settings for the stream overlay (src/main/overlay.ts): on or off, which numbers to show, and the address for OBS.
import { OVERLAY_STATS, overlayUrl } from '../shared/overlay.ts';
import type { Settings, SettingsPatch } from '../shared/types.ts';
import { $, api, copyFrom, el, errorText } from './dom.ts';

export function setupOverlaySettings(getSettings: () => Settings, save: (patch: SettingsPatch) => Promise<void>) {
  const on = $<HTMLInputElement>('set-overlay');
  const port = $<HTMLInputElement>('set-overlay-port');
  const layout = $<HTMLSelectElement>('set-overlay-layout');
  const url = $<HTMLInputElement>('overlay-url');
  const status = $('overlay-status');
  const picks = $('overlay-stats');

  const problem = (err: unknown) => { status.textContent = errorText(err); status.classList.add('bad'); };
  const render = async () => {
    const s = getSettings();
    on.checked = s.overlay;
    if (document.activeElement !== port) port.value = String(s.overlayPort);
    layout.value = s.overlayLayout;
    url.value = overlayUrl(s.overlayPort, s.overlayShow, s.overlayLayout);
    picks.replaceChildren(...OVERLAY_STATS.map(([key, label]) => {
      const box = el('input', { type: 'checkbox' }) as HTMLInputElement;
      box.checked = s.overlayShow.includes(key);
      box.addEventListener('change', () => {
        const show = OVERLAY_STATS.map(([k]) => k as string).filter((k) => (k === key ? box.checked : getSettings().overlayShow.includes(k)));
        save({ overlayShow: show }).then(render).catch(problem);
      });
      return el('label', { class: 'overlay-pick' }, box, ` ${label}`);
    }));
    for (const id of ['overlay-copy', 'overlay-open']) $<HTMLButtonElement>(id).disabled = !s.overlay;
    const st = await api.overlayStatus();
    status.classList.toggle('bad', !!st.problem);
    status.textContent = st.problem ?? (st.running
      ? 'Running. In OBS, add a Browser source with this address, 900 wide and 200 tall. It only shows on this computer.'
      : 'Off. Turn it on to show your level, DPS, maps, loot and deaths on stream.');
  };

  on.addEventListener('change', () => void save({ overlay: on.checked }).then(render).catch(problem));
  layout.addEventListener('change', () => void save({ overlayLayout: layout.value as Settings['overlayLayout'] }).then(render).catch(problem));
  port.addEventListener('change', () => void save({ overlayPort: Number(port.value) }).then(render).catch(problem));
  $('overlay-copy').addEventListener('click', () => void copyFrom($<HTMLButtonElement>('overlay-copy'), url.value));
  $('overlay-open').addEventListener('click', () => void api.openExternal(url.value).catch(problem));
  return () => void render();
}
