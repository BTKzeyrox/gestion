// Caisse : fenêtre d'appui long sur un produit = la LIGNE DU TICKET de ce produit. Photo en grand EN HAUT (un toucher = plein écran), le nom (crayon = renommer), puis la quantité avec − et + (ou tapée) et ✕ = retirer du ticket.
// Chaque changement met le ticket à jour tout de suite (pas de bouton « Ajouter »). Utilisé par les deux Caisses (views/admin/PosPage.tsx, views/PosSellerPage.tsx). Règles de quantité : utils/pos.ts. Renommer : db.renameProduct (responsable / chef-gestionnaire).
import { useBackClose } from '../../utils/useBackClose';
import React, { useEffect, useState } from 'react';
import { Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { allowsDecimal, lineTotal } from '../../utils/pos';
import { formatCurrencyAr } from '../../utils/formatUtils';
import type { Product } from '../../types';
import { SafeImage } from '../SafeImage';
import { tileOf } from '../../utils/posTile';

interface Props {
  product: Product;
  stock: number;
  inCart: number;
  onStep: (d: 1 | -1) => void;
  onSetQty: (value: string) => boolean;
  onRemove: () => void;
  onRename?: (name: string) => boolean; // absent = pas de crayon (ex. vendeur sans droit)
  onClose: () => void;
  t: (fr: string, en: string) => string;
}

export const PosHoldQuantity: React.FC<Props> = ({ product, stock, inCart, onStep, onSetQty, onRemove, onRename, onClose, t }) => {
  useBackClose(true, onClose); // « Retour » du téléphone ferme la fenêtre
  const [big, setBig] = useState(false); // photo en plein écran
  const [editName, setEditName] = useState(false);
  const [name, setName] = useState(product.name);
  const [typed, setTyped] = useState<string | null>(null); // quantité en cours de frappe (sinon : celle du ticket)
  const tile = tileOf(product.name);
  const decimal = allowsDecimal(product.unit);
  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setBig(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [big]);
  const saveName = () => { const v = name.trim(); if (v && v !== product.name && onRename && !onRename(v)) return; setEditName(false); if (!v) setName(product.name); };
  const commit = (v: string) => { const ok = onSetQty(v === '' ? '0' : v); if (ok) setTyped(null); return ok; };
  const shown = typed ?? String(inCart).replace('.', ',');
  const sq = 'min-h-[52px] min-w-[52px] rounded-xl border border-slate-600 bg-slate-900 text-white flex items-center justify-center active:scale-95 disabled:opacity-40';
  return (
    <div className="hq-wrap fixed inset-0 z-[120] bg-black/70" role="dialog" aria-modal="true" aria-label={t('Quantité', 'Quantity')} data-pos-hold-dialog onClick={onClose}>
      <div className="hq-sheet hq-col border border-slate-700 bg-[#0b1220] text-slate-100 shadow-2xl" data-pos-hold-sheet onClick={e => e.stopPropagation()}>
        {product.photo_url ? (
          <button type="button" onClick={() => setBig(true)} aria-label={t(`Agrandir la photo de ${product.name}`, `Enlarge the photo of ${product.name}`)} data-pos-hold-photo className="hq-photo cursor-zoom-in">
            <SafeImage src={product.photo_url} alt="" className="w-full h-full object-contain" />
          </button>
        ) : (
          <div className="hq-photo" aria-hidden="true" data-pos-hold-tile><span className={`text-7xl font-extrabold ${tile.tone}`}>{tile.letter}</span></div>
        )}
        <div className="hq-side">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {editName ? (
                <div className="flex items-center gap-2">
                  <input autoFocus value={name} maxLength={80} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') { e.stopPropagation(); setName(product.name); setEditName(false); } }} aria-label={t('Nom du produit', 'Product name')} data-pos-hold-name-input className="min-h-[44px] flex-1 min-w-0 rounded-lg border border-slate-600 bg-slate-900/70 px-2 text-base text-white" />
                  <button type="button" onClick={saveName} className="min-h-[44px] px-3 rounded-lg bg-emerald-600 text-white text-sm font-bold" data-pos-hold-name-save>{t('OK', 'OK')}</button>
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-lg font-bold truncate min-w-0" data-pos-hold-name>{product.name}</h2>
                  {onRename && <button type="button" onClick={() => { setName(product.name); setEditName(true); }} aria-label={t('Renommer le produit', 'Rename the product')} data-pos-hold-rename className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-600 flex items-center justify-center text-slate-200 shrink-0"><Pencil className="w-4 h-4" /></button>}
                </div>
              )}
              <p className="text-sm text-slate-300">{formatCurrencyAr(product.sell_price_ar)} / {product.unit} · {t(`Stock : ${stock}`, `Stock: ${stock}`)}</p>
            </div>
            <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] -mt-1 -mr-1 flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
          </div>
          <div className="flex items-center gap-2" data-pos-hold-qty>
            <button type="button" onClick={() => { setTyped(null); onStep(-1); }} disabled={inCart <= 0} aria-label={t('Moins', 'Less')} data-pos-hold-minus className={sq}><Minus className="w-5 h-5" /></button>
            <input value={shown} inputMode={decimal ? 'decimal' : 'numeric'} aria-label={t('Quantité dans le ticket', 'Quantity in the ticket')} data-pos-hold-input
              onFocus={e => e.currentTarget.select()}
              onChange={e => setTyped(decimal ? e.target.value.replace(/[^0-9,]/g, '').replace(/,(?=.*,)/g, '') : e.target.value.replace(/[^0-9]/g, ''))}
              onBlur={() => { if (typed !== null) commit(typed); }}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (typed !== null) commit(typed); (e.currentTarget as HTMLInputElement).blur(); } }}
              className="min-h-[52px] flex-1 min-w-0 text-center text-3xl font-extrabold text-white rounded-xl border border-slate-600 bg-slate-900/70" />
            <button type="button" onClick={() => { setTyped(null); onStep(1); }} aria-label={t('Plus', 'More')} data-pos-hold-plus className={sq}><Plus className="w-5 h-5" /></button>
          </div>
          <div className="text-center text-sm text-emerald-300" data-pos-hold-line>{inCart > 0 ? t(`Ligne : ${formatCurrencyAr(lineTotal(inCart, product.sell_price_ar))}`, `Line: ${formatCurrencyAr(lineTotal(inCart, product.sell_price_ar))}`) : t('Pas encore dans le ticket', 'Not in the ticket yet')}</div>
          <div className="grid grid-cols-[1fr_2fr] gap-2">
            <button type="button" disabled={inCart <= 0} onClick={() => { onRemove(); onClose(); }} data-pos-hold-remove className="min-h-[48px] rounded-xl border border-red-500/60 text-red-300 font-semibold disabled:opacity-40 flex items-center justify-center gap-1.5"><Trash2 className="w-4 h-4" />{t('Retirer', 'Remove')}</button>
            <button type="button" onClick={() => { if (typed !== null && !commit(typed)) return; onClose(); }} data-pos-hold-done className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold">{t('Terminé', 'Done')}</button>
          </div>
        </div>
      </div>
      {big && product.photo_url && (
        <div className="fixed inset-0 z-[130] bg-black/90 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={product.name} data-pos-hold-fullscreen onClick={e => { e.stopPropagation(); setBig(false); }}>
          <SafeImage src={product.photo_url} alt={product.name} className="max-w-full max-h-full object-contain" />
          <button type="button" onClick={e => { e.stopPropagation(); setBig(false); }} aria-label={t('Fermer la photo', 'Close the photo')} className="absolute top-3 right-3 min-h-[44px] min-w-[44px] rounded-xl bg-black/60 text-white flex items-center justify-center"><X className="w-5 h-5" /></button>
        </div>
      )}
    </div>
  );
};
