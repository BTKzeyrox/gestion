// Racine du site : choisit ENTRE l'application complète (App) et l'écran plein du Vendeur (SellerApp), selon le rôle de la personne connectée.
// Utilisé par : main.tsx. Plan : TODO_CAISSE.md (C10). Contrôlé par : npm run check:pos-seller.
// Un Vendeur ne monte JAMAIS App : aucune de ses boucles (notifications, messagerie, présence, visite guidée, enregistrement des notifications) ne démarre pour lui.
// Avant que la base soit prête on n'affiche rien : l'écran de démarrage (index.html) reste visible, comme avant. À la connexion ou à la déconnexion, le choix se refait tout seul.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import App from './App.tsx';
import { db } from './db/store';
import { isSellerRole } from './utils/posSeller';
import { ActingPill } from './components/ActingBar'; // changer de compte (admin) : pastille « Revenir à mon compte admin » (l'écran plein du Vendeur a sa barre dans la page)

const SellerApp = lazy(() => import('./views/SellerApp').then(m => ({ default: m.SellerApp })));

export const Root: React.FC = () => {
  const [mode, setMode] = useState<'wait' | 'seller' | 'app'>('wait');
  useEffect(() => {
    let alive = true;
    const pick = (): 'seller' | 'app' => (isSellerRole(db.getCurrentUser()) ? 'seller' : 'app');
    void db.whenReady().then(() => { if (alive) setMode(pick()); });
    const off = db.subscribe(() => { const next = pick(); setMode(m => (m === 'wait' || m === next ? m : next)); });
    return () => { alive = false; off(); };
  }, []);
  if (mode === 'wait') return null;
  if (mode === 'seller') return <><Suspense fallback={null}><SellerApp /></Suspense><ActingPill /></>;
  return <><App /><ActingPill /></>;
};
