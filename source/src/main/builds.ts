// Builds to compare with: a Path of Building code, or a link to one, worked out by PoB (static/pob/character.lua in
// its "build" mode). Toolbelt keeps PoB's numbers for each, not the build.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { BUILD_HOSTS, buildName, codeBytes, readBuildInput, summaryOf, type BuildsState, type SavedBuild } from '../shared/builds.ts';
import type { PobResult } from '../shared/character.ts';

/** Codes are around 15 KB, and their builds a few hundred KB. */
const MAX_CODE = 512 * 1024;
const MAX_XML = 8 * 1024 * 1024;
const KEEP = 30;

export function createBuilds(options: {
  dataDir: string; luaDir: () => string; pobDir: () => string | undefined; userAgent: string;
  send: (state: BuildsState) => void;
}) {
  const file = path.join(options.dataDir, 'builds.json');
  let builds: SavedBuild[] = [];
  try { builds = (JSON.parse(fs.readFileSync(file, 'utf8')) as SavedBuild[]).filter((b) => b?.id && b.summary); } catch { /* none yet */ }
  let state: BuildsState = { builds };
  const publish = (patch: Partial<BuildsState>) => {
    state = { ...state, ...patch };
    options.send(state);
  };
  const save = () => fs.promises.writeFile(file, JSON.stringify(state.builds)).catch((err) => console.error(err));

  /** The code from a site Path of Building imports from. Only those hosts, over https, and only so much. */
  async function download(url: string): Promise<string> {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !BUILD_HOSTS.includes(u.hostname)) throw new Error("Toolbelt doesn't fetch builds from there.");
    const res = await fetch(u, { headers: { 'User-Agent': options.userAgent }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (res.status === 404) throw new Error("That build isn't there any more.");
    if (!res.ok) throw new Error(`${u.hostname} answered ${res.status}.`);
    const length = Number(res.headers.get('content-length') ?? 0);
    if (length > MAX_CODE) throw new Error('That build is too big.');
    const text = await res.text();
    if (text.length > MAX_CODE) throw new Error('That build is too big.');
    return text.trim();
  }

  function unpack(code: string): string {
    let xml: string;
    try {
      xml = zlib.inflateSync(codeBytes(code), { maxOutputLength: MAX_XML }).toString('utf8');
    } catch {
      throw new Error("That code didn't unpack. Copy it again from Path of Building or the site.");
    }
    if (!xml.includes('<PathOfBuilding2')) {
      throw new Error(xml.includes('<PathOfBuilding') ? "That's a Path of Exile 1 build." : "That isn't a Path of Building build.");
    }
    return xml;
  }

  async function runPob(xml: string): Promise<PobResult & { uniques?: string[] }> {
    const dir = options.pobDir();
    if (!dir) throw new Error('Toolbelt needs Path of Building to work out builds. Set it up on the Character tab.');
    const id = crypto.randomUUID();
    const xmlFile = path.join(options.dataDir, `build-${id}.xml`);
    const resultFile = path.join(options.dataDir, `build-${id}.json`);
    await fs.promises.writeFile(xmlFile, xml);
    try {
      const problem = await new Promise<string | undefined>((done) => {
        const lua = options.luaDir();
        const child = spawn(path.join(lua, 'luajit.exe'), [path.join(lua, 'character.lua'), xmlFile, resultFile, 'build'], {
          cwd: dir, stdio: 'ignore', windowsHide: true, timeout: 90_000,
          env: { ...process.env, PATH: `${dir};${process.env.PATH ?? ''}`, TOOLBELT_POB_USER: path.join(options.dataDir, 'pob') },
        });
        child.on('error', (err) => done(`Couldn't run Path of Building's calculations: ${err.message}`));
        child.on('exit', (code, signal) => done(signal ? 'Path of Building took too long to work out this build.' : code ? `Path of Building stopped with error ${code}.` : undefined));
      });
      let result: (PobResult & { uniques?: string[] }) | undefined;
      try { result = JSON.parse(await fs.promises.readFile(resultFile, 'utf8')); } catch { /* below */ }
      if (result?.error) throw new Error(`Path of Building couldn't read this build: ${result.error}`);
      if (!result || problem) throw new Error(problem ?? 'Path of Building finished without a result.');
      return result;
    } finally {
      await fs.promises.rm(xmlFile, { force: true });
      await fs.promises.rm(resultFile, { force: true });
    }
  }

  /** Adds a build from a code or a link. Returns the new build's id, or a problem. */
  async function add(text: string, name?: string): Promise<{ id?: string; error?: string }> {
    if (state.working) return { error: 'Toolbelt is working out a build already.' };
    const input = readBuildInput(String(text ?? '').slice(0, MAX_CODE));
    if ('error' in input) return { error: input.error };
    publish({ working: true, problem: undefined });
    try {
      const code = 'url' in input ? await download(input.url) : input.code;
      const summary = summaryOf(await runPob(unpack(code)));
      const build: SavedBuild = {
        id: crypto.randomUUID(), name: (name ?? '').trim().slice(0, 80) || buildName(summary),
        source: 'url' in input ? String(text).trim().slice(0, 300) : 'code', addedAt: Date.now(), summary,
      };
      publish({ working: false, builds: [build, ...state.builds].slice(0, KEEP) });
      await save();
      return { id: build.id };
    } catch (err) {
      const problem = (err as Error).name === 'TimeoutError' ? "The site didn't answer in time." : (err as Error).message;
      publish({ working: false, problem });
      return { error: problem };
    }
  }

  async function remove(id: string) {
    publish({ builds: state.builds.filter((b) => b.id !== id) });
    await save();
  }

  async function rename(id: string, name: string) {
    const clean = String(name ?? '').trim().slice(0, 80);
    if (!clean) return;
    publish({ builds: state.builds.map((b) => (b.id === id ? { ...b, name: clean } : b)) });
    await save();
  }

  return { state: () => state, add, remove, rename };
}
