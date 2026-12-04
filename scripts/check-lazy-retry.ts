// Contrôle : page chargée à la demande qui arrive vide (iPhone) -> une nouvelle tentative, puis erreur de fichier reconnue (rechargement unique).
import { readFileSync } from 'node:fs';
import { loadWithRetry } from '../src/utils/lazyRetry';
const src = readFileSync('src/utils/errorReport.ts', 'utf8');
const isChunkError = (m: string) => new RegExp(/export const isChunkError = \(msg: string\) =>\s*\/(.+)\/i\.test/.exec(src)![1], 'i').test(m); // lu dans le code (errorReport charge la base)
let ok = 0, bad = 0;
const t = (n: string, v: boolean) => { if (v) { ok++; console.log('OK   ', n); } else { bad++; console.log('ECHEC', n); } };
const Page = () => null;
let n = 0;
const r1 = await loadWithRetry(async () => (++n === 1 ? ({} as any) : { default: Page }), 1);
t('vide une fois puis bon : 2e tentative réussit', r1.default === Page && n === 2);
n = 0;
const r2 = await loadWithRetry(async () => { if (++n === 1) throw new Error('réseau'); return { default: Page }; }, 1);
t('échec réseau une fois puis bon', r2.default === Page && n === 2);
let msg = ''; try { await loadWithRetry(async () => ({}) as any, 1); } catch (e) { msg = (e as Error).message; }
t('toujours vide : erreur reconnue comme erreur de fichier', isChunkError(msg));
t('message Safari « _result.default » reconnu', isChunkError("undefined is not an object (evaluating 'e._result.default')"));
t('une vraie erreur de code n\'est pas confondue', !isChunkError('x is not a function'));
t('rechargement unique remis à zéro après 30 s de page stable', /UPDATE_RELOAD_RESET_MS = 30000/.test(src) && /setTimeout\(\(\) => \{ try \{ sessionStorage\.removeItem\('df_update_reload'\)/.test(src));
const app = readFileSync('src/App.tsx', 'utf8');
t('toutes les pages de App.tsx passent par lazyRetry', !/= lazy\(/.test(app) && (app.match(/= lazyRetry\(/g) || []).length >= 29);
console.log(`${ok}/${ok + bad} contrôles OK`); process.exit(bad ? 1 : 0);
