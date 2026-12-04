// Caisse C11.1 : bouton « Annuler cette vente » dans la bannière verte après une vente (page du responsable). Un toucher, une confirmation, puis tout revient (stock et argent), rien n'est supprimé.
// Utilisé par : views/admin/PosPage.tsx. Règle : utils/posUndo.ts (10 minutes, dernière vente de cet appareil). Écriture : db.returnSale(no, [], 'cancel') (tout ou rien, existe depuis C4). Contrôlé par : npm run check:pos-undo et l'essai manuel scripts/manual/pos-undo-dom.tsx.
// TABLETTE 2 Go : ce composant s'abonne SEUL et n'a qu'UNE minuterie (pour faire disparaître le bouton à la 10e minute) : la page Caisse n'est jamais redessinée à cause de lui.
import React, { useEffect, useMemo, useReducer, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { db } from '../../db/store';
import { askConfirm } from '../ConfirmModal';
import { showToast } from '../ToastHost';
import { createSaleLock, listSales } from '../../utils/pos';
import { pickAmount } from '../../utils/posSales';
import { canUndoLast } from '../../utils/posUndo';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { tap } from '../../utils/haptic';

interface Props { done: { no: string; at: number; credit?: string }; t: (fr: string, en: string) => string }

export const PosUndoLast: React.FC<Props> = ({ done, t }) => {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const lock = useMemo(() => createSaleLock(), []);
  useEffect(() => db.subscribe(() => tick()), []); // la vente a changé ailleurs (retour, annulation) : on revérifie

  const sales = listSales(db.getStockMoves());
  const check = canUndoLast(done, sales, Date.now());
  const msLeft = check.ok ? check.msLeft : 0;
  useEffect(() => { // UNE minuterie : à la fin des 10 minutes le bouton disparaît (sans redessiner la page)
    if (msLeft <= 0) return;
    const h = setTimeout(() => tick(), msLeft + 50);
    return () => clearTimeout(h);
  }, [msLeft, done.no]);

  const run = () => {
    if (!lock.take()) return; // double toucher : une seule annulation
    setBusy(true);
    try {
      const r = db.returnSale(done.no, [], 'cancel');
      if (r.success) {
        tap('success');
        const text = t(`Vente ${done.no} annulée · À rendre au client ${formatCurrencyAr(r.amount || 0)}`, `Sale ${done.no} cancelled · Give back ${formatCurrencyAr(r.amount || 0)}`);
        setResult({ ok: true, text }); showToast(text, 'success');
      } else {
        setResult({ ok: false, text: r.error === 'admin' ? t('Seul le responsable peut annuler une vente.', 'Only the manager can cancel a sale.') : r.error === 'already' ? t('Cette vente est déjà annulée.', 'This sale is already cancelled.') : t('L\'annulation n\'a pas pu être enregistrée. Rien n\'a été écrit.', 'The cancellation could not be saved. Nothing was written.') });
      }
    } finally { lock.release(); setBusy(false); }
  };
  const ask = () => {
    const s = sales.find(x => x.no === done.no);
    if (!s) return;
    const amount = pickAmount(s, Object.fromEntries(s.lines.map(l => [l.product_id, l.remaining])));
    askConfirm({
      title: t(`Annuler la vente ${s.no} ?`, `Cancel sale ${s.no}?`),
      message: t(`Tout ce qui reste revient en stock et ${formatCurrencyAr(amount)} sortent de la caisse. L'historique garde la vente et son annulation.`, `Everything left goes back to stock and ${formatCurrencyAr(amount)} leaves the drawer. The history keeps the sale and its cancellation.`),
      confirmLabel: t('Annuler la vente', 'Cancel the sale'), danger: true, onConfirm: run,
    });
  };

  if (result) return <p role={result.ok ? 'status' : 'alert'} className={`mt-2 text-sm font-semibold ${result.ok ? 'text-emerald-200' : 'text-amber-300'}`} data-pos-undo-msg>{result.text}</p>;
  if (!check.ok) return null;
  return (
    <button type="button" disabled={busy} onClick={ask} data-pos-undo className="mt-2 min-h-[44px] px-3 rounded-lg border border-red-400 text-red-100 text-sm font-bold flex items-center gap-2 disabled:opacity-40 cursor-pointer">
      <Undo2 className="w-4 h-4" aria-hidden="true" />{t('Annuler cette vente', 'Cancel this sale')}
    </button>
  );
};
