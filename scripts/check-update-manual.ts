// Mise à jour du site : jamais de rechargement forcé en cours d'utilisation ; bouton « Mettre à jour » dans l'en-tête ; mise à jour automatique seulement à l'ouverture. Lancer : npm run check:update-manual
import { readFileSync } from 'node:fs';
import { canAutoApplyAtLoad, LOAD_WINDOW_MS } from '../src/utils/updateBusy';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };

ok(canAutoApplyAtLoad(2000, false, false), 'à l\'ouverture (2 s), rien écrit : mise à jour automatique');
ok(!canAutoApplyAtLoad(2000, true, false), 'à l\'ouverture mais la personne est déjà occupée : pas de rechargement');
ok(!canAutoApplyAtLoad(2000, false, true), 'déjà essayé pour cette version : pas de boucle');
ok(!canAutoApplyAtLoad(LOAD_WINDOW_MS + 1, false, false), 'page ouverte depuis longtemps : jamais de rechargement automatique (bouton seulement)');
ok(!canAutoApplyAtLoad(10 * 60 * 1000, false, false), 'page ouverte depuis 10 minutes : jamais de rechargement automatique');

const w = readFileSync('src/utils/updateWatcher.ts', 'utf8');
ok((w.match(/window\.location\.reload\(\)/g) || []).length === 2, 'le site ne se recharge que dans 2 cas : bouton appuyé, ou ouverture du site');
ok(/atLoad && canAutoApplyAtLoad\(/.test(w), 'le rechargement automatique n\'a lieu qu\'à l\'ouverture');
ok(!/RETRY_BUSY_MS|reloadTimer|tryReload/.test(w), 'plus de boucle « on réessaie toutes les 4 secondes puis on recharge »');
ok(/export function applyUpdate/.test(w) && /export function hasUpdatePending/.test(w) && /export function onUpdateAvailable/.test(w), 'le bouton dispose de applyUpdate, hasUpdatePending, onUpdateAvailable');
ok(/void check\(true\)/.test(w) && /setInterval\(\(\) => \{ void check\(\); \}/.test(w), 'vérification à l\'ouverture (automatique) et ensuite toutes les 2 minutes (bouton seulement)');

const c = readFileSync('src/components/UpdateChip.tsx', 'utf8');
ok(/data-update-chip/.test(c) && /onClick=\{applyUpdate\}/.test(c) && /Mettre à jour/.test(c) && /Update/.test(c), 'le bouton existe, appelle applyUpdate, en français et en anglais');
ok(/if \(!ready\) return null/.test(c), 'rien à l\'écran tant qu\'il n\'y a pas de mise à jour');

const t = readFileSync('src/components/TopBar.tsx', 'utf8');
ok(/import \{ UpdateChip \} from '\.\/UpdateChip'/.test(t) && /<UpdateChip \/>/.test(t), 'le bouton est dans l\'en-tête');
ok(t.indexOf('<UpdateChip />') > t.indexOf('data-header-shortcuts') && t.indexOf('<UpdateChip />') < t.indexOf('data-header-help'), 'le bouton est avec les icônes de droite (la recherche centrée ne le recouvre plus)');
ok(/min-\[440px\]:inline/.test(c), 'téléphone étroit : seulement l\'icône (le nom « Gestion Pro » ne se coupe plus)');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
