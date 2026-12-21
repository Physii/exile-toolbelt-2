// The leveling companion: follows PoE 2's log file as it grows, and keeps the run and the notes for each area.
// It only ever reads the log, once a second, from where it left off.
import fs from 'node:fs';
import path from 'node:path';
import {
  applyLog, emptyLeveling, logCandidates, noteProgress, readLogLine, steamLibraries, type Leveling, type LogEvent, type AreaData,
} from '../shared/client-log.ts';
import type { LevelingState } from '../shared/types.ts';

/** How much of the end of the log to read at start, to know the current area and level. */
const TAIL = 512 * 1024;

interface Saved {
  leveling: Leveling; notes: Record<string, string>; lastAt: number;
  /** The endgame checklist's ticks, by character name and check. */
  ticks: Record<string, Record<string, number>>;
  /** The whole log has been read once for endgame progress, from before Toolbelt kept track. */
  scanned?: boolean;
}

export function createLeveling(options: {
  dataFile: string; areas: () => AreaData; chosenPath: () => string; send: (state: LevelingState) => void;
}) {
  let saved: Saved = { leveling: emptyLeveling(), notes: {}, lastAt: 0, ticks: {} };
  try {
    const read = JSON.parse(fs.readFileSync(options.dataFile, 'utf8'));
    saved = {
      leveling: { ...emptyLeveling(), ...read.leveling }, notes: read.notes ?? {}, lastAt: read.lastAt ?? 0,
      ticks: read.ticks ?? {}, scanned: read.scanned === true,
    };
  } catch { /* first start */ }
  let logPath: string | undefined;
  let problem: string | undefined;
  let offset = 0;
  let partial = '';
  let timer: NodeJS.Timeout | undefined;
  let reading = false;

  const state = (): LevelingState => ({ logPath, problem, leveling: saved.leveling, notes: saved.notes, ticks: saved.ticks });
  const save = () => fs.promises.writeFile(options.dataFile, JSON.stringify(saved)).catch((err) => console.error(err));
  const publish = () => options.send(state());

  /** Reading the end of the log again at start only takes lines after the last one used, so nothing counts twice. */
  let catchingUp = false;
  function apply(lines: string[]) {
    const events = lines.map(readLogLine).filter((e): e is LogEvent => !!e && (catchingUp ? e.at > saved.lastAt : true));
    if (!events.length) return false;
    saved = { ...saved, leveling: applyLog(saved.leveling, events, options.areas()), lastAt: events.at(-1)!.at };
    return true;
  }

  async function find(): Promise<string | undefined> {
    const chosen = options.chosenPath().trim();
    if (chosen) return fs.existsSync(chosen) ? chosen : undefined;
    let libraries: string[] = [];
    for (const steam of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) {
      try {
        libraries = steamLibraries(await fs.promises.readFile(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
        break;
      } catch { /* no Steam there */ }
    }
    return logCandidates(libraries).find((p) => fs.existsSync(p));
  }

  async function poll() {
    if (reading || !logPath) return;
    reading = true;
    try {
      const { size } = await fs.promises.stat(logPath);
      if (size < offset) offset = 0; // PoE started a new log
      if (size === offset) return;
      const file = await fs.promises.open(logPath, 'r');
      try {
        const length = Math.min(size - offset, 4 * 1024 * 1024);
        const buffer = Buffer.alloc(length);
        await file.read(buffer, 0, length, offset);
        offset += length;
        const lines = (partial + buffer.toString('utf8')).split(/\r?\n/);
        partial = lines.pop() ?? '';
        if (apply(lines)) {
          void save();
          publish();
        }
      } finally {
        await file.close();
      }
      problem = undefined;
    } catch (err) {
      problem = `Can't read the log: ${(err as Error).message}`;
      publish();
    } finally {
      reading = false;
    }
  }

  /**
   * Once: reads the whole log for endgame progress (arenas, trials, maps, ascendancy), up to where Toolbelt had already
   * read it, so the checklist knows what happened before this version. Later lines come in the usual way.
   */
  async function scanHistory(file: string) {
    if (saved.scanned) return;
    const until = saved.lastAt;
    let progress = {};
    let character: string | undefined;
    const handle = await fs.promises.open(file, 'r');
    try {
      const { size } = await handle.stat();
      let rest = '';
      for (let at = 0; at < size; at += 4 * 1024 * 1024) {
        const length = Math.min(4 * 1024 * 1024, size - at);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, at);
        const lines = (rest + buffer.toString('utf8')).split(/\r?\n/);
        rest = lines.pop() ?? '';
        const events = lines.map(readLogLine).filter((e): e is LogEvent => !!e && e.at <= until && e.kind !== 'death');
        ({ progress, character } = noteProgress(progress, character, events, options.areas()));
      }
    } finally {
      await handle.close();
    }
    // What the usual reading found since, on top of the history.
    const merged = { ...progress } as NonNullable<Leveling['progress']>;
    for (const [name, p] of Object.entries(saved.leveling.progress ?? {})) {
      const old = merged[name];
      merged[name] = old ? {
        seen: { ...old.seen, ...p.seen }, maps: { ...old.maps, ...p.maps },
        highest: Math.max(old.highest ?? 0, p.highest ?? 0) || undefined, classes: [...new Set([...old.classes, ...p.classes])],
      } : p;
    }
    saved = { ...saved, scanned: true, leveling: { ...saved.leveling, progress: merged } };
    void save();
    publish();
  }

  async function start() {
    clearInterval(timer);
    logPath = await find();
    partial = '';
    if (!logPath) {
      problem = options.chosenPath().trim()
        ? 'There\'s no file at that path. It\'s the Client.txt in the logs folder where Path of Exile 2 is installed.'
        : 'Couldn\'t find Path of Exile 2\'s log. Choose its Client.txt, in the logs folder where the game is installed.';
      publish();
      return;
    }
    problem = undefined;
    const { size } = await fs.promises.stat(logPath);
    offset = Math.max(0, size - TAIL); // the end is enough to know where you are
    catchingUp = true;
    await poll();
    catchingUp = false;
    partial = '';
    publish();
    timer = setInterval(() => void poll(), 1000);
    void scanHistory(logPath).catch((err) => console.error(err));
  }

  return {
    start, state,
    /** Ticks or unticks a check on the endgame checklist (src/shared/endgame.ts). */
    tick(name: string, key: string, on: boolean) {
      const mine = { ...(saved.ticks[name] ?? {}) };
      if (on) mine[key] = Date.now(); else delete mine[key];
      saved = { ...saved, ticks: { ...saved.ticks, [name]: mine } };
      void save();
      publish();
    },
    setNote(area: string, text: string) {
      const notes = { ...saved.notes };
      if (text.trim()) notes[area] = text; else delete notes[area];
      saved = { ...saved, notes };
      void save();
      publish();
    },
    run(action: 'start' | 'reset' | 'finish') {
      const now = Date.now();
      const { run } = saved.leveling;
      const next = action === 'start' ? { start: now, splits: [] } : action === 'finish' && run ? { ...run, end: now } : undefined;
      saved = { ...saved, leveling: { ...saved.leveling, run: next } };
      void save();
      publish();
    },
  };
}
