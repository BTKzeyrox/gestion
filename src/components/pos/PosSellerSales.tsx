// Onglet « Mes ventes » de la Caisse du vendeur : total du jour et liste des ventes (sortie de views/PosSellerPage.tsx pour alléger la page).
// Utilisé par : views/PosSellerPage.tsx. Contrôlé par : npm run check:pos-seller. FR/EN avec t(fr, en).
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { sellerDayTotal, type SellerSale } from '../../utils/posSeller';
import { returnBlock, type ReturnRule } from '../../utils/posSellerReturn';

type T = (fr: string, en: string) => string;
const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
const STATE_LABEL: Record<string, [string, string]> = { ok: ['', ''], pending: ['En attente d\'envoi', 'Waiting to be sent'], partial: ['Retour partiel', 'Partly returned'], returned: ['Rendue', 'Returned'], cancelled: ['Annulée', 'Cancelled'] };

export const PosSellerSales: React.FC<{ topBar: React.ReactNode; sales: SellerSale[]; state: 'idle' | 'loading' | 'error'; onReload: () => void; onRepeat: (sale: SellerSale) => void; onShare: (sale: SellerSale) => void; rule: ReturnRule; onReturn: (sale: SellerSale, mode: 'return' | 'exchange') => void; t: T }> = ({ topBar, sales, state, onReload, onRepeat, onShare, rule, onReturn, t }) => {
  const day = sellerDayTotal(sales);
  return (
    <section className="space-y-2" data-pos-seller-sales>
      {topBar}
      <div className="bg-[#0f1722] border rounded-xl border-slate-700 p-3 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-xs text-slate-400">{t('Total de mes ventes d\'aujourd\'hui', 'Total of my sales today')}</div>
          <div className="text-2xl font-extrabold text-white" data-pos-seller-day-total>{formatCurrencyAr(day.net)}</div>
          <div className="text-[11px] text-slate-400">{day.count} {day.count > 1 ? t('ventes', 'sales') : t('vente', 'sale')}{day.returned > 0 ? ` · ${t('rendu par le responsable', 'returned by the manager')} ${formatCurrencyAr(day.returned)}` : ''}</div>
        </div>
        <button type="button" onClick={onReload} disabled={state === 'loading'} aria-label={t('Actualiser', 'Refresh')} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-slate-200 flex items-center justify-center disabled:opacity-50"><RefreshCw className={`w-5 h-5 ${state === 'loading' ? 'animate-spin' : ''}`} /></button>
      </div>
      {state === 'error' && <p role="alert" className="text-sm text-amber-300">{t('Les ventes déjà envoyées n\'ont pas pu être chargées (pas de réseau ?).', 'Sales already sent could not be loaded (no network?).')}</p>}
      {sales.length === 0 && state !== 'loading' && state !== 'error' && <p className="text-sm text-slate-400 py-8 text-center">{t('Aucune vente aujourd\'hui.', 'No sale today.')}</p>}
      <ul className="space-y-2">
        {sales.map(s => (
          <li key={s.id} className="bg-[#0f1722] border rounded-xl border-slate-700 p-3" data-pos-seller-sale={s.no}>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">{s.no}</span>
              <span className="text-xs text-slate-400">{s.time}</span>
              {s.state !== 'ok' && STATE_LABEL[s.state] && <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-900/40 text-amber-200 border border-amber-500/40">{t(STATE_LABEL[s.state][0], STATE_LABEL[s.state][1])}</span>}
              <span className="ml-auto text-base font-bold text-emerald-300">{formatCurrencyAr(s.total)}</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">{s.lines.map(x => `${num(x.qty)} × ${x.name}`).join(' · ')}</div>
            {s.lines.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => onRepeat(s)} data-pos-repeat className="flex-1 min-h-[44px] rounded-lg border border-sky-500/70 text-sky-100 text-sm font-bold">{t('Refaire la même vente', 'Repeat this sale')}</button>
                <button type="button" onClick={() => onShare(s)} data-pos-receipt className="min-h-[44px] px-3 rounded-lg border border-slate-600 text-slate-200 text-sm font-bold">{t('Reçu', 'Receipt')}</button>
                {returnBlock(s, rule, Date.now()) === null && <>
                  <button type="button" onClick={() => onReturn(s, 'return')} data-pos-return className="min-h-[44px] px-3 rounded-lg border border-amber-500/70 text-amber-100 text-sm font-bold">{t('Retour', 'Return')}</button>
                  <button type="button" onClick={() => onReturn(s, 'exchange')} data-pos-exchange className="min-h-[44px] px-3 rounded-lg border border-emerald-500/70 text-emerald-100 text-sm font-bold">{t('Échanger', 'Exchange')}</button>
                </>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
