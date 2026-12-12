// Caisse : carte d'un produit (un toucher = l'ajoute au panier). Utilisé par : views/admin/PosPage.tsx. Plan : TODO_CAISSE.md (C2).
// Pour modifier : nom, photo, prix de vente, stock restant (rouge si bas, grisé et marqué « Épuisé » si zéro), nom de la zone (`place`, seulement pour le vendeur ; vide = rien d'affiché). Les règles de recherche et de panier sont dans utils/pos.ts.
import React, { useRef } from 'react';
import { Star, Trophy } from 'lucide-react';
import { SafeImage } from '../SafeImage';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { tileOf } from '../../utils/posTile';
import type { Product } from '../../types';
import type { BestKind } from '../../utils/posBest';
import { holdCancel, holdDown, holdMove, holdTimeout, holdUp, type HoldState } from '../../utils/posHold';
import { tap } from '../../utils/haptic';

interface Props { product: Product; qty: number; inCart: number; onAdd: () => void; onHold?: () => void; t: (fr: string, en: string) => string; belowZero?: boolean; best?: BestKind | null; onToggleFavorite?: () => void; place?: string; dense?: 0 | 1 | 2 }
const BEST: Record<BestKind, { fr: string; en: string; frLong: string; enLong: string }> = {
  week: { fr: 'Top sem.', en: 'Top wk', frLong: 'Le plus vendu de la semaine (7 derniers jours)', enLong: 'Best seller of the week (last 7 days)' },
  month: { fr: 'Top mois', en: 'Top mo', frLong: 'Le plus vendu du mois (30 derniers jours)', enLong: 'Best seller of the month (last 30 days)' },
  both: { fr: 'Top sem.+mois', en: 'Top wk+mo', frLong: 'Le plus vendu de la semaine et du mois', enLong: 'Best seller of the week and of the month' },
};
/** Prix court pour les cases étroites : 1500 → « 1,5k », 12000 → « 12k ». */
const shortPrice = (n: number, whole = false): string => (n >= 1000 ? `${whole ? Math.round(n / 1000) : String(Math.round(n / 100) / 10).replace('.', ',')}k` : String(Math.round(n)));
const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');

