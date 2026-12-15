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

export const Root: React.FC = () => {
  const [mode, setMode] = useState<'wait' | 'super' | 'seller' | 'gestion' | 'app'>('wait');
  useEffect(() => {
    let alive = true;
    const pick = (): 'super' | 'seller' | 'gestion' | 'app' => { const u = db.getCurrentUser(); return u?.role === 'superadmin' ? 'super' : isSellerRole(u) ? 'seller' : canManagePos(u) && (isCashierRole(u) || isGestionOn()) ? 'gestion' : 'app'; };
    void db.whenReady().then(() => { if (alive) setMode(pick()); });
    const again = () => { const next = pick(); setMode(m => (m === 'wait' || m === next ? m : next)); };
    const off = db.subscribe(again);
    window.addEventListener(GESTION_EVENT, again); // « Caisse » dans le site / « Retour au site » dans l'appli plein écran
    return () => { alive = false; off(); window.removeEventListener(GESTION_EVENT, again); };
  }, []);
  if (mode === 'wait') return null;
  if (mode === 'super') return <Suspense fallback={null}><ControlView /></Suspense>;
  if (mode === 'gestion') return <><Suspense fallback={null}><GestionApp /></Suspense><ActingPill /></>;
  if (mode === 'seller') return <><Suspense fallback={null}><SellerApp /></Suspense><ActingPill /></>;
  return <><App /><ActingPill /></>;
};
