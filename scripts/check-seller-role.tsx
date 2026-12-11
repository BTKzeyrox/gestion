// Contrôle du VRAI rôle Vendeur (C10) : « seller » ne voit que la Caisse, en plein écran, et le serveur ne lui répond que sur ses routes.
// Le VRAI code de df-api (blocs ROLES et POS, routes, barrière, état minimal) est lu ou joué ; aucun réseau. Lancer : npm run check:seller-role
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const mem: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
g.window = g; g.document = { hidden: false, documentElement: {}, addEventListener() {}, removeEventListener() {} };
let netCalls = 0; g.fetch = async () => { netCalls++; throw new Error('RESEAU'); };

const R = await import('../src/utils/roles');
const S = await import('../src/utils/posSeller');
const { menuFor, reachableViews } = await import('../src/utils/menuGroups');
const { db } = await import('../src/db/store');
const { AppProvider } = await import('../src/context/AppContext');
const { SellerApp } = await import('../src/views/SellerApp');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const read = (p: string) => fs.readFileSync(p, 'utf8');
const src = read('supabase/functions/df-api/index.ts');
const blk = (a: string, b: string): string => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error(a); return src.slice(i, j); };
const js = (code: string, ret: string) => new Function(`${transformSync(code, { loader: 'ts' }).code}\n${ret}`)();

// ---------- 1) Le rôle existe, des deux côtés ----------
const rolesSrv = js(blk('// ===== BEGIN ROLES', '// ===== END ROLES ====='), 'return { ROLES, CREATABLE_ROLES, SELLER_ROUTES, roleOf, isOperator, isMoneyRole, isCreatableRole, canReadCol, canWriteMoneyCol, canRoute };') as any;
ok(R.ROLES.includes('seller') && R.CREATABLE_ROLES.includes('seller') && rolesSrv.ROLES.includes('seller') && rolesSrv.CREATABLE_ROLES.includes('seller'), 'le rôle « seller » existe sur le site ET sur le serveur, et le responsable peut le créer');
ok(R.ROLE_NAMES.seller[0] === 'Vendeur' && R.ROLE_NAMES.seller[1] === 'Seller', 'nom du rôle : « Vendeur » / « Seller »');
ok(rolesSrv.roleOf('seller') === 'seller' && !rolesSrv.isOperator('seller') && !rolesSrv.isMoneyRole('seller') && !R.isOperator('seller') && !R.isMoneyRole('seller'), 'le Vendeur n\'est ni opérateur (pas de vacations, présence ni paie d\'opérateur) ni responsable de l\'argent');
ok(R.isCreatableRole('admin') === false && rolesSrv.isCreatableRole('admin') === false, 'on ne crée toujours jamais un second responsable');
ok(JSON.stringify(rolesSrv.SELLER_ROUTES) === JSON.stringify(R.SELLER_ROUTES) && R.SELLER_ROUTES.join() === 'state,pos-products,pos-sales,pos-sale,pos-plan,pos-plan-save,pos-return,pos-exchange,pos-space-request,pos-product-add,pos-upload,logout', 'routes du Vendeur identiques sur le site et le serveur : state, pos-products, pos-sales, pos-sale, pos-plan, pos-plan-save, pos-return, pos-exchange (réglage éteint = refusées par le serveur), logout');