export const PosProductCard: React.FC<Props> = ({ product, qty, inCart, onAdd, onHold, t, belowZero = false, best = null, onToggleFavorite, place = '', dense = 0 }) => {
  const hold = useRef<HoldState>({ phase: 'idle', pointerId: null, x: 0, y: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const clearHold = (cancel = false) => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } if (cancel) hold.current = holdCancel(hold.current); };
  const pointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return; // clic droit : géré par onContextMenu (pas de maintien)
    if (hold.current.phase !== 'idle') { clearHold(true); return; }
    hold.current = holdDown({ pointerId: e.pointerId, x: e.clientX, y: e.clientY });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture non disponible */ }
    timer.current = setTimeout(() => { hold.current = holdTimeout(hold.current); if (hold.current.phase === 'long') { suppressClick.current = true; tap('light'); onHold?.(); } }, 500);
  };
  const pointerMove = (e: React.PointerEvent<HTMLButtonElement>) => { const next = holdMove({ pointerId: e.pointerId, x: e.clientX, y: e.clientY }, hold.current); if (next.phase === 'moved') clearHold(); hold.current = next; };
  const pointerUp = (e: React.PointerEvent<HTMLButtonElement>) => { const wasLong = hold.current.phase === 'long'; clearHold(); hold.current = holdUp(e.pointerId, hold.current); if (wasLong) suppressClick.current = true; };
  // Clic droit (souris) = comme maintenir : ouvre la fenêtre Quantité (le menu du navigateur ne s'ouvre pas). Au doigt, l'appui long a déjà ouvert la fenêtre : on ne la rouvre pas.
  const contextMenu = (e: React.MouseEvent<HTMLButtonElement>) => { e.preventDefault(); if (hold.current.phase === 'long') return; clearHold(true); tap('light'); onHold?.(); };
  const keyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => { if (e.shiftKey && e.key === 'Enter') { e.preventDefault(); suppressClick.current = true; tap('light'); onHold?.(); } };
  const empty = qty <= 0 && !belowZero; // réglage « Vendre sous zéro » (C6) : un produit à 0 reste vendable
  const low = !empty && product.alert_threshold > 0 && qty <= product.alert_threshold;
  const tile = tileOf(product.name);
  const fav = product.favorite === true;
  const showStar = fav || !!onToggleFavorite; // le responsable voit toujours l'étoile (pour marquer) ; les autres seulement si le produit est favori
  return (
    <div className="relative isolate h-full" data-pos-card>
    <button
      type="button"
      onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } onAdd(); }}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={() => { clearHold(true); }}
      onKeyDown={keyDown}
      onContextMenu={contextMenu}
      aria-disabled={empty}
      title={dense > 0 ? `${product.name} · ${formatCurrencyAr(product.sell_price_ar)}` : undefined}
      data-pos-product={product.id}
      data-pos-selected={inCart > 0 && !empty ? 'true' : undefined}
      // Produit choisi : fond vert (en dégradé uni : le thème impose backgroundColor) + cadre épais (couleurs FIXES en ligne : le thème ne les ternit pas)
      style={inCart > 0 && !empty ? { backgroundImage: 'linear-gradient(rgba(16,185,129,0.30), rgba(16,185,129,0.30))', borderColor: '#10b981', borderWidth: 2, boxShadow: '0 0 0 2px rgba(16,185,129,0.35)' } : undefined}
      aria-label={`${product.name}, ${formatCurrencyAr(product.sell_price_ar)}, ${empty ? t('épuisé', 'out of stock') : `${num(qty)} ${product.unit}`}${fav ? `, ${t('favori', 'favorite')}` : ''}${best ? `, ${t(BEST[best].frLong.toLowerCase(), BEST[best].enLong.toLowerCase())}` : ''}`}
      className={`relative w-full h-full text-left rounded-xl border ${dense === 2 ? 'p-0.5 gap-0.5 items-center justify-center' : dense === 1 ? 'p-1 gap-0.5' : 'p-2 gap-1'} min-h-[44px] flex flex-col active:scale-[0.98] transition ${empty ? 'border-slate-700 bg-slate-900/40 opacity-50' : inCart > 0 ? 'border-emerald-500 bg-emerald-900/20' : 'border-slate-700 bg-slate-900/60 hover:border-sky-500'}`}
    >
      {best && dense === 0 && <span data-pos-best={best} title={t(BEST[best].frLong, BEST[best].enLong)} className="absolute top-1.5 left-1.5 z-10 max-w-[calc(100%-2.75rem)] h-6 px-1.5 rounded-full bg-amber-500 text-slate-900 text-[10px] font-extrabold flex items-center gap-1"><Trophy className="w-3 h-3 shrink-0" aria-hidden="true" /><span className="truncate">{t(BEST[best].fr, BEST[best].en)}</span></span>}
      {inCart > 0 && <span className={`absolute z-10 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center ${dense === 2 ? 'top-0 right-0 min-w-[16px] h-4 px-1 text-[9px]' : 'top-1.5 right-1.5 min-w-[24px] h-6 px-1.5 text-xs'}`}>{num(inCart)}</span>}
      {dense < 2 && <div className={`w-full ${dense === 1 ? 'h-10' : 'h-20 sm:h-24'} rounded-lg overflow-hidden bg-slate-800 flex items-center justify-center`}>
        {product.photo_url ? <SafeImage src={product.photo_url} alt="" className="w-full h-full object-cover" loading="lazy" /> : <span className={`w-full h-full flex items-center justify-center text-3xl font-extrabold ${tile.tone}`} aria-hidden="true" data-pos-tile>{tile.letter}</span>}
      </div>}
      {dense >= 1 ? (dense === 2 ? <span className={`text-lg font-extrabold leading-none text-center ${tile.tone}`} aria-hidden="true" data-pos-tile>{tile.letter}</span> : null) : <span className={`${dense === 1 ? 'text-[9px] block max-w-full' : 'text-sm line-clamp-2'} font-semibold text-white leading-tight`} style={dense === 1 ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : undefined}>{product.name}</span>}
      <span className={`${dense === 2 ? 'text-[8px] text-center leading-none' : dense === 1 ? 'text-[10px] text-center' : 'text-base'} font-bold text-emerald-300`} style={dense > 0 ? { whiteSpace: 'nowrap' } : undefined}>{dense === 0 ? formatCurrencyAr(product.sell_price_ar) : shortPrice(product.sell_price_ar, dense === 2)}</span>
      {dense === 0 && <span className={`text-[11px] font-semibold ${showStar ? 'pr-9' : ''} ${empty ? 'text-red-300' : low ? 'text-amber-300' : 'text-slate-400'}`}>
        {empty ? t('Épuisé', 'Out of stock') : `${num(qty)} ${product.unit}${low ? ` · ${t('bas', 'low')}` : ''}`}
      </span>}
      {place && dense === 0 && <span data-pos-place className="text-[11px] font-semibold text-sky-300 truncate">📍 {place}</span>}
    </button>
    {onToggleFavorite && dense === 0 ? (
      <button type="button" onClick={onToggleFavorite} aria-pressed={fav} data-pos-fav={fav ? 'on' : 'off'}
        aria-label={fav ? t(`Retirer ${product.name} des favoris`, `Remove ${product.name} from favorites`) : t(`Mettre ${product.name} en favori`, `Make ${product.name} a favorite`)}
        title={fav ? t('Favori (partagé avec tous) : toucher pour retirer', 'Favorite (shared with everyone): tap to remove') : t('Mettre en favori (partagé avec tous)', 'Make favorite (shared with everyone)')}
        className="absolute bottom-0.5 right-0.5 w-9 h-9 rounded-full flex items-center justify-center cursor-pointer">
        <Star className={`w-5 h-5 ${fav ? 'fill-amber-400 text-amber-400' : 'text-slate-500'}`} aria-hidden="true" />
      </button>
    ) : fav && dense === 0 ? (
      <span data-pos-fav-badge className="absolute bottom-1 right-1 w-8 h-8 flex items-center justify-center pointer-events-none" aria-hidden="true"><Star className="w-5 h-5 fill-amber-400 text-amber-400" /></span>
    ) : null}
    </div>
  );
};
