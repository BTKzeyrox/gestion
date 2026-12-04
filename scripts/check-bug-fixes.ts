// Contrôle : un bug du journal passe tout seul en « corrigé » quand son correctif est en ligne ; s'il revient après, il reste ouvert.
import { readFileSync } from 'node:fs';
import { fixState, shownStatus } from '../src/utils/bugFixes';
import { BUG_FIXES } from '../src/data/bugFixes';
let ok = 0, bad = 0;
const t = (n: string, v: boolean) => { if (v) { ok++; console.log('OK   ', n); } else { bad++; console.log('ECHEC', n); } };
const fix = { match: "_result\\.default", fixedAt: '2026-12-03T03:40:00Z', version: 'abc1234', note: 'x' };
const row = (last_seen: string, status: 'open' | 'resolved' = 'open', message = "undefined is not an object (evaluating 'e._result.default')") => ({ message, last_seen, status });
t('vue avant le correctif : corrigée automatiquement', fixState(row('2026-11-30T13:34:00Z'), [fix]).state === 'fixed' && shownStatus(row('2026-11-30T13:34:00Z'), [fix]) === 'resolved');
t('vue après le correctif : « revenue », reste ouverte', fixState(row('2026-12-04T08:00:00Z'), [fix]).state === 'returned' && shownStatus(row('2026-12-04T08:00:00Z'), [fix]) === 'open');
t('autre erreur : ni corrigée ni touchée', fixState(row('2026-11-01T00:00:00Z', 'open', 'x is not a function'), [fix]).state === 'none');
t('résolue à la main : reste résolue', shownStatus(row('2026-12-05T00:00:00Z', 'resolved'), [fix]) === 'resolved');
t('texte cherché aussi dans le détail technique', fixState({ message: 'Plantage', stack: "e._result.default", last_seen: '2026-11-01T00:00:00Z', status: 'open' }, [fix]).state === 'fixed');
t('expression cassée : ignorée sans planter', fixState(row('2026-11-01T00:00:00Z'), [{ ...fix, match: '(' }]).state === 'none');
t('liste réelle : chaque ligne a une date valide, un numéro de version et une expression valide', BUG_FIXES.every(f => Number.isFinite(Date.parse(f.fixedAt)) && /^[0-9a-f]{7}$/.test(f.version) && (() => { try { new RegExp(f.match); return true; } catch { return false; } })()));
const ui = readFileSync('src/views/admin/ErrorsLog.tsx', 'utf8');
t('écran : tout est chargé, le tri Ouvertes/Résolues se fait avec la liste des correctifs', /fetchErrors\('all'\)/.test(ui) && /shownStatus\(r, BUG_FIXES\) === status/.test(ui) && /Revenue après correction/.test(ui) && /Corrigée automatiquement/.test(ui));
console.log(`${ok}/${ok + bad} contrôles OK`); process.exit(bad ? 1 : 0);
