import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyLog, emptyLeveling, type AreaData, type LogEvent } from '../src/shared/client-log.ts';
import { lootText, overlayState, overlayUrl } from '../src/shared/overlay.ts';

const data = JSON.parse(fs.readFileSync('static/areas.json', 'utf8')) as AreaData;
const at = (time: string) => new Date(`2026-12-11T${time}`).getTime();

test('the overlay shows the character and this mapping session', () => {
  const events: LogEvent[] = [
    { kind: 'level', at: at('19:50:00'), name: 'Rook', className: 'Deadeye', level: 80 },
    { kind: 'area', at: at('20:00:00'), id: 'MapSinkhole', level: 79, seed: 1 },
    { kind: 'death', at: at('20:04:00'), name: 'Rook' },
    { kind: 'death', at: at('20:05:00'), name: 'Kiwi' },
    { kind: 'area', at: at('20:10:00'), id: 'MapHive', level: 80, seed: 2 },
  ];
  const l = applyLog(emptyLeveling(), events, data);
  const checked = [{ name: 'Divine Orb', rarity: 'Currency', each: 300, stack: 2, divine: 300, at: at('20:06:00') }];
  const s = overlayState(l, undefined, undefined, checked, at('20:20:00'));
  assert.equal(s.name, 'Rook');
  assert.equal(s.className, 'Deadeye');
  assert.equal(s.level, 80);
  assert.equal(s.maps, 2);
  assert.equal(s.deaths, 1); // only Rook's own
  assert.equal(s.loot, '2.0 div');
  assert.equal(s.since, at('20:00:00'));

  // Once the session has ended, only the character is shown.
  const later = overlayState(l, undefined, undefined, checked, at('23:00:00'));
  assert.equal(later.maps, undefined);
  assert.equal(later.name, 'Rook');
});

test('loot text and the overlay address', () => {
  assert.equal(lootText(150, 300), '150 ex');
  assert.equal(lootText(3600, 300), '12 div');
  assert.equal(lootText(42), '42 ex');
  assert.equal(overlayUrl(41425, ['level', 'nope', 'deaths'], 'column'), 'http://127.0.0.1:41425/?show=level,deaths&layout=column');
});
