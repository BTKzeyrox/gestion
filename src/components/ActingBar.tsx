// Changer de compte (admin) : rappel « Vous êtes sur le compte de X » et bouton « Revenir à mon compte admin ». Deux formes : `ActingBar` (dans la page, pour l'écran plein du Vendeur qui n'a ni en-tête ni menu)
// et `ActingPill` (petite pastille flottante pour l'application complète, montée par Root). Rien ne s'affiche quand on est sur son propre compte. Utilisé par : views/SellerApp.tsx, Root.tsx. Contrôlé par : npm run check:switch-account.
import React, { useEffect, useState } from 'react';
import { Undo2, UserCog } from 'lucide-react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { isSellerRole } from '../utils/posSeller';

function useActing() {
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  return db.getActing();
}
const roleName = (r: string, en: boolean): string => ({ seller: en ? 'seller' : 'vendeur', employee: en ? 'operator' : 'opérateur', team_lead: en ? 'team lead' : "chef d'équipe", accountant: en ? 'accountant' : 'comptable', cashier: en ? 'register manager' : 'gestionnaire de caisse' } as Record<string, string>)[r] || r;

export const ActingBar: React.FC = () => {
  const { lang } = useApp();
  const en = lang === 'en';
  const acting = useActing();
  const [busy, setBusy] = useState(false);
  if (!acting) return null;
  return (
    <div role="status" data-acting-bar className="mb-2 rounded-xl border border-amber-500/70 bg-amber-900/30 px-3 py-2 flex items-center gap-2 text-sm text-amber-100">
      <UserCog className="w-5 h-5 shrink-0 text-amber-300" aria-hidden="true" />
      <span className="flex-1 min-w-0">{en ? 'You are on the account of' : 'Vous êtes sur le compte de'} <b>{acting.asName}</b> ({roleName(acting.asRole, en)})</span>
      <button type="button" disabled={busy} data-acting-return onClick={() => { setBusy(true); void db.returnToAdmin().finally(() => setBusy(false)); }} className="shrink-0 min-h-[44px] px-3 rounded-lg border border-amber-400 text-amber-50 font-bold inline-flex items-center gap-1.5 disabled:opacity-50"><Undo2 className="w-4 h-4" aria-hidden="true" />{en ? 'Back to my admin account' : 'Revenir à mon compte admin'}</button>
    </div>
  );
};

export const ActingPill: React.FC = () => {
  const { lang } = useApp();
  const en = lang === 'en';
  const acting = useActing();
  const [busy, setBusy] = useState(false);
  if (!acting || isSellerRole(db.getCurrentUser())) return null; // le Vendeur a sa barre dans la page
  return (
    <button type="button" disabled={busy} data-acting-pill data-acting-return onClick={() => { setBusy(true); void db.returnToAdmin().finally(() => setBusy(false)); }}
      className="fixed left-2 z-[60] min-h-[44px] max-w-[calc(100vw-1rem)] px-3 rounded-full border-2 border-amber-400 bg-amber-900 text-amber-50 text-sm font-bold shadow-lg inline-flex items-center gap-1.5 disabled:opacity-50"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }} aria-label={en ? `Back to my admin account (now on ${acting.asName})` : `Revenir à mon compte admin (actuellement ${acting.asName})`}>
      <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="truncate">{en ? 'Admin' : 'Admin'} · {acting.asName}</span>
    </button>
  );
};
