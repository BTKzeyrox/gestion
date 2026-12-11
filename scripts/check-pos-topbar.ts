// Barre fixe du haut de la Caisse, solution B (BTK, 2026-12-05) : rangée 1 recherche + calculatrice, rangée 2 stockage / Favoris / Trier / onglets ; boutons rares hors de la barre.
import { readFileSync } from 'node:fs';
let n = 0, fails = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC ' + m); } };
const bar = readFileSync('src/components/pos/PosTopBar.tsx', 'utf8'), admin = readFileSync('src/views/admin/PosPage.tsx', 'utf8'), seller = readFileSync('src/views/PosSellerPage.tsx', 'utf8'), sortBar = readFileSync('src/components/pos/PosSortBar.tsx', 'utf8');
ok(/data-pos-topbar/.test(bar) && /data-pos-topbar-row2/.test(bar) && /overflow-x-auto flex-nowrap/.test(bar), 'barre : deux rangées, la 2e défile à l\'horizontale');
ok(/data-pos-fav-toggle/.test(bar) && !/data-pos-sort-open/.test(bar) && /role="tablist"/.test(bar) && /data-pos-calc-toggle/.test(bar), 'barre : Favoris, onglets et calculatrice (le tri est dans la page Réglages, plus sur la barre)');
const setPage = readFileSync('src/components/pos/PosSettingsPage.tsx', 'utf8');
ok(/data-pos-settings-toggle/.test(bar) && /<PosSettingsPage/.test(bar) && /data-pos-settings-page/.test(setPage) && /data-pos-theme-toggle/.test(setPage) && /onToggleTheme/.test(setPage) && /PosSortBar/.test(setPage) && /PosColsPicker/.test(setPage), 'engrenage : ouvre la page Réglages (thème, tri, colonnes)');
ok(/#facc15/.test(bar) && /#fb923c/.test(bar) && /min-h-\[56px\]/.test(bar), 'barre : calculatrice jaune vif (couleur fixe), orange quand elle est ouverte');
ok((bar.match(/min-h-\[(40|48|56)px\]/g) || []).length >= 3 && !/min-h-\[(2\d|3[0-9])px\]/.test(bar), 'barre : cibles tactiles de 40 px au moins');
ok(/variant === 'list'/.test(sortBar) && /Défaut/.test(sortBar) && /'Stock'/.test(sortBar) && /min-h-\[48px\]/.test(sortBar), 'feuille Trier : liste claire (Défaut, Favoris, Nom, Prix, Stock, Plus vendus)');
ok(/hide: \['week', 'month'\]/.test(seller) && !/hide/.test(admin.split('<PosTopBar')[1].split('/>')[0] || ''), '« Plus vendus 7 j / 30 j » : responsable seulement');
for (const [name, src] of [['responsable', admin], ['vendeur', seller]] as const) {
  ok(/<PosTopBar/.test(src) && /topBar\(true\)/.test(src) && /topBar\(false\)/.test(src), `Caisse ${name} : la barre est dans l'onglet Vente et dans les autres onglets`);
  ok(!/data-pos-viewbar/.test(src) && !/role="tablist"/.test(src), `Caisse ${name} : plus d'ancienne rangée de tri ni d'onglets dans la page`);
  ok(!/<button[^>]*data-pos-calc-toggle/.test(src), `Caisse ${name} : la calculatrice est un bouton de la barre`);
}
ok(/chips=\{spaces\.length > 1/.test(admin) && /Stockage qui vend/.test(admin), 'Caisse responsable : le choix du stockage est dans la barre quand il y a plusieurs stockages');
ok(/data-pos-refresh/.test(seller) && /onLogout=\{requestLogout\}/.test(seller) && !/<PosTopBar[\s\S]{0,1500}onLogout=\{requestLogout\}/.test(seller), 'Caisse vendeur : Actualiser reste dans les Réglages, Déconnexion tout en bas du menu latéral, hors de la barre');
ok(/useSyncExternalStore\(onUpdateAvailable, hasUpdatePending/.test(seller) && /data-pos-seller-update/.test(seller) && /fullscreen && updateReady/.test(seller) && /cart\.length\) \{ applyUpdate\(\)/.test(seller), 'Caisse vendeur : bouton « Mettre à jour » dans la page (pas d\'en-tête), avertit si un ticket est en cours');
ok(/data-pos-settings-back/.test(setPage) && /Retour à la vente/.test(setPage) && /e\.key === 'Escape'\) onClose\(\)/.test(setPage) && /min-h-\[52px\]/.test(setPage), 'réglages : grand bouton « Retour à la vente » et touche Échap');
console.log(`\n${n - fails}/${n} contrôles réussis`);
if (fails) process.exit(1);
