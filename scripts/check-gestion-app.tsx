// Contrôle de l'application PLEIN ÉCRAN du gestionnaire : qui entre, pages, sous-menus, câblage dans le site. L'essai sur navigateur réel est fait à la main (scratch).
// Lancer : npm run check:gestion-app
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { canManagePos, isCashierRole, GESTION_PAGES, isGestionPage, isSettingPage, managerViews, settingPagesFor } from '../src/utils/gestionMode';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const src = (p: string) => fs.readFileSync(p, 'utf8');

// ---- qui entre ----
ok(canManagePos({ role: 'admin' }), 'le responsable entre');
ok(canManagePos({ role: 'cashier' }) && isCashierRole({ role: 'cashier' }) && !isCashierRole({ role: 'admin' }) && !isCashierRole({ role: 'team_lead', can_manage_pos: true }), 'le Gestionnaire de Caisse (rôle dédié) entre toujours, sans interrupteur');
ok(managerViews({ role: 'cashier' }).length === 0, 'le Gestionnaire de Caisse ne reçoit aucune page du site');
ok(canManagePos({ role: 'team_lead', can_manage_pos: true }), 'un chef d\'équipe autorisé par le responsable entre');
ok(!canManagePos({ role: 'team_lead' }) && !canManagePos({ role: 'team_lead', can_manage_pos: false }) && !canManagePos({ role: 'team_lead', can_manage_pos: 'true' }), 'un chef d\'équipe non autorisé n\'entre pas (seulement « vrai » compte)');
ok(!canManagePos({ role: 'accountant', can_manage_pos: true }) && !canManagePos({ role: 'employee', can_manage_pos: true }) && !canManagePos({ role: 'seller', can_manage_pos: true }), 'comptable, opérateur et vendeur n\'entrent jamais, même avec le champ');
ok(!canManagePos(null) && !canManagePos(undefined) && !canManagePos({ role: 'team_lead', can_manage_pos: true, entry_only: true }), 'personne, ou un compte « suivi par saisie » : non');
ok(JSON.stringify(managerViews({ role: 'admin' })) === '[]' && JSON.stringify(managerViews({ role: 'team_lead', can_manage_pos: true })) === '["pos","storage"]' && managerViews({ role: 'team_lead' }).length === 0, 'pages en plus du site : seulement pour le chef autorisé (Caisse et Stockage)');

// ---- pages et sous-menus ----
ok(JSON.stringify([...GESTION_PAGES]) === '["caisse","ventes","produits","analyse","depenses","graphiques","reglages"]' && isGestionPage('produits') && !isGestionPage('finance') && !isGestionPage(3), 'sept pages : Caisse, Ventes, Produits, Analyse, Dépenses, Graphiques, Réglages');
{ const ex = fs.readFileSync('src/views/GestionExpenses.tsx', 'utf8'), ga = fs.readFileSync('src/views/GestionApp.tsx', 'utf8'); ok(/data-expense-time/.test(ex) && /data-expense-amount/.test(ex) && /getCashNet/.test(ex) && /role === 'admin'/.test(ex) && /x\.id !== 'depenses' \|\| user\?\.role === 'admin'/.test(ga), 'page Dépenses : heure, catégorie, montant, jour par jour ; responsable seulement'); }
ok(JSON.stringify(settingPagesFor({ role: 'admin' })) === '["affichage","conditions","compte","aide"]', 'réglages du responsable : Affichage, Conditions, Compte, Aide');
ok(JSON.stringify(settingPagesFor({ role: 'team_lead', can_manage_pos: true })) === '["affichage","compte","aide"]', 'réglages du chef : sans « Conditions » (les règles de la Caisse restent au responsable)');
ok(isSettingPage('aide') && !isSettingPage('stock'), 'sous-menu inconnu refusé');

