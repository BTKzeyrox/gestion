// Contrôle de « Annuler cette vente » en un toucher (C11.1) : règle des 10 minutes, ventes déjà annulées ou retournées, crédit, horloge fausse, câblage (page du responsable seulement). Lancer : npm run check:pos-undo
import { readFileSync } from 'node:fs';
import { UNDO_WINDOW_MS, canUndoLast } from '../src/utils/posUndo';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const T = 1_700_000_000_000, MIN = 60_000;
const S = (state = 'ok', extra: object = {}) => [{ no: 'V-20261203-001', state, ...extra }, { no: 'V-20261203-002', state: 'cancelled' }];
const D = (extra: object = {}) => ({ no: 'V-20261203-001', at: T, ...extra });

ok(UNDO_WINDOW_MS === 10 * MIN, 'fenêtre : 10 minutes (décision D1)');
let r = canUndoLast(D(), S(), T);
ok(r.ok && r.msLeft === 10 * MIN, 'vente tout juste faite : le bouton est proposé (10 min restantes)');
r = canUndoLast(D(), S(), T + 5 * MIN); ok(r.ok && r.msLeft === 5 * MIN, 'après 5 minutes : encore proposé (5 min restantes)');
r = canUndoLast(D(), S(), T + 10 * MIN - 1); ok(r.ok && r.msLeft === 1, 'à 9 min 59 s 999 ms : encore proposé');
r = canUndoLast(D(), S(), T + 10 * MIN); ok(!r.ok && r.reason === 'old', 'à 10 minutes pile : trop tard');
r = canUndoLast(D(), S(), T + 3 * 60 * MIN); ok(!r.ok && r.reason === 'old', 'trois heures plus tard : trop tard');
r = canUndoLast(D(), S(), T + 2 * MIN, 3 * MIN); ok(r.ok && r.msLeft === MIN, 'fenêtre réglable (3 minutes) : respectée');
// état de la vente
for (const st of ['partial', 'returned', 'cancelled']) { r = canUndoLast(D(), S(st), T + MIN); ok(!r.ok && r.reason === 'used', `vente « ${st} » : pas proposé (déjà touchée)`); }
r = canUndoLast(D(), [], T + MIN); ok(!r.ok && r.reason === 'unknown', 'vente introuvable : pas proposé');
r = canUndoLast(D({ no: 'V-autre' }), S(), T + MIN); ok(!r.ok && r.reason === 'unknown', 'numéro d\'une autre vente : pas proposé');
r = canUndoLast(null, S(), T); ok(!r.ok && r.reason === 'none', 'aucune vente faite : rien');
r = canUndoLast(undefined, S(), T); ok(!r.ok && r.reason === 'none', 'valeur absente : rien');
ok(canUndoLast(D(), [{ no: 'V-20261203-001', state: 'ok' }, { no: 'V-20261203-002', state: 'cancelled' }], T + MIN).ok, 'une AUTRE vente annulée ne gêne pas celle-ci');
// crédit
r = canUndoLast(D({ credit: 'cl-1' }), S(), T + MIN); ok(!r.ok && r.reason === 'credit', 'vente à crédit (déclarée par la bannière) : pas proposé');
r = canUndoLast(D(), S('ok', { credit: 'cl-1' }), T + MIN); ok(!r.ok && r.reason === 'credit', 'vente à crédit (lue dans les écritures) : pas proposé');
// horloge
r = canUndoLast(D(), S(), T - 30_000); ok(r.ok && r.msLeft === 10 * MIN + 30_000, 'horloge en retard de 30 s : tolérée');
r = canUndoLast(D(), S(), T - 2 * MIN); ok(!r.ok && r.reason === 'clock', 'horloge en retard de 2 min : refusé');
r = canUndoLast(D({ at: NaN }), S(), T); ok(!r.ok && r.reason === 'clock', 'heure de la vente illisible (NaN) : refusé');
r = canUndoLast(D({ at: Infinity }), S(), T); ok(!r.ok && r.reason === 'clock', 'heure infinie : refusé');
r = canUndoLast(D(), S(), NaN); ok(!r.ok && r.reason === 'clock', 'horloge illisible : refusé');
r = canUndoLast(D({ at: undefined as any }), S(), T); ok(!r.ok && r.reason === 'clock', 'heure absente : refusé');

// --- câblage ---
const page = readFileSync('src/views/admin/PosPage.tsx', 'utf8'), comp = readFileSync('src/components/pos/PosUndoLast.tsx', 'utf8'), seller = readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/at: Date\.now\(\)/.test(page) && /<PosUndoLast done=\{done\} t=\{t\} \/>/.test(page) && /interface Done \{ no: string; at: number;/.test(page), 'page du responsable : la vente garde son heure, le bouton est dans la bannière verte');
ok(/db\.returnSale\(done\.no, \[\], 'cancel'\)/.test(comp) && /askConfirm\(/.test(comp) && /danger: true/.test(comp) && /createSaleLock/.test(comp), 'écriture par db.returnSale (tout ou rien), après confirmation, avec verrou contre le double toucher');
ok((comp.match(/setTimeout\(/g) || []).length === 1 && !/setInterval/.test(comp), 'tablette 2 Go : UNE seule minuterie (aucun setInterval)');
ok(/db\.subscribe\(/.test(comp) && !/useState<.*Done/.test(comp), 'le bouton s\'abonne seul : une annulation ailleurs le retire');
ok(!/PosUndoLast/.test(seller) && /pos-return|réservé au responsable|responsable/i.test(readFileSync('TODO_CAISSE.md', 'utf8')), 'écran vendeur : pas de bouton (le serveur réserve l\'annulation au responsable)');
ok(!/\bdb\.(getCash|addCash|addStockMove)\b/.test(comp), 'le bouton n\'écrit jamais lui-même dans le stock ou l\'argent : tout passe par returnSale');
console.log(`\n${n - fails}/${n} contrôles OK`);
process.exit(fails ? 1 : 0);
