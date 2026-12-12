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
  compact?: boolean; // téléphone (tiroir) : lignes sur une seule rangée et pied serré, pour que le ticket tienne sur une page sans défiler
  heightClass?: string; // hauteur du ticket sur grand écran (il touche le bas de l'écran : le bloc Total / Encaisser / Annuler est collé en bas) // svh (et non dvh) : la hauteur ne change pas quand la barre d'adresse du navigateur se cache pendant le défilement (sur tablette, le bloc Total / Encaisser « bougeait »)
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
      className="w-12 min-h-[36px] text-center rounded-lg border border-slate-700 bg-slate-900/60 text-white text-sm font-semibold"
    />
  );
};

export const PosTicket: React.FC<Props> = ({ cart, products, total, count, busy, onStep, onSetQty, onRemove, onPay, onCancel, t, compact = false, heightClass = 'lg:h-[calc(100svh-var(--hdr,77px)-0.5rem)]' }) => {
  const byId = new Map(products.map(p => [p.id, p]));
  const sq = 'min-h-[40px] min-w-[40px] rounded-lg border border-slate-600 text-white flex items-center justify-center active:scale-95';
  return (
    <div className={`bg-[#0f1722] border rounded-xl border-slate-700 px-2.5 pt-2.5 pb-0 flex flex-col gap-2 ${compact ? '' : `min-h-0 flex-1 ${heightClass}`}`} data-pos-ticket>
      <div className="flex items-center gap-2 shrink-0">
        <ShoppingCart className="w-5 h-5 text-emerald-300" aria-hidden="true" />
        <h2 className="text-base font-bold text-white">{t('Ticket', 'Ticket')}</h2>
        <span className="ml-auto text-xs text-slate-400">{cart.length ? `${num(count)} ${count > 1 ? t('articles', 'items') : t('article', 'item')}` : ''}</span>
      </div>
      {cart.length === 0 ? (
        <div className="flex-1 min-h-[6rem] flex items-center justify-center px-4" data-pos-empty><p className="text-sm text-slate-400 text-center">{t('Le ticket est vide. Cherchez un produit et touchez-le.', 'The ticket is empty. Search for a product and tap it.')}</p></div>
      ) : (
        <ul className={compact ? 'space-y-1.5 overflow-y-auto overscroll-contain max-h-[calc(92svh-250px)]' : 'space-y-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain'} data-pos-lines>
          {cart.map(l => {
            const p = byId.get(l.product_id);
            if (!p) return null;
            if (compact) return (
              <li key={l.product_id} className="rounded-lg border border-slate-700 bg-slate-900/50 p-1 flex items-center gap-1.5" data-pos-line data-pos-line-compact>
                <div className="w-8 h-8 shrink-0 rounded-md overflow-hidden bg-slate-800 flex items-center justify-center" data-pos-line-img>
                  {p.photo_url ? <SafeImage src={p.photo_url} alt="" className="w-full h-full object-cover" loading="lazy" /> : <span className={`text-base font-extrabold ${tileOf(p.name).tone}`} aria-hidden="true" data-pos-line-tile>{tileOf(p.name).letter}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-white truncate">{p.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{formatCurrencyAr(lineTotal(l.qty, p.sell_price_ar))}</div>
                </div>
                <button type="button" onClick={() => onStep(p.id, -1)} aria-label={`${t('Moins', 'Less')} ${p.name}`} className={sq}><Minus className="w-4 h-4" /></button>
                <QtyField qty={l.qty} label={`${t('Quantité', 'Quantity')} ${p.name}`} onCommit={v => onSetQty(p.id, v)} />
                <button type="button" onClick={() => onStep(p.id, 1)} aria-label={`${t('Plus', 'More')} ${p.name}`} className={sq}><Plus className="w-4 h-4" /></button>
                <button type="button" onClick={() => onRemove(p.id)} aria-label={`${t('Retirer', 'Remove')} ${p.name}`} className="min-h-[40px] min-w-[36px] flex items-center justify-center rounded-lg text-red-300"><X className="w-4 h-4" /></button>
              </li>
            );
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
      {compact ? (
        <div className="shrink-0 space-y-1.5 bg-[#0f1722] border-t border-slate-700 pt-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }} data-pos-ticket-foot>
          <div className="flex items-center gap-2">
            <div className="min-w-0"><div className="text-[11px] text-slate-300 leading-none">{t('Total', 'Total')}</div><div className="text-xl font-extrabold text-white leading-tight" data-pos-total>{formatCurrencyAr(total)}</div></div>
            <button type="button" disabled={cart.length === 0 || busy} onClick={onPay} className="ml-auto flex-1 min-h-[48px] rounded-xl bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 text-white text-base font-bold active:scale-[0.99]">{t('Encaisser', 'Charge')}</button>
          </div>
          <button type="button" disabled={cart.length === 0 || busy} onClick={onCancel} className="w-full min-h-[36px] rounded-lg border border-red-500/60 text-red-300 disabled:opacity-40 text-xs font-semibold">{t('Annuler la vente en cours', 'Cancel current sale')}</button>
        </div>
      ) : (
      <div className="shrink-0 space-y-2 bg-[#0f1722] border-t border-slate-700 pt-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }} data-pos-ticket-foot>
        <div className="flex items-end justify-between">
          <span className="text-sm text-slate-300">{t('Total', 'Total')}</span>
          <span className="text-2xl sm:text-3xl font-extrabold text-white" data-pos-total>{formatCurrencyAr(total)}</span>
        </div>
        <button type="button" disabled={cart.length === 0 || busy} onClick={onPay} className="w-full min-h-[48px] rounded-xl bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 text-white text-base font-bold active:scale-[0.99]">{t('Encaisser', 'Charge')}</button>
        <button type="button" disabled={cart.length === 0 || busy} onClick={onCancel} className="w-full min-h-[40px] rounded-xl border border-red-500/60 text-red-300 disabled:opacity-40 text-sm font-semibold">{t('Annuler la vente en cours', 'Cancel current sale')}</button>
        </div>
      )}
    </div>
  );
};
