// Application PLEIN ÉCRAN du gestionnaire : Caisse, Ventes, Produits et stock, Graphiques, Réglages (avec sous-menus). Séparée du site : pas de menu du site, pas de messagerie, pas de visite guidée.
// Utilisé par : Root.tsx (quand `canManagePos` et le mode plein écran est allumé : bouton « Caisse » du site). Règles pures : utils/gestionMode.ts. Contrôlé par : npm run check:gestion-app.
// Menu : un bouton « trois barres » en haut à gauche ouvre un panneau (components/SideMenu.tsx) avec les 5 pages et « Déconnexion » en bas. La Caisse reste montée quand on change de page : le ticket en cours n'est jamais perdu. « Retour au site » (Réglages › Compte, ou le bouton en haut) ramène au site complet.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BarChart3, ArrowLeft, Package, Receipt, Settings, ShoppingCart } from 'lucide-react';
import { SideMenu, SideMenuButton } from '../components/SideMenu';
import { askConfirm } from '../components/ConfirmModal';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { ToastHost } from '../components/ToastHost';
import { ConfirmHost } from '../components/ConfirmModal';
import { ActingBar } from '../components/ActingBar';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { hideSplash } from '../utils/splash';
import { canManagePos, readGestionPage, setGestionOn, writeGestionPage, type GestionPage } from '../utils/gestionMode';

const PosPage = lazy(() => import('./admin/PosPage').then(m => ({ default: m.PosPage })));
const StoragePage = lazy(() => import('./admin/StoragePage').then(m => ({ default: m.StoragePage })));
const GestionGraphs = lazy(() => import('./GestionGraphs').then(m => ({ default: m.GestionGraphs })));
const GestionSettings = lazy(() => import('./GestionSettings').then(m => ({ default: m.GestionSettings })));

const HEADER = 52; // px : hauteur de la barre du haut (les barres collantes de la Caisse s'y accrochent par --hdr)
const NAV: { id: GestionPage; fr: string; en: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }> }[] = [
  { id: 'caisse', fr: 'Caisse', en: 'Register', icon: ShoppingCart },
  { id: 'ventes', fr: 'Ventes', en: 'Sales', icon: Receipt },
  { id: 'produits', fr: 'Produits', en: 'Products', icon: Package },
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
  const posShown = page === 'caisse' || page === 'ventes';
  const [menuOpen, setMenuOpen] = useState(false);
  const items = NAV.map(x => ({ id: x.id, label: l === 'en' ? x.en : x.fr, icon: x.icon, on: page === x.id, badge: x.id === 'produits' ? pending : 0, onClick: () => go(x.id) }));
  const current = items.find(x => x.id === page);
  const logout = () => askConfirm({
    title: t('Se déconnecter ?', 'Log out?'), message: t('Vous devrez vous reconnecter avec votre pseudo et votre mot de passe.', 'You will need to sign in again.'),
    confirmLabel: t('Se déconnecter', 'Log out'), onConfirm: () => { setGestionOn(false); db.logout(); },
  });
  return (
    <div data-gestion-app style={{ '--hdr': `${HEADER}px` } as React.CSSProperties} className={`df-bg-app min-h-screen font-sans ${isLight ? 'text-slate-900' : 'text-slate-100'}`}>
      <header className="fixed top-0 inset-x-0 z-30 border-b border-slate-700 bg-[#0b1220] text-slate-100 flex items-center gap-2 px-2 sm:px-3" style={{ height: HEADER, paddingTop: 'env(safe-area-inset-top)' }} data-gestion-header>
        <SideMenuButton onClick={() => setMenuOpen(true)} open={menuOpen} label={t('Ouvrir le menu', 'Open the menu')} />
        <h1 className="text-sm sm:text-base font-bold truncate flex-1" data-gestion-title>{current?.label || t('Gestion de la Caisse', 'Register management')}<span className="hidden sm:inline text-xs font-normal text-slate-400"> · {user?.name || ''}</span></h1>
        <button type="button" onClick={() => setGestionOn(false)} data-gestion-back className="shrink-0 min-h-[40px] px-3 rounded-xl border border-slate-600 text-xs sm:text-sm font-semibold flex items-center gap-1.5"><ArrowLeft className="w-4 h-4" aria-hidden="true" />{t('Retour au site', 'Back to site')}</button>
      </header>
      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} title={t('Gestion de la Caisse', 'Register management')} items={items} closeLabel={t('Fermer le menu', 'Close the menu')} logoutLabel={t('Déconnexion', 'Log out')} onLogout={logout} />
      <main className="pb-4" style={{ paddingTop: HEADER }} data-gestion-main>
        <ActingBar />
        <ErrorBoundary scope="page" key={page}>
          <Suspense fallback={<div className="p-6 text-sm text-slate-400">{t('Chargement…', 'Loading…')}</div>}>
            {seen.has('caisse') || seen.has('ventes') ? <div hidden={!posShown} data-gestion-page="caisse" className="px-1 sm:px-2"><PosPage forceTab={forceTab} /></div> : null}
            {seen.has('produits') && <div hidden={page !== 'produits'} data-gestion-page="produits"><StoragePage /></div>}
            {page === 'graphiques' && <div data-gestion-page="graphiques"><GestionGraphs /></div>}
            {page === 'reglages' && <div data-gestion-page="reglages"><GestionSettings /></div>}
          </Suspense>
        </ErrorBoundary>
      </main>
      <ConfirmHost />
      <ToastHost />
    </div>
  );
};
