/** Starts SubtitleForge. `--open` also opens the browser. SUBTITLEFORGE_PORT chooses another port (0: any free one). */
import { spawn } from 'node:child_process';
import { startServer } from './http.ts';

const port = Number(process.env.SUBTITLEFORGE_PORT ?? 47870);
function show(url: string): void {
  if (!process.argv.includes('--open')) return;
  const [program, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : process.platform === 'darwin' ? ['open'] : ['xdg-open'];
  spawn(program!, [...args, url], { detached: true, stdio: 'ignore' }).on('error', () => console.log(`Please open ${url} in your browser.`)).unref();
}

try {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('SUBTITLEFORGE_PORT must be a number between 0 and 65535.');
  const { url } = await startServer(port);
  console.log(`SubtitleForge is running at ${url} – press Ctrl+C to stop.`);
  show(url);
} catch (e) {
  const url = `http://127.0.0.1:${port}/`;
  const other = (e as NodeJS.ErrnoException).code === 'EADDRINUSE' && (await fetch(`${url}api/meta`).then((r) => r.json(), () => null) as { app?: string } | null);
  if (other && other.app === 'SubtitleForge') {
    console.log(`SubtitleForge is already running at ${url}`);
    show(url);
  } else {
    console.error(other === false ? (e as Error).message : `Port ${port} is used by another program. Choose another one with SUBTITLEFORGE_PORT.`);
    process.exitCode = 1;
  }
}