// ---------- 2) Le serveur ne répond au Vendeur que sur SES routes ----------
const cols = ['users', 'posts', 'contracts', 'settings', 'news', 'messages', 'groups', 'advances', 'payroll', 'securityLogs', 'sheets', 'leaves', 'shifts', 'reviews', ...R.MONEY_COLS];
ok(cols.every(c => !rolesSrv.canReadCol('seller', c) && !R.canReadCol('seller', c)), 'le Vendeur ne reçoit AUCUNE collection par la synchro (ni utilisateurs, ni messages, ni missions, ni argent, ni réglages)');
ok(R.MONEY_COLS.every(c => !rolesSrv.canWriteMoneyCol('seller', c)), 'le Vendeur n\'écrit jamais dans l\'argent ou le stock par la synchro');
const actions = [...new Set([...src.matchAll(/action === "([a-z][a-z0-9-]*)"/g)].map(m => m[1]))];
ok(actions.length > 60, `routes du serveur trouvées (${actions.length})`);
const allowed = actions.filter(a => rolesSrv.canRoute('seller', a));
ok(JSON.stringify(allowed.sort()) === JSON.stringify([...R.SELLER_ROUTES].sort()), `sur ${actions.length} routes du serveur, le Vendeur n'en passe que ${allowed.length} : ${allowed.sort().join(', ')}`);
ok(actions.every(a => rolesSrv.canRoute('seller', a) === R.canRoute('seller', a)) && ['sync', 'prefs', 'upload', 'story-list', 'create-user', 'set-password', 'push-subscribe', 'reminders', 'chat-read', 'backup-now', 'invoice-pay', 'audit-list', 'attendance', 'queue'].every(a => !R.canRoute('seller', a) && actions.includes(a) ), 'refusées au Vendeur : synchro, réglages, photos, stories, comptes, mot de passe, notifications, rappels, messagerie, sauvegardes, factures, journal, présence, file d\'attente');
ok(!['login', 'forgot', 'signup', 'signup-info', 'access-request', 'report-error'].some(a => !actions.includes(a)) && R.canRoute('admin', 'sync') && R.canRoute('employee', 'sync') && R.canRoute('accountant', 'invoice-pay') && !R.canRoute('employee', 'invoice-pay'), 'les autres rôles ne changent pas : admin et opérateur gardent la synchro, le Comptable ses factures, l\'opérateur toujours pas');
// barrière : après l'identification, avant TOUTE route
const gate = 'if (me.role === "seller" && !canRoute(me.role, action)) return res.status(403)';
const gateAt = src.indexOf(gate), authAt = src.indexOf('const me = await authenticate(req);\n    if (!me) return res.status(401)');
const firstRoute = src.indexOf('if (action === "state" && req.method === "GET")');
ok(gateAt > 0 && authAt > 0 && gateAt > authAt && gateAt < firstRoute && gateAt < src.indexOf('onceRoute(action, req, res, me)'), 'barrière : un Vendeur est refusé (403) juste après l\'identification, AVANT toute route et avant les routes à « numéro d\'action »');
ok(/Ce compte ne peut faire que des ventes\./.test(src) && !/\n    if \(me\.role === "seller"[^\n]*\n[^\n]*\n[^\n]*canRoute\(me\.role, action\)[^\n]*\n/.test(src), 'la barrière donne un message clair (« Ce compte ne peut faire que des ventes. »)');
ok(authAt < src.indexOf('action === "login"') === false && src.indexOf('action === "login"') < authAt, 'connexion, mot de passe oublié, inscription : avant l\'identification, donc non concernés par la barrière');

// ---------- 3) Ce que `state` renvoie au Vendeur ----------
const state = (src.match(/async function state\(req: any, res: any, me: any\) \{[\s\S]*?\n}\n/) || [''])[0];
const sellerBranch = state.indexOf("if (me.role === 'seller') return res.json(posSellerState(");
ok(sellerBranch > 0 && sellerBranch < state.indexOf('sb.from(') && sellerBranch < state.indexOf('touchPresence'), 'state : la branche Vendeur est AVANT toute lecture de la base et avant la présence (aucune autre donnée n\'est même lue)');
const pos = js(blk('// ===== BEGIN ROLES', '// ===== END ROLES =====') + blk('// ===== BEGIN POS', '// ===== END POS ====='), 'return { posCanSell, posCanReturn, posSellerState, posSalesScope };') as any;
const COLS = ['users', 'posts', 'messages', 'settings', 'cash', 'products', 'stock', 'securityLogs'];
const me = { id: 'v1', role: 'seller', name: 'Rova', username: 'rova', hr: { salaire: 'SECRET' } };
const st = pos.posSellerState(COLS, me, '2026-12-02T00:00:00Z', (u: any) => { const { hr: _h, ...rest } = u; return rest; });
ok(Object.keys(st.collections).join() === COLS.join() && COLS.filter(c => c !== 'users').every(c => st.collections[c].changed.length === 0 && st.collections[c].ids.length === 0), 'état du Vendeur : chaque collection est présente mais VIDE (même forme que pour les autres rôles)');
ok(st.collections.users.changed.length === 1 && st.collections.users.changed[0].id === 'v1' && st.collections.users.ids.join() === 'v1', 'état du Vendeur : sa propre fiche seulement');
ok(!JSON.stringify(st.collections).includes('SECRET') && !('hr' in st.collections.users.changed[0]) && st.reads.length === 0 && st.resets.length === 0 && st.signups.length === 0 && st.accessRequests.length === 0 && st.profileRequests.length === 0 && st.presence === undefined && st.queue === undefined, 'état du Vendeur : jamais le mot de passe, ni dossier RH, ni présence, ni demandes, ni messages lus');
ok(st.serverTime === '2026-12-02T00:00:00Z' && st.me.id === 'v1', 'état du Vendeur : l\'heure du serveur et « moi » sont là (le site reconnaît son compte)');

// ---------- 4) Ce que le Vendeur peut vendre ----------
ok(pos.posCanSell({ role: 'seller' }) && pos.posCanSell({ role: 'seller', can_sell: false }) && !pos.posCanSell({ role: 'seller', entry_only: true }) && !pos.posCanReturn({ role: 'seller' }), 'le Vendeur vend toujours (même sans « can_sell »), jamais « suivi par saisie », et ne rend ni n\'annule jamais une vente');
const users: any[] = [null, undefined, {}, { role: 'admin' }, { role: 'seller' }, { role: 'seller', entry_only: true }, { role: 'seller', can_sell: true }, { role: 'employee' }, { role: 'employee', can_sell: true }, { role: 'employee', can_sell: true, entry_only: true }, { role: 'team_lead', can_sell: true }, { role: 'accountant', can_sell: true }, { role: 'inconnu' }];
ok(users.every(u => S.canSellUser(u) === pos.posCanSell(u)), `règle de vente : site = serveur sur ${users.length} cas, Vendeur compris`);
ok(S.isSellerRole({ role: 'seller' }) && !S.isSellerRole({ role: 'employee', can_sell: true }) && !S.isSellerRole(null) && !S.isSellerRole({ role: 'admin' }), 'isSellerRole : seulement le rôle « seller » (un opérateur autorisé garde l\'application complète)');
const sc = pos.posSalesScope;
ok(JSON.stringify(sc({ id: 'v1', role: 'seller' }, '2026-01-01', '2026-12-02')) === '{"date":"2026-12-02","onlyMine":true}', 'ventes du Vendeur : les siennes, aujourd\'hui seulement, même s\'il demande un autre jour');
ok(/shiftAccess[\s\S]{0,200}!\['employee', 'accountant', 'team_lead'\]\.includes\(user\.role\)\) return \{ ok: true \}/.test(src), 'horaires : le Vendeur n\'est pas soumis aux vacations des opérateurs');
ok(/\? String\(user\.role\) : ''\)|isCreatableRole\(user\.role\)/.test(src) && /user\?\.role === undefined \? 'employee' : \(isCreatableRole\(user\.role\)/.test(src), 'création de compte : le rôle « seller » passe par le contrôle des rôles créables');
ok(/const sellRole = \(toSave as any\)\.role === 'employee' \|\| \(toSave as any\)\.role === 'team_lead';/.test(src), 'can_sell : jamais gardé pour un Vendeur (inutile : il vend déjà)');

