// Application PLEIN ÉCRAN du gestionnaire : Caisse, Ventes, Produits et stock, Graphiques, Réglages (avec sous-menus). Séparée du site : pas de menu du site, pas de messagerie, pas de visite guidée.
// Utilisé par : Root.tsx (quand `canManagePos` et le mode plein écran est allumé : bouton « Caisse » du site). Règles pures : utils/gestionMode.ts. Contrôlé par : npm run check:gestion-app.
// Menu : un bouton « trois barres » ouvre un panneau (components/SideMenu.tsx) avec les 5 pages et « Déconnexion » en bas. La Caisse reste montée quand on change de page : le ticket en cours n'est jamais perdu. Sur Caisse et Ventes, le bouton est sur la même ligne que la recherche et la calculatrice (pas d'en-tête, comme la Caisse du vendeur) ; les autres pages ont un petit en-tête. « Retour au site » est dans le menu (et dans Réglages › Compte).
import { useBackClose } from '../utils/useBackClose';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BarChart3, ArrowLeft, Package, Receipt, Settings, ShoppingCart, TrendingUp, Wallet } from 'lucide-react';
import { SideMenu, SideMenuButton } from '../components/SideMenu';
import { askConfirm } from '../components/ConfirmModal';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { ToastHost } from '../components/ToastHost';
import { ConfirmHost } from '../components/ConfirmModal';
import { ActingBar } from '../components/ActingBar';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { hideSplash } from '../utils/splash';
import { productRoutine, readMuted } from '../utils/productRoutine';
import { todayMada } from '../utils/stats';
import { canManagePos, readGestionPage, setGestionOn, writeGestionPage, type GestionPage } from '../utils/gestionMode';
import { ShopBadge } from '../components/pos/ShopBadge';

const PosPage = lazy(() => import('./admin/PosPage').then(m => ({ default: m.PosPage })));
const StoragePage = lazy(() => import('./admin/StoragePage').then(m => ({ default: m.StoragePage })));
const GestionAnalyse = lazy(() => import('./GestionAnalyse').then(m => ({ default: m.GestionAnalyse })));
const GestionExpenses = lazy(() => import('./GestionExpenses').then(m => ({ default: m.GestionExpenses })));
const GestionGraphs = lazy(() => import('./GestionGraphs').then(m => ({ default: m.GestionGraphs })));
const GestionSettings = lazy(() => import('./GestionSettings').then(m => ({ default: m.GestionSettings })));

const HEADER = 52; // px : hauteur de la barre du haut (les barres collantes de la Caisse s'y accrochent par --hdr)
const NAV: { id: GestionPage; fr: string; en: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }> }[] = [
  { id: 'caisse', fr: 'Caisse', en: 'Register', icon: ShoppingCart },
  { id: 'ventes', fr: 'Ventes', en: 'Sales', icon: Receipt },
  { id: 'produits', fr: 'Produits', en: 'Products', icon: Package },
  { id: 'analyse', fr: 'Analyse', en: 'Analysis', icon: TrendingUp },
  { id: 'depenses', fr: 'Dépenses', en: 'Expenses', icon: Wallet },
  { id: 'graphiques', fr: 'Graphiques', en: 'Charts', icon: BarChart3 },
  { id: 'reglages', fr: 'Réglages', en: 'Settings', icon: Settings },
];

