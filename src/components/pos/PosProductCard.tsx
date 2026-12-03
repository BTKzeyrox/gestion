// Caisse : carte d'un produit (un toucher = l'ajoute au panier). Utilisé par : views/admin/PosPage.tsx. Plan : TODO_CAISSE.md (C2).
// Pour modifier : nom, photo, prix de vente, stock restant (rouge si bas, grisé et marqué « Épuisé » si zéro). Les règles de recherche et de panier sont dans utils/pos.ts.
import React from 'react';
import { Trophy } from 'lucide-react';
import { SafeImage } from '../SafeImage';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { tileOf } from '../../utils/posTile';
import type { Product } from '../../types';
import type { BestKind } from '../../utils/posBest';

interface Props { product: Product; qty: number; inCart: number; onAdd: () => void; t: (fr: string, en: string) => string; belowZero?: boolean; best?: BestKind | null }
const BEST: Record<BestKind, { fr: string; en: string; frLong: string; enLong: string }> = {
  week: { fr: 'Top sem.', en: 'Top wk', frLong: 'Le plus vendu de la semaine (7 derniers jours)', enLong: 'Best seller of the week (last 7 days)' },
  month: { fr: 'Top mois', en: 'Top mo', frLong: 'Le plus vendu du mois (30 derniers jours)', enLong: 'Best seller of the month (last 30 days)' },
  both: { fr: 'Top sem.+mois', en: 'Top wk+mo', frLong: 'Le plus vendu de la semaine et du mois', enLong: 'Best seller of the week and of the month' },
};
const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');

export const PosProductCard: React.FC<Props> = ({ product, qty, inCart, onAdd, t, belowZero = false, best = null }) => {
  const empty = qty <= 0 && !belowZero; // réglage « Vendre sous zéro » (C6) : un produit à 0 reste vendable
  const low = !empty && product.alert_threshold > 0 && qty <= product.alert_threshold;
  const tile = tileOf(product.name);
  return (
    <button
      type="button"
      onClick={onAdd}
      aria-disabled={empty}
      data-pos-product={product.id}
      aria-label={`${product.name}, ${formatCurrencyAr(product.sell_price_ar)}, ${empty ? t('épuisé', 'out of stock') : `${num(qty)} ${product.unit}`}${best ? `, ${t(BEST[best].frLong.toLowerCase(), BEST[best].enLong.toLowerCase())}` : ''}`}
      className={`relative text-left rounded-xl border p-2 min-h-[44px] flex flex-col gap-1 active:scale-[0.98] transition ${empty ? 'border-slate-700 bg-slate-900/40 opacity-50' : inCart > 0 ? 'border-emerald-500 bg-emerald-900/20' : 'border-slate-700 bg-slate-900/60 hover:border-sky-500'}`}
    >
      {best && <span data-pos-best={best} title={t(BEST[best].frLong, BEST[best].enLong)} className="absolute top-1.5 left-1.5 z-10 max-w-[calc(100%-2.75rem)] h-6 px-1.5 rounded-full bg-amber-500 text-slate-900 text-[10px] font-extrabold flex items-center gap-1"><Trophy className="w-3 h-3 shrink-0" aria-hidden="true" /><span className="truncate">{t(BEST[best].fr, BEST[best].en)}</span></span>}
      {inCart > 0 && <span className="absolute top-1.5 right-1.5 z-10 min-w-[24px] h-6 px-1.5 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">{num(inCart)}</span>}
      <div className="w-full h-20 sm:h-24 rounded-lg overflow-hidden bg-slate-800 flex items-center justify-center">
        {product.photo_url ? <SafeImage src={product.photo_url} alt="" className="w-full h-full object-cover" loading="lazy" /> : <span className={`w-full h-full flex items-center justify-center text-3xl font-extrabold ${tile.tone}`} aria-hidden="true" data-pos-tile>{tile.letter}</span>}
      </div>
      <span className="text-sm font-semibold text-white leading-tight line-clamp-2">{product.name}</span>
      <span className="text-base font-bold text-emerald-300">{formatCurrencyAr(product.sell_price_ar)}</span>
      <span className={`text-[11px] font-semibold ${empty ? 'text-red-300' : low ? 'text-amber-300' : 'text-slate-400'}`}>
        {empty ? t('Épuisé', 'Out of stock') : `${num(qty)} ${product.unit}${low ? ` · ${t('bas', 'low')}` : ''}`}
      </span>
    </button>
  );
};
