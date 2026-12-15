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

// Le Maître de contrôle agit partout comme un responsable
for (const a of ['sync', 'pos-sale', 'pos-products', 'backup-now', 'switch-account', 'prefs']) ok(R.canRoute('superadmin', a), `superadmin accepté sur ${a}`);
ok(has(/isSuperUser\(me\) && !action\.startsWith\("super-"\) && action !== "logout" && action !== "set-password"\) me = \{ \.\.\.me, role: "admin", super: true \}/), 'serveur : droits de responsable, vraie fiche jamais réécrite (logout et set-password gardent le vrai rôle)');
ok(has(/role: 'admin', super: true \}/), 'connexion : se présente comme responsable avec super:true');
ok(has(/\(adm\.role !== 'admin' && !isSuperUser\(adm\)\)/), 'changer de compte possible depuis le Maître de contrôle');
// Pages fermées
ok(has(/me\.role === "seller" && ac\.seller === false/) && has(/me\.role === "cashier" && ac\.gestion === false/) && has(/ac\.site === false/), 'pages fermées : vendeur, gestionnaire de caisse, site refusés par le serveur');
ok(has(/code: "closed"/) && has(/closed: await superClosed\(\)/), 'serveur : réponse « closed » et liste envoyée au site');
ok(!has(/if \(isSuperUser\(me\)\) \{[^}]*closed/), 'le Maître de contrôle n\'est jamais bloqué');
const root = readFileSync('src/Root.tsx', 'utf8');
ok(/u\?\.super/.test(root) && /data-super-switch/.test(root) && /data-page-closed/.test(root), 'Root : barre de pages du Maître de contrôle et écran « Page fermée »');
ok(/!!me && !isSuper && \(db\.serverClosed/.test(root), 'Root : « Page fermée » jamais pour le Maître de contrôle');
// Les autres rôles n'ont rien de « super-* » (le serveur répond 404 avant tout)
ok(has(/action\.startsWith\("super-"\) && !isSuperUser\(me\)\) return res\.status\(404\)/), 'routes super-* : 404 pour tout autre compte (admin compris)');
ok(has(/\(me\.role === "seller" \|\| me\.role === "cashier"\) && !canRoute/), 'porte des routes : vendeur et gestionnaire restent limités');
// Aucune donnée de la Caisse pour lui, compte invisible et intouchable pour les autres
ok(!has(/me\.role === 'superadmin'\) return res\.json\(\{ collections/), 'state : plus de réponse vide pour le Maître de contrôle (il voit tout)');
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
