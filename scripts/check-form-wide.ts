// Formulaires en fenêtre : sur grand écran, sections / colonnes (pas une longue colonne étroite comme sur mobile). Lancer : npm run check:form-wide
import { readFileSync } from 'node:fs';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const emp = readFileSync('src/views/admin/EmployeesManagement.tsx', 'utf8');
const add = emp.slice(emp.indexOf('{showAddModal && ('), emp.indexOf('{/* REVIEW ADVANCE MODAL'));
ok(/lg:max-w-none/.test(add) && /data-form-section="compte"/.test(add) && /data-form-section="profil"/.test(add) && /lg:grid-cols-2/.test(add), 'ajout d\'un opérateur : fenêtre large + sections Compte / Profil sur grand écran');
ok(/grid-cols-1 lg:grid-cols-2/.test(add) && /grid-cols-1/.test(add), 'ajout d\'un opérateur : une seule colonne sur téléphone');
const edit = emp.slice(emp.indexOf('{/* EDIT USER MODAL */}'), emp.indexOf('{/* ADD USER MODAL */}'));
ok(/lg:max-w-none/.test(edit) && /data-form-wide/.test(edit) && /lg:grid-cols-2/.test(edit), 'modification d\'un opérateur : fenêtre large + deux colonnes');
const ed = readFileSync('src/views/employee/EmployeeDashboard.tsx', 'utf8');
ok((ed.match(/df-form-cols/g) || []).length >= 2, 'début et fin de session : deux colonnes');
const pg = readFileSync('src/components/PostsGrid20.tsx', 'utf8');
ok(/df-form-cols/.test(pg) && /df-page-form/.test(pg) && /data-form-open/.test(pg), 'nouvelle mission : sur grand écran, page à la place de la liste, en deux colonnes');
ok((ed.match(/df-page-form/g) || []).length === 2 && /data-form-open/.test(ed), 'début et fin de session : sur grand écran, ils remplacent la page (plus de fenêtre)');
const css = readFileSync('src/index.css', 'utf8');
ok(/@media \(min-width: 1024px\)\s*\{\s*\.df-form-cols \{ display: grid/.test(css) && /:last-child, \.df-form-cols > \[data-span-all\]/.test(css), 'style : deux colonnes dès 1024 px, boutons sur toute la largeur');
ok((emp.match(/df-page-form/g) || []).length === 2 && /formOpen \? 'lg:hidden'/.test(emp) && /data-page-back/.test(emp), 'opérateur : sur grand écran le formulaire remplace la liste (page, pas fenêtre) avec « Retour à la liste »');
ok(/\.df-page-form \{ position: static !important/.test(css), 'style : le formulaire n\'est plus une fenêtre dès 1024 px');
{ const pages = ['src/views/admin/PerformancePage.tsx', 'src/views/hr/HrPage.tsx', 'src/views/admin/DirectionPage.tsx', 'src/views/admin/HistoryPage.tsx', 'src/views/admin/TreasuryPage.tsx', 'src/views/admin/AccountingPage.tsx', 'src/views/admin/ClientsPage.tsx', 'src/views/admin/SettingsView.tsx', 'src/views/NotificationsPage.tsx', 'src/views/TeamValidations.tsx'];
  ok(pages.every(f => !/max-w-(2xl|3xl|4xl|5xl|6xl|7xl) mx-auto/.test(readFileSync(f, 'utf8'))), 'onglets et pages : plus de marges vides sur les côtés en grand écran (largeur pleine dès 1024 px)'); }
ok(/\[data-form-open\] > :not\(\.df-page-form\):not\(\.fixed\)/.test(css), 'style : la page derrière est cachée, pas les messages flottants');
ok(/xl:grid-cols-2/.test(readFileSync('src/views/hr/LeavesSection.tsx', 'utf8')) && /xl:grid-cols-2/.test(readFileSync('src/views/hr/DossiersSection.tsx', 'utf8')), 'RH : congés et dossiers en deux colonnes sur très grand écran');
ok(/df-cards-2/.test(readFileSync('src/views/admin/PerformanceScores.tsx', 'utf8')) && /xl:grid-cols-2/.test(readFileSync('src/views/hr/ReviewsSection.tsx', 'utf8')) && /\.df-cards-2 \{ display: grid/.test(css), 'performance (scores) et évaluations : cartes côte à côte sur très grand écran');
{ const w = readFileSync('src/views/WorksheetView.tsx', 'utf8');
  ok(/lg:max-w-none/.test(w) && /data-worksheet-people/.test(w) && /lg:grid-cols-2 2xl:grid-cols-3/.test(w) && /lg:w-auto lg:min-w-\[320px\]/.test(w), 'feuille du jour : pleine largeur, personnes en colonnes, bouton enregistrer non étiré sur grand écran'); }
{ const css = readFileSync('src/index.css', 'utf8');
  ok(['f8fafc', '047857', 'd1fae5'].every(c => css.includes(`html.theme-dark body [data-guide-ui] [class*="bg-[#${c}]"]`)), 'guide et aide : fenêtres gardent leurs couleurs en thème sombre'); }
{ const f = readFileSync('src/views/FeedView.tsx', 'utf8'), g = readFileSync('src/components/PostsGrid20.tsx', 'utf8'), tb = readFileSync('src/components/TopBar.tsx', 'utf8');
  ok(!/<header/.test(f) && !/<header/.test(g), 'publications : pas de balise header (le thème sombre la peint en bande foncée)');
  ok(/--bell-gap/.test(tb) && /data-notif-panel/.test(tb), 'cloche : la fenêtre s\'élargit jusqu\'au bord de l\'en-tête'); }
{ const { pathOf } = await import('../src/utils/headerPath');
  const nav = () => {};
  const a = pathOf('admin', 'validations', '', 'stats', 'fr', nav).map(p => p.label).join(' > ');
  const b = pathOf('admin', 'feed', '', 'stats', 'fr', nav).map(p => p.label).join(' > ');
  const c = pathOf('admin', 'stats', '', 'finance', 'fr', nav).map(p => p.label).join(' > ');
  const d = pathOf('admin', 'notifications', '', 'stats', 'fr', nav).map(p => p.label).join(' > ');
  ok(a === 'Gestion Pro > Missions > À valider' && b === 'Gestion Pro > Actualités' && /^Gestion Pro > Argent > Finances$/.test(c) && d === 'Gestion Pro > Notifications', 'chemin du header : Gestion Pro › entrée › onglet (' + [a, b, c, d].join(' | ') + ')');
  const tb = readFileSync('src/components/TopBar.tsx', 'utf8');
  ok(/<HeaderPath/.test(tb) && /xl:absolute/.test(tb), 'header : chemin à gauche, recherche centrée sur grand écran'); }
{ const css = readFileSync('src/index.css', 'utf8');
  ok(/\* \{ scrollbar-width: thin; scrollbar-color: transparent transparent; \}/.test(css) && /\*:hover \{ scrollbar-color: var\(--df-sb-thumb\) transparent; \}/.test(css), 'barre de défilement modèle C : fine, invisible au repos, visible au survol'); ok(/html, html:hover \{ scrollbar-width: none; \}/.test(css) && /html::-webkit-scrollbar \{ display: none; \}/.test(css), 'barre de la page : cachée (boutons haut et bas gardés)'); }
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
