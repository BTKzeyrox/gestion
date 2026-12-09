// Écran COMPLET du rôle Vendeur (C10) : la Caisse du vendeur, rien d'autre. Pas d'en-tête, pas de menu latéral, pas de barre du bas, pas de notifications, pas de messagerie, pas de visite guidée. PLEINE LARGEUR : aucune largeur maximale, la page remplit tout l'écran (tablette en paysage comprise).
// Utilisé par : Root.tsx (quand l'utilisateur connecté a le rôle « seller »). Plan : TODO_CAISSE.md (C10). Contrôlé par : npm run check:pos-seller.
// Le serveur applique la même règle : un Vendeur n'a accès qu'à ses routes (state, pos-products, pos-sales, pos-sale, pos-plan, pos-plan-save, logout) ; tout le reste est refusé (403), même si quelqu'un retirait cet écran.
// Seuls la boîte de messages (ToastHost) et la boîte de confirmation (ConfirmHost) sont montées, car la Caisse les utilise. La déconnexion est un bouton dans la page.
import React, { useEffect, useState } from 'react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { ToastHost } from '../components/ToastHost';
import { ConfirmHost } from '../components/ConfirmModal';
import { hideSplash } from '../utils/splash';
import { PosSellerPage } from './PosSellerPage';
import { ActingBar } from '../components/ActingBar'; // un admin sur ce compte (changement de compte) : rappel + « Revenir à mon compte admin »

export const SellerApp: React.FC = () => {
  const { theme } = useApp();
  const isLight = theme === 'light';
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  useEffect(() => { hideSplash(); }, []); // retire l'écran de démarrage de index.html (App le fait pour les autres rôles : le Vendeur ne monte jamais App)
  const user = db.getCurrentUser();
  return (
    <div data-seller-app className={`df-bg-app min-h-screen font-sans transition-colors duration-200 ${isLight ? 'text-slate-900 selection:bg-emerald-500/20 selection:text-emerald-800' : 'text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-300'}`}>
      <main className="w-full px-2 sm:px-4 lg:px-6 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" data-seller-main>
        <ActingBar />
        <PosSellerPage fullscreen userName={user?.name || ''} onLogout={() => db.logout()} />
      </main>
      <ConfirmHost />
      <ToastHost />
    </div>
  );
};