export const GestionApp: React.FC = () => {
  const { lang, theme } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const isLight = theme === 'light';
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  useEffect(() => { hideSplash(); }, []);
  const [page, setPageState] = useState<GestionPage>(readGestionPage);
  const [seen, setSeen] = useState<Set<GestionPage>>(() => new Set([readGestionPage()])); // une page n'est montée qu'à sa première visite
  const [forceTab, setForceTab] = useState<{ tab: 'sell' | 'sales' | 'credits'; n: number }>({ tab: readGestionPage() === 'ventes' ? 'sales' : 'sell', n: 0 });
  const go = (p: GestionPage) => {
    setPageState(p); writeGestionPage(p); setSeen(s => (s.has(p) ? s : new Set(s).add(p)));
    if (p === 'caisse' || p === 'ventes') setForceTab(f => ({ tab: p === 'ventes' ? 'sales' : 'sell', n: f.n + 1 }));
    try { window.scrollTo({ top: 0 }); } catch { /* pas de fenêtre */ }
  };
  const user = db.getCurrentUser();
  useEffect(() => { if (!canManagePos(user)) setGestionOn(false); }, [user]); // le droit a été retiré (ou déconnexion) : retour au site
  const pending = db.getUsers().filter(u => u.space_request).length; // demandes de changement de stockage à valider (page Produits)
  const muted = readMuted();
  const routineRows = productRoutine(db.getProducts(), db.getStockMoves(), todayMada()).filter(r => !muted.has(r.product.id));
  const nRestock = routineRows.filter(r => r.restock).length, nLate = routineRows.filter(r => r.cls === 'late').length, routineTodo = nRestock + nLate;
  const dayKey = todayMada();
  const [bannerOff, setBannerOff] = useState(() => { try { return localStorage.getItem('df_routine_banner') === dayKey; } catch { return false; } }); // fermée = cachée jusqu'à demain // pastille du menu : produits à racheter ou en retard
  const posShown = page === 'caisse' || page === 'ventes';
  const [menuOpen, setMenuOpen] = useState(false);
  useBackClose(page !== 'caisse', () => go('caisse')); // « Retour » du téléphone : Produits / Graphiques / Réglages / Ventes → la Caisse (et seulement ensuite on quitte)
  const pageItems = NAV.filter(x => x.id !== 'depenses' || user?.role === 'admin').map(x => ({ id: x.id, label: l === 'en' ? x.en : x.fr, icon: x.icon, on: page === x.id, badge: x.id === 'produits' ? pending : x.id === 'analyse' ? routineTodo : 0, onClick: () => go(x.id) }));
  const items = user?.role === 'cashier' ? pageItems : [...pageItems, { id: 'back', label: t('Retour au site', 'Back to the site'), icon: ArrowLeft, onClick: () => setGestionOn(false) }]; // le Gestionnaire de Caisse n'a pas de site à retrouver
  const current = pageItems.find(x => x.id === page);
  const menuButton = <SideMenuButton onClick={() => setMenuOpen(true)} open={menuOpen} label={t('Ouvrir le menu', 'Open the menu')} />;
  const logout = () => askConfirm({
    title: t('Se déconnecter ?', 'Log out?'), message: t('Vous devrez vous reconnecter avec votre pseudo et votre mot de passe.', 'You will need to sign in again.'),
    confirmLabel: t('Se déconnecter', 'Log out'), onConfirm: () => { setGestionOn(false); db.logout(); },
  });
  const shopTop = (db.getPosSettings().shop_photo || db.getPosSettings().shop_name) ? (
    <div className="flex items-center gap-3 px-3 py-3 border-b border-slate-700" data-shop-menu-top><ShopBadge size={56} /><div className="min-w-0"><p className="text-sm font-bold truncate">{db.getPosSettings().shop_name || ''}</p><p className="text-xs text-slate-400 truncate">{t('Gestion de la Caisse', 'Register management')}</p></div></div>
  ) : undefined;
  return (
    <div data-gestion-app style={{ '--hdr': `${posShown ? 0 : HEADER}px` } as React.CSSProperties} className={`df-bg-app min-h-screen font-sans ${isLight ? 'text-slate-900' : 'text-slate-100'}`}>
      {!posShown && (
        <header className="fixed top-0 inset-x-0 z-30 border-b border-slate-700 bg-[#0b1220] text-slate-100 flex items-center gap-2 px-2 sm:px-3 lg:px-6" style={{ height: HEADER, paddingTop: 'env(safe-area-inset-top)' }} data-gestion-header>
          {menuButton}
          <ShopBadge size={32} />
          <h1 className="text-sm sm:text-base font-bold truncate flex-1" data-gestion-title>{current?.label || t('Gestion de la Caisse', 'Register management')}<span className="hidden sm:inline text-xs font-normal text-slate-400"> · {user?.name || ''}</span></h1>
        </header>
      )}
      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} title={db.getPosSettings().shop_name || t('Gestion de la Caisse', 'Register management')} top={shopTop} items={items} closeLabel={t('Fermer le menu', 'Close the menu')} logoutLabel={t('Déconnexion', 'Log out')} onLogout={logout} />
      <main className="pb-4" style={{ paddingTop: posShown ? 'calc(env(safe-area-inset-top) + 0.75rem)' : HEADER }} data-gestion-main>
        {routineTodo > 0 && !bannerOff && !posShown && page !== 'analyse' && (
          <div className="mx-2 sm:mx-3 lg:max-w-6xl lg:mx-auto lg:px-6 mb-2 rounded-xl border border-amber-600/60 bg-amber-900/30 text-amber-100 px-3 py-2 flex items-center gap-2" role="status" data-routine-banner>
            <button type="button" onClick={() => go('analyse')} className="flex-1 min-h-[44px] text-left text-sm font-semibold">{nRestock > 0 ? t(`À racheter : ${nRestock}`, `To restock: ${nRestock}`) : ''}{nRestock > 0 && nLate > 0 ? ' · ' : ''}{nLate > 0 ? t(`En retard : ${nLate}`, `Late: ${nLate}`) : ''} <span className="underline font-normal">{t('Voir l\'analyse', 'See the analysis')}</span></button>
            <button type="button" aria-label={t('Fermer jusqu\'à demain', 'Close until tomorrow')} onClick={() => { try { localStorage.setItem('df_routine_banner', dayKey); } catch { /* pas gardé */ } setBannerOff(true); }} className="min-h-[44px] min-w-[44px] text-amber-200 text-lg">×</button>
          </div>
        )}
        <ActingBar />
        <ErrorBoundary scope="page" key={page}>
          <Suspense fallback={<div className="p-6 text-sm text-slate-400">{t('Chargement…', 'Loading…')}</div>}>
            {seen.has('caisse') || seen.has('ventes') ? <div hidden={!posShown} data-gestion-page="caisse" className="px-1 sm:px-2"><PosPage forceTab={forceTab} menu={menuButton} /></div> : null}
            {seen.has('produits') && <div hidden={page !== 'produits'} data-gestion-page="produits" className="lg:max-w-6xl lg:mx-auto lg:px-6 lg:pt-4"><StoragePage /></div>}
            {page === 'analyse' && <div data-gestion-page="analyse" className="lg:max-w-6xl lg:mx-auto lg:px-6 lg:pt-4"><GestionAnalyse /></div>}
            {page === 'depenses' && <div data-gestion-page="depenses" className="lg:max-w-6xl lg:mx-auto lg:px-6 lg:pt-4"><GestionExpenses /></div>}
            {page === 'graphiques' && <div data-gestion-page="graphiques" className="lg:max-w-6xl lg:mx-auto lg:px-6 lg:pt-4"><GestionGraphs /></div>}
            {page === 'reglages' && <div data-gestion-page="reglages" className="lg:max-w-6xl lg:mx-auto lg:px-6 lg:pt-4"><GestionSettings /></div>}
          </Suspense>
        </ErrorBoundary>
      </main>
      <ConfirmHost />
      <ToastHost />
    </div>
  );
};
