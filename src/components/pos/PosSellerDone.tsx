// Bandeau « Vente enregistrée » de la Caisse du vendeur (sorti de views/PosSellerPage.tsx). Boutons : refaire la même vente, partager le reçu, fermer.
// Utilisé par : views/PosSellerPage.tsx. Contrôlé par : npm run check:pos-seller. FR/EN avec t(fr, en).
import React from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { formatCurrencyAr } from '../../utils/formatUtils';

type T = (fr: string, en: string) => string;
export interface PosDoneSale { no: string; total: number; change: number }

export const PosSellerDone: React.FC<{ done: PosDoneSale; onRepeat: () => void; onShare: () => void; onClose: () => void; t: T }> = ({ done, onRepeat, onShare, onClose, t }) => (
  <div role="status" className="bg-emerald-900/30 border border-emerald-500 rounded-xl p-3 flex items-start gap-2" data-pos-done>
    <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0" aria-hidden="true" />
    <div className="flex-1 text-sm text-white"><b>{t('Vente', 'Sale')} {done.no}</b> {t('enregistrée', 'saved')} · {formatCurrencyAr(done.total)} · <b>{t('À rendre', 'Change')} {formatCurrencyAr(done.change)}</b>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onRepeat} data-pos-repeat className="min-h-[44px] px-3 rounded-lg border border-sky-400 text-sky-100 text-sm font-bold inline-flex items-center">{t('Refaire la même vente', 'Repeat this sale')}</button>
        <button type="button" onClick={onShare} data-pos-receipt className="min-h-[44px] px-3 rounded-lg border border-slate-500 text-slate-100 text-sm font-bold inline-flex items-center">{t('Partager le reçu', 'Share receipt')}</button>
      </div>
    </div>
    <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
  </div>
);