// ---- câblage ----
const root = src('src/Root.tsx'), app = src('src/App.tsx'), gest = src('src/views/GestionApp.tsx'), side = src('src/components/Sidebar.tsx'), gs = src('src/views/GestionSettings.tsx'), gg = src('src/views/GestionGraphs.tsx');
ok(/canManagePos\(u\) && \(isCashierRole\(u\) || isGestionOn\(\)\) \? 'gestion'/.test(root) && /<GestionApp \/>/.test(root) && /addEventListener\(GESTION_EVENT/.test(root), 'Root : monte GestionApp seulement si le droit ET le mode plein écran sont là (le Gestionnaire de Caisse y est toujours)');
ok((app.match(/<OpenGestion page=/g) || []).length === 3 && /canManagePos\(viewUser\) \? <OpenGestion/.test(app), 'site : « Caisse » et « Stockage » ouvrent l\'appli plein écran (responsable) ; le chef autorisé aussi');
ok(/managerViews\(viewUser\)/.test(app) && /canManagePos\(currentUser\)/.test(side), 'site : le chef autorisé reçoit les entrées Caisse et Stockage dans son menu');
ok(!/<(Sidebar|TopBar|BottomNav|TourGuide|ChatView)/.test(gest) && /<ConfirmHost \/>/.test(gest) && /<ToastHost \/>/.test(gest), 'appli plein écran : ni menu du site, ni messagerie, ni visite guidée');
ok(/<SideMenuButton/.test(gest) && /<SideMenu /.test(gest) && !/data-gestion-rail|data-gestion-bottom/.test(gest) && /hidden=\{!posShown\}/.test(gest), 'menu : bouton trois barres + panneau latéral (plus de barre du bas) ; la Caisse reste montée (le ticket n\'est pas perdu)');
ok(/onLogout=\{logout\}/.test(gest) && /data-side-menu-logout/.test(src('src/components/SideMenu.tsx')) && /data-side-menu-button/.test(src('src/components/SideMenu.tsx')), 'Déconnexion tout en bas du menu latéral');
ok(/useEffect\(\(\) => \{ if \(!canManagePos\(user\)\) setGestionOn\(false\); \}/.test(gest), 'si le droit est retiré, retour au site');
ok(/StoragePage/.test(gest) && /GestionGraphs/.test(gest) && /GestionSettings/.test(gest) && /<PosPage forceTab=/.test(gest), 'pages : Caisse/Ventes (PosPage), Produits (StoragePage), Graphiques, Réglages');
ok(/isAdmin \? <GraphsMoney/.test(gg.replace(/\{isAdmin && <GraphsMoney/, 'isAdmin ? <GraphsMoney')) && /const grp[^\n]*isAdmin \? group : 'stock'/.test(gg), 'graphiques : le chef ne voit que Stock (Argent contient les salaires)');
ok(/settingPagesFor\(user\)/.test(gs) && /data-gestion-back-site/.test(gs) && !/data-gestion-logout/.test(gs), 'réglages : sous-menus selon le rôle, Retour au site (la Déconnexion est dans le menu latéral, plus ici)');

// ---- serveur : le chef gestionnaire (même règle que le site, et seulement 4 collections) ----
const srv = src('supabase/functions/df-api/index.ts');
const rolesBlock = srv.slice(srv.indexOf('// ===== BEGIN ROLES'), srv.indexOf('// ===== END ROLES ====='));
const S: any = new Function(`${transformSync(rolesBlock, { loader: 'ts' }).code}\nreturn { posCanManage, canMoneyCol, POS_COLS, MONEY_COLS, isMoneyRole };`)();
const people: any[] = [];
for (const role of ['admin', 'accountant', 'team_lead', 'employee', 'seller']) for (const can of [undefined, true, false, 'true']) for (const eo of [undefined, true]) people.push({ role, can_manage_pos: can, entry_only: eo });
ok(people.every(u => S.posCanManage(u) === canManagePos(u)) && S.posCanManage(null) === false, `serveur = site (posCanManage = canManagePos) sur ${people.length} cas`);
const chef = { role: 'team_lead', can_manage_pos: true }, plain = { role: 'team_lead' }, acc = { role: 'accountant' };
ok(['products', 'stock', 'cash', 'clients'].every(c => S.canMoneyCol(chef, c)), 'serveur : le chef gestionnaire passe sur produits, stock, caisse, clients');
ok(['suppliers', 'purchases', 'invoices', 'quotes', 'entries', 'securityLogs', 'users', 'settings'].every(c => !S.canMoneyCol(chef, c)), 'serveur : le chef gestionnaire ne passe JAMAIS sur fournisseurs, achats, factures, devis, écritures, journal, comptes, réglages');
ok(S.MONEY_COLS.every((c: string) => !S.canMoneyCol(plain, c)) && S.MONEY_COLS.every((c: string) => S.canMoneyCol(acc, c)), 'serveur : un chef sans l\'autorisation n\'a rien ; le Comptable garde toutes les collections d\'argent');
ok(/\(posCanManage\(me\) \|\| me\.role === "seller"/.test(srv) && /const posCanReturn = \(me: any\): boolean => posCanManage\(me\)/.test(srv) && /if \(!posCanManage\(me\)\) return posForbidden\(res\);\n  const b = req\.body;\n  if \(!b \|\| typeof b\.user_id/.test(srv), 'serveur : vendre, rendre et décider d\'un changement de stockage = responsable ou chef gestionnaire');
ok(/wantMgr = admin \? \(rec as any\)\.can_manage_pos === true : \(existing as any\)\?\.can_manage_pos === true/.test(srv) && /wantMgr && \(toSave as any\)\.role === 'team_lead' && !isEntryOnly\(existing\)/.test(srv), 'serveur : « can_manage_pos » ne se donne que par le responsable, et seulement à un chef d\'équipe avec compte');
ok(/\(!canReadCol\(me\.role, col\) && !\(posCanManage\(me\) && POS_COLS\.includes\(col\)\)\)/.test(srv), 'serveur : la lecture (state) ouvre ces 4 collections au chef gestionnaire et rien d\'autre');
const emp = src('src/views/admin/EmployeesManagement.tsx');
ok(/data-employee-can-manage/.test(emp) && /editingUser\.role === 'team_lead' && !\(editingUser as any\)\.entry_only \? \{ can_manage_pos: editCanManage \|\| undefined \}/.test(emp), 'fiche employé : interrupteur « Gestionnaire de Caisse » pour un chef d\'équipe seulement (le responsable a seul cette fiche)');
ok(/!\(\(r\.view === 'pos' \|\| r\.view === 'storage'\) && canManagePos\(db\.currentUser\)\)/.test(app), 'site : « Retour au site » n\'arrive plus sur Caisse/Stockage (sinon l\'appli se rouvre seule)');
console.log(fails ? `\n${fails} échec(s) sur ${n}` : `\nTout est bon (${n}/${n}).`);
process.exit(fails ? 1 : 0);
