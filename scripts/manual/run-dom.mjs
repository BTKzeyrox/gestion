// Lance un essai DOM de scripts/manual/ : node scripts/manual/run-dom.mjs pos-float-dom  (jsdom doit être installé : le script npm s'en charge avec --no-save)
import { JSDOM } from 'jsdom';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const name = process.argv[2];
if (!name) { console.log('Usage : node scripts/manual/run-dom.mjs <nom du fichier sans .tsx>'); process.exit(2); }
const out = path.resolve('node_modules/.cache', `dom-${name}.mjs`);
execFileSync('npx', ['esbuild', `scripts/manual/${name}.tsx`, '--bundle', '--platform=node', '--format=esm', '--packages=external', '--target=node20', '--define:import.meta.env={}', '--log-level=error', `--outfile=${out}`], { stdio: 'inherit' });
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const w = dom.window;
globalThis.window = w; globalThis.document = w.document; globalThis.localStorage = w.localStorage;
for (const k of ['HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'PointerEvent', 'MouseEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'MutationObserver']) if (w[k] && !(k in globalThis)) globalThis[k] = w[k];
globalThis.CustomEvent = w.CustomEvent; // Node a le sien, que jsdom refuse (showToast envoie un CustomEvent à window)
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
await import(pathToFileURL(out).href);
