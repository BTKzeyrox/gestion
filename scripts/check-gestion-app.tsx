// Contrôle de l'application PLEIN ÉCRAN du gestionnaire : qui entre, pages, sous-menus, câblage dans le site. L'essai sur navigateur réel est fait à la main (scratch).
// Lancer : npm run check:gestion-app
import fs from 'node:fs';
import { canManagePos, GESTION_PAGES, isGestionPage, isSettingPage, managerViews, settingPagesFor } from '../src/utils/gestionMode';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const src = (p: string) => fs.readFileSync(p, 'utf8');

// ---- qui entre ----
ok(canManagePos({ role: 'admin' }), 'le responsable entre');
ok(canManagePos({ role: 'team_lead', can_manage_pos: true }), 'un chef d\'équipe autorisé par le responsable entre');
ok(!canManagePos({ role: 'team_lead' }) && !canManagePos({ role: 'team_lead', can_manage_pos: false }) && !canManagePos({ role: 'team_lead', can_manage_pos: 'true' }), 'un chef d\'équipe non autorisé n\'entre pas (seulement « vrai » compte)');
ok(!canManagePos({ role: 'accountant', can_manage_pos: true }) && !canManagePos({ role: 'employee', can_manage_pos: true }) && !canManagePos({ role: 'seller', can_manage_pos: true }), 'comptable, opérateur et vendeur n\'entrent jamais, même avec le champ');
ok(!canManagePos(null) && !canManagePos(undefined) && !canManagePos({ role: 'team_lead', can_manage_pos: true, entry_only: true }), 'personne, ou un compte « suivi par saisie » : non');
ok(JSON.stringify(managerViews({ role: 'admin' })) === '[]' && JSON.stringify(managerViews({ role: 'team_lead', can_manage_pos: true })) === '["pos","storage"]' && managerViews({ role: 'team_lead' }).length === 0, 'pages en plus du site : seulement pour le chef autorisé (Caisse et Stockage)');

// ---- pages et sous-menus ----
ok(JSON.stringify([...GESTION_PAGES]) === '["caisse","ventes","produits","graphiques","reglages"]' && isGestionPage('produits') && !isGestionPage('finance') && !isGestionPage(3), 'cinq pages : Caisse, Ventes, Produits, Graphiques, Réglages');
ok(JSON.stringify(settingPagesFor({ role: 'admin' })) === '["affichage","conditions","compte","aide"]', 'réglages du responsable : Affichage, Conditions, Compte, Aide');
ok(JSON.stringify(settingPagesFor({ role: 'team_lead', can_manage_pos: true })) === '["affichage","compte","aide"]', 'réglages du chef : sans « Conditions » (les règles de la Caisse restent au responsable)');
ok(isSettingPage('aide') && !isSettingPage('stock'), 'sous-menu inconnu refusé');

// ---- câblage ----
const root = src('src/Root.tsx'), app = src('src/App.tsx'), gest = src('src/views/GestionApp.tsx'), side = src('src/components/Sidebar.tsx'), gs = src('src/views/GestionSettings.tsx'), gg = src('src/views/GestionGraphs.tsx');
ok(/canManagePos\(u\) && isGestionOn\(\) \? 'gestion'/.test(root) && /<GestionApp \/>/.test(root) && /addEventListener\(GESTION_EVENT/.test(root), 'Root : monte GestionApp seulement si le droit ET le mode plein écran sont là');
ok((app.match(/<OpenGestion page=/g) || []).length === 3 && /canManagePos\(viewUser\) \? <OpenGestion/.test(app), 'site : « Caisse » et « Stockage » ouvrent l\'appli plein écran (responsable) ; le chef autorisé aussi');
ok(/managerViews\(viewUser\)/.test(app) && /canManagePos\(currentUser\)/.test(side), 'site : le chef autorisé reçoit les entrées Caisse et Stockage dans son menu');
ok(!/<(Sidebar|TopBar|BottomNav|TourGuide|ChatView)/.test(gest) && /<ConfirmHost \/>/.test(gest) && /<ToastHost \/>/.test(gest), 'appli plein écran : ni menu du site, ni messagerie, ni visite guidée');
ok(/data-gestion-rail/.test(gest) && /data-gestion-bottom/.test(gest) && /hidden=\{!posShown\}/.test(gest), 'menu à gauche + barre du bas ; la Caisse reste montée (le ticket n\'est pas perdu)');
ok(/useEffect\(\(\) => \{ if \(!canManagePos\(user\)\) setGestionOn\(false\); \}/.test(gest), 'si le droit est retiré, retour au site');
ok(/StoragePage/.test(gest) && /GestionGraphs/.test(gest) && /GestionSettings/.test(gest) && /<PosPage forceTab=/.test(gest), 'pages : Caisse/Ventes (PosPage), Produits (StoragePage), Graphiques, Réglages');
ok(/isAdmin \? <GraphsMoney/.test(gg.replace(/\{isAdmin && <GraphsMoney/, 'isAdmin ? <GraphsMoney')) && /const grp[^\n]*isAdmin \? group : 'stock'/.test(gg), 'graphiques : le chef ne voit que Stock (Argent contient les salaires)');
ok(/settingPagesFor\(user\)/.test(gs) && /data-gestion-back-site/.test(gs) && /data-gestion-logout/.test(gs), 'réglages : sous-menus selon le rôle, Retour au site, Déconnexion');
console.log(fails ? `\n${fails} échec(s) sur ${n}` : `\nTout est bon (${n}/${n}).`);
process.exit(fails ? 1 : 0);
