// Racine du site : choisit ENTRE l'application complète (App) et l'écran plein du Vendeur (SellerApp), selon le rôle de la personne connectée.
// Utilisé par : main.tsx. Plan : TODO_CAISSE.md (C10). Contrôlé par : npm run check:pos-seller.
// Un Vendeur ne monte JAMAIS App : aucune de ses boucles (notifications, messagerie, présence, visite guidée, enregistrement des notifications) ne démarre pour lui.
// Avant que la base soit prête on n'affiche rien : l'écran de démarrage (index.html) reste visible, comme avant. À la connexion ou à la déconnexion, le choix se refait tout seul.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import App from './App.tsx';
import { db } from './db/store';
import { isSellerRole } from './utils/posSeller';
import { canManagePos, GESTION_EVENT, isCashierRole, isGestionOn } from './utils/gestionMode';
import { ActingPill } from './components/ActingBar'; // changer de compte (admin) : pastille « Revenir à mon compte admin » (l'écran plein du Vendeur a sa barre dans la page)

const GestionApp = lazy(() => import('./views/GestionApp').then(m => ({ default: m.GestionApp }))); // application plein écran du gestionnaire (admin, ou chef d'équipe autorisé)
const ControlView = lazy(() => import('./views/super/ControlView').then(m => ({ default: m.ControlView }))); // Maître de contrôle : sa page à lui, jamais la Caisse ni le site
const SellerApp = lazy(() => import('./views/SellerApp').then(m => ({ default: m.SellerApp })));

export type SuperView = 'control' | 'gestion' | 'site' | 'seller';
const SUPER_VIEW_KEY = 'df_super_view';
export const superView = (): SuperView => { try { const v = localStorage.getItem(SUPER_VIEW_KEY); if (v === 'gestion' || v === 'site' || v === 'seller') return v; } catch { /* ignore */ } return 'control'; };
const setSuperView = (v: SuperView) => { try { localStorage.setItem(SUPER_VIEW_KEY, v); } catch { /* ignore */ } window.dispatchEvent(new Event(GESTION_EVENT)); };
/** Maître de contrôle : petit bouton flottant pour passer d'une page à l'autre (Contrôle, Caisse, Site, Vendeur). */
const SuperSwitch: React.FC = () => {
  const [open, setOpen] = useState(false);
  const cur = superView();
  const items: [SuperView, string][] = [['control', 'Contrôle'], ['gestion', 'Caisse'], ['site', 'Site'], ['seller', 'Vendeur']];
  return (
    <div data-super-switch className="fixed left-2 z-[9999]" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 8px)' }}>
      {open && <div className="mb-1 rounded-xl border border-emerald-500/60 bg-slate-900 text-white shadow-xl p-1 flex flex-col">{items.map(([k, l]) => <button key={k} type="button" data-super-view={k} onClick={() => { setOpen(false); setSuperView(k); }} className={`min-h-[44px] px-4 rounded-lg text-left text-sm font-semibold ${cur === k ? 'bg-emerald-600' : ''}`}>{l}</button>)}</div>}
      <button type="button" data-super-switch-btn onClick={() => setOpen(o => !o)} className="min-h-[44px] px-3 rounded-full border-2 border-emerald-400 bg-slate-900 text-white text-sm font-bold shadow-lg">Contrôle ▾</button>
    </div>
  );
};
const Closed: React.FC = () => (
  <div data-page-closed className="df-bg-app min-h-screen flex items-center justify-center p-6 text-center">
    <div className="max-w-sm space-y-3">
      <p className="text-lg font-bold">Page fermée</p>
      <p className="text-sm opacity-80">Cette page est fermée par le contrôle pour le moment. Réessaie plus tard.</p>
      <button type="button" className="min-h-[44px] px-4 rounded-lg border border-slate-500/40 font-semibold" onClick={() => db.logout()}>Déconnexion</button>
    </div>
  </div>
);

export const Root: React.FC = () => {
  const [mode, setMode] = useState<'wait' | 'super' | 'seller' | 'gestion' | 'app'>('wait');
  const [, force] = useState(0);
  useEffect(() => {
    let alive = true;
    const pick = (): 'super' | 'seller' | 'gestion' | 'app' => { const u = db.getCurrentUser(); if (u?.super) { const v = u.must_change ? 'control' : superView(); return v === 'control' ? 'super' : v === 'gestion' ? 'gestion' : v === 'seller' ? 'seller' : 'app'; } return isSellerRole(u) ? 'seller' : canManagePos(u) && (isCashierRole(u) || isGestionOn()) ? 'gestion' : 'app'; };
    void db.whenReady().then(() => { if (alive) setMode(pick()); });
    const again = () => { force(n => n + 1); const next = pick(); setMode(m => (m === 'wait' || m === next ? m : next)); };
    const off = db.subscribe(again);
    window.addEventListener(GESTION_EVENT, again); // « Caisse » dans le site / « Retour au site » dans l'appli plein écran
    return () => { alive = false; off(); window.removeEventListener(GESTION_EVENT, again); };
  }, []);
  if (mode === 'wait') return null;
  const me = db.getCurrentUser();
  const isSuper = !!me?.super;
  const shut = !!me && !isSuper && (db.serverClosed || (mode === 'seller' ? db.accessClosed.seller : mode === 'gestion' ? db.accessClosed.gestion : db.accessClosed.site));
  if (shut) return <Closed />;
  const sw = isSuper ? <SuperSwitch /> : null;
  if (mode === 'super') return <><Suspense fallback={null}><ControlView /></Suspense>{sw}</>;
  if (mode === 'gestion') return <><Suspense fallback={null}><GestionApp /></Suspense><ActingPill />{sw}</>;
  if (mode === 'seller') return <><Suspense fallback={null}><SellerApp /></Suspense><ActingPill />{sw}</>;
  return <><App /><ActingPill />{sw}</>;
};
