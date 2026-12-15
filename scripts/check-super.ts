// Contrôle du « Maître de contrôle » (compte superadmin) : le serveur ne lui répond que sur ses routes, personne d'autre n'y a accès, le compte est caché et intouchable. Lancer : npm run check:super
import { readFileSync } from 'node:fs';
import * as R from '../src/utils/roles';

let fails = 0;
const ok = (c: boolean, name: string) => { if (!c) { fails++; console.log(`ECHEC ${name}`); } else console.log(`OK    ${name}`); };
const src = readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const has = (re: RegExp) => re.test(src);

// Règles du site = règles du serveur
const sv = (src.match(/const SUPER_ROUTES = \[([^\]]*)\]/) || [])[1]?.replace(/["'\s]/g, '').split(',');
ok(JSON.stringify(sv) === JSON.stringify(R.SUPER_ROUTES), 'SUPER_ROUTES identiques (site / serveur)');
ok(has(/const SUPER_ID = "u-superadmin"/) && R.SUPER_ID === 'u-superadmin', 'même numéro de compte');
ok(R.isSuperUser({ id: 'u-superadmin', role: 'superadmin' }) && !R.isSuperUser({ id: 'x', role: 'superadmin' }) && !R.isSuperUser({ id: 'u-superadmin', role: 'admin' }), 'isSuperUser : rôle ET numéro');

// Le Maître de contrôle ne répond QUE sur ses routes
for (const a of ['sync', 'pos-sale', 'pos-products', 'backup-now', 'errors', 'audit-list', 'switch-account', 'invoice-issue', 'prefs']) ok(!R.canRoute('superadmin', a), `superadmin refusé sur ${a}`);
for (const a of R.SUPER_ROUTES) ok(R.canRoute('superadmin', a), `superadmin accepté sur ${a}`);
// Les autres rôles n'ont rien de « super-* » (le serveur répond 404 avant tout)
ok(has(/action\.startsWith\("super-"\) && !isSuperUser\(me\)\) return res\.status\(404\)/), 'routes super-* : 404 pour tout autre compte (admin compris)');
ok(has(/\(me\.role === "seller" \|\| me\.role === "cashier" \|\| me\.role === "superadmin"\) && !canRoute/), 'porte des routes : superadmin limité à SUPER_ROUTES');
// Aucune donnée de la Caisse pour lui, compte invisible et intouchable pour les autres
ok(has(/me\.role === 'superadmin'\) return res\.json\(\{ collections: \{\}/), 'state : aucune collection pour le Maître de contrôle');
ok(has(/r\.data\?\.role !== 'superadmin'\); ids = \(ids \|\| \[\]\)\.filter\(\(r: any\) => r\.id !== SUPER_ID\)/), 'liste des comptes : le compte est caché');
ok(has(/rec\.id === SUPER_ID \|\| rec\.role === 'superadmin' \|\| existing\?\.role === 'superadmin'\)/), 'synchro : personne ne crée ni ne change ce compte');
ok(has(/id === SUPER_ID \|\| u\?\.role === 'superadmin'\) \{ rejected\.push/), 'synchro : personne ne supprime ce compte');
ok(has(/target\.role === "superadmin"\) return \{ status: 403/), 'changer de compte : refusé sur ce compte');
ok(has(/target === SUPER_ID && me\.id !== SUPER_ID/), 'mot de passe : l\'admin ne peut pas toucher ce compte');
ok(!/CREATABLE_ROLES = \[[^\]]*superadmin/.test(src), 'superadmin non créable depuis le site');
// Mot de passe provisoire : tiré au hasard, jamais écrit dans le code
ok(has(/randomBytes\(12\)/) && !has(/password: ["'][A-Za-z0-9]{8,}["']/), 'mot de passe provisoire aléatoire, rien en clair dans le code');
ok(has(/must_change: _m/), 'mot de passe provisoire : l\'obligation de le changer disparaît une fois changé');
console.log(fails ? `\n${fails} ECHEC` : '\nMaître de contrôle : tout est bon.');
process.exit(fails ? 1 : 0);
