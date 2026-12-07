// Caisse : le ticket (lignes du panier, boutons + / − de taille moyenne (36 px), quantité au clavier, total bien lisible, boutons Encaisser et Annuler). Utilisé par : views/admin/PosPage.tsx. Plan : TODO_CAISSE.md (C2).
// Chaque ligne a une petite image du produit (40 px) à gauche du nom ; sans photo : la pastille avec la première lettre, comme sur la carte produit.
// Pour modifier : l'affichage seulement ; les règles (quantités, total, stock) sont dans utils/pos.ts et le parent applique les changements.
import React, { useEffect, useState } from 'react';
import { Minus, Plus, ShoppingCart, X } from 'lucide-react';
import { lineTotal, type Cart } from '../../utils/pos';
import { formatCurrencyAr } from '../../utils/formatUtils';
import type { Product } from '../../types';
import { SafeImage } from '../SafeImage';
import { tileOf } from '../../utils/posTile';

interface Props {
  cart: Cart;
  products: Product[];
  total: number;
  count: number;
  busy: boolean;
  onStep: (productId: string, delta: 1 | -1) => void;
  onSetQty: (productId: string, value: string) => boolean; // true = acceptée
  onRemove: (productId: string) => void;
  onPay: () => void;
  onCancel: () => void;
  t: (fr: string, en: string) => string;
}
const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');

/** Quantité d'une ligne : tapée au clavier numérique, validée en quittant le champ ou avec Entrée ; refusée = on remet l'ancienne. */
const QtyField: React.FC<{ qty: number; label: string; onCommit: (v: string) => boolean }> = ({ qty, label, onCommit }) => {
  const [text, setText] = useState(num(qty));
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(num(qty)); }, [qty, editing]);
  const commit = () => { setEditing(false); if (!onCommit(text)) setText(num(qty)); };
  return (
    <input
      value={text}
      inputMode="decimal"
      aria-label={label}
      onFocus={e => { setEditing(true); e.currentTarget.select(); }}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="w-14 min-h-[36px] text-center rounded-lg border border-slate-700 bg-slate-900/60 text-white text-sm font-semibold"
    />
  );
};

export const PosTicket: React.FC<Props> = ({ cart, products, total, count, busy, onStep, onSetQty, onRemove, onPay, onCancel, t }) => {
  const byId = new Map(products.map(p => [p.id, p]));
  return (
    <div className="bg-[#0f1722] border rounded-xl border-slate-700 p-2.5 flex flex-col gap-2 lg:max-h-[calc(100dvh-var(--hdr,77px)-1rem)]" data-pos-ticket>
      <div className="flex items-center gap-2 shrink-0">
        <ShoppingCart className="w-5 h-5 text-emerald-300" aria-hidden="true" />
        <h2 className="text-base font-bold text-white">{t('Ticket', 'Ticket')}</h2>
        <span className="ml-auto text-xs text-slate-400">{cart.length ? `${num(count)} ${count > 1 ? t('articles', 'items') : t('article', 'item')}` : ''}</span>
      </div>
      {cart.length === 0 ? (
        <p className="text-sm text-slate-400 py-6 text-center">{t('Le ticket est vide. Cherchez un produit et touchez-le.', 'The ticket is empty. Search for a product and tap it.')}</p>
      ) : (
        <ul className="space-y-1.5 min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain" data-pos-lines>
          {cart.map(l => {
            const p = byId.get(l.product_id);
            if (!p) return null;
            return (
              <li key={l.product_id} className="rounded-lg border border-slate-700 bg-slate-900/50 p-1.5 space-y-1">
                <div className="flex items-start gap-2">
                  <div className="w-10 h-10 shrink-0 rounded-md overflow-hidden bg-slate-800 flex items-center justify-center" data-pos-line-img>
                    {p.photo_url ? <SafeImage src={p.photo_url} alt="" className="w-full h-full object-cover" loading="lazy" /> : <span className={`text-lg font-extrabold ${tileOf(p.name).tone}`} aria-hidden="true" data-pos-line-tile>{tileOf(p.name).letter}</span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">{p.name}</div>
                    <div className="text-[11px] text-slate-400">{formatCurrencyAr(p.sell_price_ar)} / {p.unit}</div>
                  </div>
                  <button type="button" onClick={() => onRemove(p.id)} aria-label={`${t('Retirer', 'Remove')} ${p.name}`} className="min-h-[36px] min-w-[36px] -mt-1 -mr-1 flex items-center justify-center rounded-lg text-slate-300 hover:text-red-300"><X className="w-4 h-4" /></button>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => onStep(p.id, -1)} aria-label={`${t('Moins', 'Less')} ${p.name}`} className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-600 text-white flex items-center justify-center active:scale-95"><Minus className="w-4 h-4" /></button>
                  <QtyField qty={l.qty} label={`${t('Quantité', 'Quantity')} ${p.name}`} onCommit={v => onSetQty(p.id, v)} />
                  <button type="button" onClick={() => onStep(p.id, 1)} aria-label={`${t('Plus', 'More')} ${p.name}`} className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-600 text-white flex items-center justify-center active:scale-95"><Plus className="w-4 h-4" /></button>
                  <span className="ml-auto text-sm font-bold text-white">{formatCurrencyAr(lineTotal(l.qty, p.sell_price_ar))}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="shrink-0 space-y-2 sticky bottom-0 lg:static bg-[#0f1722] border-t border-slate-700 pt-2" data-pos-ticket-foot>
        <div className="flex items-end justify-between">
          <span className="text-sm text-slate-300">{t('Total', 'Total')}</span>
          <span className="text-2xl sm:text-3xl font-extrabold text-white" data-pos-total>{formatCurrencyAr(total)}</span>
        </div>
        <button type="button" disabled={cart.length === 0 || busy} onClick={onPay} className="w-full min-h-[48px] rounded-xl bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 text-white text-base font-bold active:scale-[0.99]">{t('Encaisser', 'Charge')}</button>
        <button type="button" disabled={cart.length === 0 || busy} onClick={onCancel} className="w-full min-h-[40px] rounded-xl border border-red-500/60 text-red-300 disabled:opacity-40 text-sm font-semibold">{t('Annuler la vente en cours', 'Cancel current sale')}</button>
        </div>
    </div>
  );
};
