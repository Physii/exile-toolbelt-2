// The Character tab: when Path of Building (PoE2) imports a character, it saves what GGG sent as
// poe_api_response.json in its folder. Toolbelt watches that file, keeps a copy of the last character, and runs PoB's
// own calculations on it without opening PoB (static/pob/character.lua, with a small LuaJIT that uses PoB's lua51.dll).
// It only reads PoB's folder. It never sees or sends your Path of Exile login: PoB does the import.
import { app, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { makeSheet, type CharacterSheet, type CharacterState, type PobResult } from '../shared/character.ts';

const RESPONSE = 'poe_api_response.json';
const EXE = 'Path of Building-PoE2.exe';

/** Where the bundled LuaJIT and script are: beside the app when installed, in static/pob while developing. */
const luaDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'pob') : path.join(app.getAppPath(), 'static', 'pob'));

export const defaultPobDir = () => path.join(app.getPath('appData'), 'Path of Building Community (PoE2)');
const isPob = (dir: string) => ['Launch.lua', 'lua51.dll', path.join('Modules', 'Main.lua')].every((f) => fs.existsSync(path.join(dir, f)));
const pobVersion = (dir: string) => {
  try {
    return /<Version[^>]*number="([^"]+)"/.exec(fs.readFileSync(path.join(dir, 'manifest.xml'), 'utf8'))?.[1] ?? '';
  } catch {
    return '';
  }
};

export function createCharacter(options: {
  dataDir: string; chosenDir: () => string; send: (state: CharacterState) => void;
  /** Tests point this at a character file of their own instead of PoB's. */
  responseFile?: string;
}) {
  const savedChar = path.join(options.dataDir, 'character.json');
  const savedSheet = path.join(options.dataDir, 'character-sheet.json');
  let state: CharacterState = { working: false };
  try {
    state.sheet = JSON.parse(fs.readFileSync(savedSheet, 'utf8')) as CharacterSheet;
  } catch { /* nothing imported yet */ }
  let watching: string | undefined;
  let lastText = '';
  let again = false;

  const publish = (patch: Partial<CharacterState>) => {
    state = { ...state, ...patch };
    options.send(state);
  };
  const responseFile = () => options.responseFile ?? (state.pobDir ? path.join(state.pobDir, RESPONSE) : undefined);

  /** Runs PoB on the saved character. A request while it's running runs once more after it. */
  async function calculate() {
    if (state.working) { again = true; return; }
    const dir = state.pobDir;
    if (!dir) return;
    let char: any;
    try {
      char = JSON.parse(await fs.promises.readFile(savedChar, 'utf8')).character;
    } catch {
      return; // nothing imported yet
    }
    publish({ working: true, problem: undefined });
    const resultFile = path.join(options.dataDir, 'pob-result.json');
    await fs.promises.rm(resultFile, { force: true });
    const problem = await new Promise<string | undefined>((done) => {
      const child = spawn(path.join(luaDir(), 'luajit.exe'), [path.join(luaDir(), 'character.lua'), savedChar, resultFile], {
        cwd: dir, stdio: 'ignore', windowsHide: true, timeout: 90_000,
        env: { ...process.env, PATH: `${dir};${process.env.PATH ?? ''}`, TOOLBELT_POB_USER: path.join(options.dataDir, 'pob') },
      });
      child.on('error', (err) => done(`Couldn't run Path of Building's calculations: ${err.message}`));
      child.on('exit', (code, signal) => done(signal ? 'Path of Building took too long to work out this character.' : code ? `Path of Building stopped with error ${code}.` : undefined));
    });
    let result: PobResult | undefined;
    try {
      result = JSON.parse(await fs.promises.readFile(resultFile, 'utf8')) as PobResult;
    } catch { /* reported below */ }
    if (!result || result.error || problem) {
      publish({ working: false, problem: result?.error ? `Path of Building couldn't read this character: ${result.error}` : problem ?? 'Path of Building finished without a result.' });
    } else {
      const importedAt = (await fs.promises.stat(savedChar)).mtimeMs;
      const sheet = makeSheet(char, result, importedAt, Date.now());
      await fs.promises.writeFile(savedSheet, JSON.stringify(sheet)).catch((err) => console.error(err));
      publish({ working: false, sheet });
    }
    if (again) { again = false; void calculate(); }
  }

  /** Takes a new character from PoB's file, when there is one. Its other requests, such as the character list, are skipped. */
  async function check() {
    const file = responseFile();
    if (!file) return;
    let text: string;
    try {
      text = await fs.promises.readFile(file, 'utf8');
    } catch {
      return;
    }
    if (text === lastText) return;
    lastText = text;
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return; // PoB may still be writing it
    }
    if (!data?.character?.equipment) return;
    let saved = '';
    try { saved = await fs.promises.readFile(savedChar, 'utf8'); } catch { /* first one */ }
    if (saved === text && state.sheet) return;
    await fs.promises.mkdir(options.dataDir, { recursive: true });
    await fs.promises.writeFile(savedChar, text);
    await calculate();
  }

  return {
    state: () => state,
    async start() {
      if (watching) fs.unwatchFile(watching);
      watching = undefined;
      lastText = '';
      const chosen = options.chosenDir().trim();
      const dir = chosen || defaultPobDir();
      if (!isPob(dir)) {
        publish({
          pobDir: undefined,
          problem: chosen ? 'There\'s no Path of Building (PoE2) in that folder. It\'s the folder with Path of Building-PoE2.exe in it.'
            : 'Couldn\'t find Path of Building (PoE2). Install it from pathofbuilding.community, or choose its folder below.',
        });
        return;
      }
      publish({ pobDir: dir, problem: undefined });
      watching = responseFile()!;
      fs.watchFile(watching, { interval: 2000 }, () => void check());
      await check();
      // A new PoB version can change the numbers, so work the saved character out again.
      if (state.sheet && state.sheet.pob !== pobVersion(dir) && !state.working) await calculate();
      else if (!state.sheet) await calculate();
    },
    refresh: () => calculate(),
    async openPob() {
      if (!state.pobDir) throw new Error('Path of Building (PoE2) wasn\'t found.');
      const problem = await shell.openPath(path.join(state.pobDir, EXE));
      if (problem) throw new Error(`Windows couldn't open Path of Building. ${problem}`);
    },
  };
}