// ---------- 5) Le menu et les pages ----------
ok(R.viewAllowedFor('seller', 'pos') && ['feed', 'chat', 'notifications', 'settings', 'invoices', 'storage', 'employees', 'worksheet', 'validations'].every(v => !R.viewAllowedFor('seller', v)), 'pages : le Vendeur n\'ouvre que « pos »');
ok(menuFor('seller').length === 1 && menuFor('seller')[0].tabs.length === 1 && menuFor('seller')[0].tabs[0].view === 'pos' && reachableViews('seller').join() === 'pos', 'menu du Vendeur (si du code en demandait un) : la Caisse seule');
ok(menuFor('seller', 'pos').length === 0, 'le module « Caisse » caché : plus rien pour le Vendeur');

// ---------- 6) L'écran plein ----------
mem.delta_lang = 'fr';
db.enterDemo('employee');
const html = renderToString(<AppProvider><SellerApp /></AppProvider>).replace(/<!-- -->/g, '');
mem.delta_lang = 'en';
const htmlEn = renderToString(<AppProvider><SellerApp /></AppProvider>).replace(/<!-- -->/g, '');
ok(html.includes('data-seller-app') && html.includes('data-pos-fullscreen') && html.includes('data-side-menu-button') && !html.includes('data-seller-header') && /menu=\{fullscreen \? <SideMenuButton/.test(read('src/views/PosSellerPage.tsx')) && html.includes('Ouvrir le menu') && /Mes ventes[\s\S]*Plan du stock[\s\S]*Réglages/.test(read('src/views/PosSellerPage.tsx')), 'écran plein : la Caisse avec le bouton « trois barres » (menu : Vente, Mes ventes, Plan du stock, Réglages)');
ok(/onLogout=\{requestLogout\}/.test(read('src/views/PosSellerPage.tsx')) && /data-side-menu-logout/.test(read('src/components/SideMenu.tsx')) && !/data-pos-seller-logout/.test(read('src/views/PosSellerPage.tsx')), 'la Déconnexion du vendeur est tout en bas du menu latéral (plus dans les Réglages)');
ok(htmlEn.includes('Cash register') && htmlEn.includes('Open the menu') && !/Déconnexion|Mes ventes|Caisse/.test(htmlEn), 'écran plein en anglais : aucun libellé français');
ok(!/<header|<nav|role="navigation"|data-tour=|data-sidebar|df-bottom|Actualités|Notifications|Messagerie|Messages|Statistiques|Facturation|Paramètres/i.test(html), 'écran plein : AUCUN en-tête, menu latéral, barre du bas, notifications, messages ni autre page');
ok((html.match(/<aside/g) || []).length === 1 && /<aside[^>]*>\s*<div[^>]*data-pos-ticket/.test(html), 'le seul « aside » de l\'écran est le ticket de la Caisse lui-même (pas un menu)');
ok(!/NaN|Infinity|undefined|\[object/.test(html + htmlEn), 'écran plein : pas de NaN ni undefined');
const app = read('src/views/SellerApp.tsx'), page = read('src/views/PosSellerPage.tsx'), root = read('src/Root.tsx'), main = read('src/main.tsx');
const imports = (s: string) => [...s.matchAll(/from '([^']+)'/g)].map(m => m[1]);
const forbidden = /Sidebar|BottomNav|Header|TourGuide|Notification|Chat|Messages|App(\.tsx)?$|Welcome|UpdateChip|Stories|Reminder|PushSettings|ProfileModal|CVViewer/i;
ok(imports(app).concat(imports(page)).filter(i => forbidden.test(i)).length === 0, 'l\'écran plein n\'importe AUCUN composant de menu, en-tête, notifications, messagerie, visite guidée ni profil');
ok(/import \{ hideSplash \} from '\.\.\/utils\/splash';/.test(app) && /useEffect\(\(\) => \{ hideSplash\(\); \}, \[\]\)/.test(app), 'écran plein : retire l\'écran de démarrage de index.html (sinon il resterait par-dessus la Caisse)');
ok(/<ToastHost \/>/.test(app) && /<ConfirmHost \/>/.test(app) && !/<(Sidebar|Header|BottomNav|TourGuide)/.test(app), 'seuls les messages et la confirmation sont montés (la Caisse les utilise)');
ok(/isSellerRole\(u\) \? 'seller' : canManagePos\(u\) && isGestionOn\(\) \? 'gestion' : 'app'/.test(root) && /if \(mode === 'wait'\) return null;/.test(root) && /if \(mode === 'seller'\) return <><Suspense fallback=\{null\}><SellerApp \/><\/Suspense><ActingPill \/><\/>;/.test(root) && /return <><App \/><ActingPill \/><\/>;/.test(root), 'Root : le Vendeur monte SellerApp ; tout autre rôle (et la page de connexion) monte App comme avant (plus la pastille « Revenir à mon compte admin », vide hors changement de compte) ; rien tant que la base n\'est pas prête');
ok(/import \{ Root \} from '\.\/Root';/.test(main) && /<Root \/>/.test(main) && !/<App \/>/.test(main), 'main.tsx démarre par Root');
ok(/db\.whenReady\(\)/.test(root) && /db\.subscribe\(/.test(root) && /return \(\) => \{ alive = false; off\(\); window\.removeEventListener\(GESTION_EVENT, again\); \};/.test(root), 'Root : se refait à la connexion et à la déconnexion, et se nettoie');
ok(/onLogout=\{\(\) => db\.logout\(\)\}/.test(app) && /onConfirm: \(\) => \{ onLogout\?\.\(\); \}/.test(page) && /cart\.length \? t\('Le ticket en cours sera perdu/.test(page), 'déconnexion : confirmation, avec « le ticket en cours sera perdu » s\'il y en a un');

// ---------- 7) Création du compte ----------
const emp = read('src/views/admin/EmployeesManagement.tsx');
ok(/CREATABLE_ROLES\.map\(r => <option key=\{r\} value=\{r\}>\{ROLE_NAMES\[r\]\[0\]\}<\/option>\)/.test(emp) && /newRole === 'seller' && <p data-seller-role-hint/.test(emp) && /ne voit que la Caisse, en plein écran/.test(emp), 'formulaire de création : le choix « Vendeur » apparaît dans la liste des rôles, avec son explication');
ok(!/editingUser\.role === 'seller'[^\n]*can_sell/.test(emp) && /\(editingUser\.role === 'employee' \|\| editingUser\.role === 'team_lead'\) && !\(editingUser as any\)\.entry_only/.test(emp), 'fiche d\'un Vendeur : pas de case « Peut vendre » (inutile) ; la case reste pour opérateur et chef d\'équipe');
ok(netCalls === 0, `aucun appel réseau réel (${netCalls})`);

{
  // Pleine largeur : plus de grands vides de chaque côté sur une tablette en paysage
  const mainCls = (app.match(/<main className="([^"]*)"[^>]*data-seller-main/) || [])[1] || '';
  ok(mainCls !== '' && !/max-w-/.test(mainCls) && !/mx-auto/.test(mainCls) && /\bw-full\b/.test(mainCls), 'écran vendeur : la page remplit toute la largeur (aucune largeur maximale, pas centrée)');
  ok(/lg:grid-cols-\[minmax\(0,1fr\)_clamp\(300px,22vw,360px\)\]/.test(page) && /data-pos-seller-split/.test(page), 'Caisse du vendeur en paysage : les produits prennent tout l\'espace, le ticket reste modeste (300 px au moins, 22 % de l\'écran, 360 px au plus)');
  ok(!/lg:max-w-none lg:px-4/.test(page) && /lg:max-w-none/.test(page), 'Caisse du vendeur : pas de marge en plus de celle de l\'écran (pas de double marge)');
}
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
