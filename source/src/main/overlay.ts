// The stream overlay: a small web page for an OBS browser source, served only to this computer (127.0.0.1). It shows
// the numbers from src/shared/overlay.ts and is off until it's turned on in Settings.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { OverlayState } from '../shared/overlay.ts';

/** The files the page needs, and nothing else. */
const FILES: Record<string, string> = {
  '/': 'overlay.html', '/overlay.js': 'overlay.js', '/overlay.css': 'overlay.css',
  '/fonts/alegreya-sans-500.woff2': 'fonts/alegreya-sans-500.woff2', '/fonts/alegreya-sans-700.woff2': 'fonts/alegreya-sans-700.woff2',
  '/fonts/alegreya-500.woff2': 'fonts/alegreya-500.woff2',
};
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

export function createOverlay(options: { dir: string; port: () => number; enabled: () => boolean; state: () => OverlayState }) {
  let server: http.Server | undefined;
  let problem: string | undefined;
  let port = 0;

  function respond(req: http.IncomingMessage, res: http.ServerResponse) {
    // Only this computer's own address, so another website can't read it through a renamed address.
    const host = req.headers.host ?? '';
    if (req.method !== 'GET' || (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(req.url ?? '/', `http://${host}`);
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (url.pathname === '/state') {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(options.state()));
      return;
    }
    const file = FILES[url.pathname];
    if (!file) {
      res.writeHead(404, headers).end();
      return;
    }
    fs.readFile(path.join(options.dir, file), (err, body) => {
      if (err) { res.writeHead(404, headers).end(); return; }
      res.writeHead(200, {
        ...headers, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        ...(file.endsWith('.html') && { 'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; font-src 'self'" }),
      }).end(body);
    });
  }

  function stop() {
    server?.close();
    server = undefined;
  }

  /** Starts or stops it to match the settings. */
  function apply() {
    const want = options.enabled() ? options.port() : 0;
    if (want === port && (!!server === !!want)) return;
    stop();
    port = want;
    problem = undefined;
    if (!want) return;
    const s = http.createServer(respond);
    s.on('error', (err: NodeJS.ErrnoException) => {
      problem = err.code === 'EADDRINUSE' ? `Port ${want} is in use by another app. Choose another port.` : `The overlay couldn't start: ${err.message}`;
      if (server === s) server = undefined;
    });
    s.listen(want, '127.0.0.1');
    server = s;
  }

  return { apply, stop, problem: () => problem, running: () => !!server && !problem };
}
