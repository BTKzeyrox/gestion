// Caisse C11.3 : clavier de quantité ouvert par appui long, avec la photo du produit en grand en haut (un toucher = plein écran ; sans photo : grande pastille avec la première lettre). Utilisé par les deux Caisses ; modifier avec les règles pures de utils/pos.ts.
import React, { useEffect, useMemo, useState } from 'react';
import { Delete, X } from 'lucide-react';
import { allowsDecimal, cleanQty, lineTotal } from '../../utils/pos';
import { formatCurrencyAr } from '../../utils/formatUtils';
import type { Product } from '../../types';
import { SafeImage } from '../SafeImage';
import { tileOf } from '../../utils/posTile';

interface Props {
  product: Product;
  stock: number;
  inCart: number;
  onAdd: (value: string) => boolean;
  onClose: () => void;
  t: (fr: string, en: string) => string;
}

export const PosHoldQuantity: React.FC<Props> = ({ product, stock, inCart, onAdd, onClose, t }) => {
  const [value, setValue] = useState('');
  const [big, setBig] = useState(false); // photo en plein écran
  const tile = tileOf(product.name);
  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setBig(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [big]);
  const decimal = allowsDecimal(product.unit);
  const parsed = useMemo(() => cleanQty(product, value), [product, value]);
  const nextQty = parsed === null ? null : inCart + parsed;
  const add = () => { if (parsed !== null && onAdd(value)) onClose(); };
  const press = (key: string) => setValue(v => key === '⌫' ? v.slice(0, -1) : key === ',' && !decimal ? v : key === ',' && v.includes(',') ? v : `${v}${key}`);
  return (
    <div className="fixed inset-0 z-[120] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('Quantité', 'Quantity')} data-pos-hold-dialog onClick={onClose}>
      <div className="w-full sm:max-w-sm max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-700 bg-[#0b1220] p-4 text-slate-100 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold truncate">{t('Quantité', 'Quantity')}</h2><p className="text-sm text-slate-300 truncate">{product.name} · {formatCurrencyAr(product.sell_price_ar)} / {product.unit}</p></div>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
        </div>
        {product.photo_url ? (
          <button type="button" onClick={() => setBig(true)} aria-label={t(`Agrandir la photo de ${product.name}`, `Enlarge the photo of ${product.name}`)} data-pos-hold-photo className="mt-3 w-full h-[min(32vh,16rem)] rounded-xl overflow-hidden bg-slate-800 flex items-center justify-center cursor-zoom-in">
            <SafeImage src={product.photo_url} alt="" className="w-full h-full object-contain" />
          </button>
        ) : (
          <div className="mt-3 w-full h-[min(20vh,9rem)] rounded-xl bg-slate-800 flex items-center justify-center" aria-hidden="true" data-pos-hold-tile><span className={`text-6xl font-extrabold ${tile.tone}`}>{tile.letter}</span></div>
        )}
        <div className="mt-3 rounded-xl border border-slate-700 bg-slate-900/70 p-3 text-center">
          <div className="text-3xl font-extrabold text-white min-h-[42px]" data-pos-hold-value>{value || '0'}</div>
          <div className="mt-1 text-xs text-slate-400">{t(`Stock : ${stock} ${product.unit} · Déjà dans le ticket : ${inCart}`, `Stock: ${stock} ${product.unit} · Already in ticket: ${inCart}`)}</div>
          <div className="text-xs text-emerald-300">{nextQty === null ? t('Saisissez une quantité valide', 'Enter a valid quantity') : t(`Après ajout : ${nextQty} · Ligne : ${formatCurrencyAr(lineTotal(nextQty, product.sell_price_ar))}`, `After adding: ${nextQty} · Line: ${formatCurrencyAr(lineTotal(nextQty, product.sell_price_ar))}`)}</div>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3" data-pos-hold-keypad>
          {['1','2','3','4','5','6','7','8','9', ...(decimal ? [','] : []),'0','⌫'].map(key => <button key={key} type="button" onClick={() => press(key)} className="min-h-[52px] rounded-xl border border-slate-600 bg-slate-900 text-xl font-bold text-white active:scale-95" aria-label={key === '⌫' ? t('Effacer le dernier chiffre', 'Delete last digit') : key}>{key === '⌫' ? <Delete className="mx-auto w-5 h-5" /> : key}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-3">
          <button type="button" onClick={onClose} className="min-h-[48px] rounded-xl border border-slate-600 text-slate-200 font-semibold">{t('Annuler', 'Cancel')}</button>
          <button type="button" disabled={parsed === null} onClick={add} className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold disabled:bg-slate-700 disabled:text-slate-400" data-pos-hold-add>{t('Ajouter', 'Add')}</button>
        </div>
      </div>
      {big && product.photo_url && (
        <div className="fixed inset-0 z-[130] bg-black/90 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={product.name} data-pos-hold-fullscreen onClick={e => { e.stopPropagation(); setBig(false); }}>
          <SafeImage src={product.photo_url} alt={product.name} className="max-w-full max-h-full object-contain" />
          <button type="button" onClick={e => { e.stopPropagation(); setBig(false); }} aria-label={t('Fermer la photo', 'Close the photo')} className="absolute top-3 right-3 min-h-[44px] min-w-[44px] rounded-full bg-black/60 text-white flex items-center justify-center"><X className="w-6 h-6" /></button>
        </div>
      )}
    </div>
  );
};
