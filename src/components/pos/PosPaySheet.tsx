// Caisse : fenêtre de paiement en espèces (total, « Reçu » au clavier numérique, montants ronds, « À rendre » en gros, gros bouton vert « Valider la vente »).
// Utilisé par : views/admin/PosPage.tsx. Plan : TODO_CAISSE.md (C2). Pour modifier : l'affichage seulement ; la monnaie et les montants ronds viennent de utils/pos.ts.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calculator } from 'lucide-react';
import { changeDue, quickAmounts, type CalcState } from '../../utils/pos';
import { PosCalculator } from './PosCalculator';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { useLockBodyScroll } from '../../utils/useLockBodyScroll';

interface Props { total: number; busy: boolean; error: string; calc: CalcState; onCalc: (next: CalcState) => void; onClose: () => void; onConfirm: (received: string) => void; t: (fr: string, en: string) => string }

export const PosPaySheet: React.FC<Props> = ({ total, busy, error, calc, onCalc, onClose, onConfirm, t }) => {
  const [received, setReceived] = useState('');
  const [showCalc, setShowCalc] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useLockBodyScroll(true);
  useEffect(() => { ref.current?.focus(); }, []);
  const r = received.trim() === '' ? null : changeDue(total, received);
  const canValidate = !!r && r.ok && !busy;
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('Paiement en espèces', 'Cash payment')} onClick={() => { if (!busy) onClose(); }}>
      <div className="w-full sm:max-w-md bg-[#0f1722] border border-slate-700 rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[95vh] overflow-y-auto" onClick={e => e.stopPropagation()} data-pos-pay>
        <div className="text-center">
          <div className="text-xs text-slate-400">{t('Total à payer', 'Total to pay')}</div>
          <div className="text-4xl font-extrabold text-white" data-pos-pay-total>{formatCurrencyAr(total)}</div>
        </div>
        <label className="block">
          <span className="text-sm text-slate-300">{t('Reçu (espèces)', 'Received (cash)')}</span>
          <input ref={ref} value={received} onChange={e => setReceived(e.target.value)} inputMode="numeric" placeholder="0" aria-label={t('Montant reçu', 'Amount received')} onKeyDown={e => { if (e.key === 'Enter' && canValidate) onConfirm(received); }} className="mt-1 w-full min-h-[56px] rounded-xl border border-slate-600 bg-slate-900/60 px-3 text-2xl font-bold text-white text-right" />
        </label>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('Montants ronds', 'Round amounts')}>
          {quickAmounts(total).map((a, i) => (
            <button key={a} type="button" onClick={() => setReceived(String(a))} className="min-h-[48px] rounded-lg border border-slate-600 text-white text-sm font-semibold active:scale-95">{i === 0 ? t('Exact', 'Exact') : a.toLocaleString('fr-FR')}</button>
          ))}
        </div>
        <button type="button" aria-pressed={showCalc} onClick={() => setShowCalc(v => !v)} className="w-full min-h-[44px] rounded-lg border border-slate-600 text-slate-200 text-sm flex items-center justify-center gap-2"><Calculator className="w-4 h-4" aria-hidden="true" />{showCalc ? t('Masquer la calculatrice', 'Hide calculator') : t('Calculatrice', 'Calculator')}</button>
        {showCalc && <PosCalculator state={calc} onChange={onCalc} onUse={a => { setReceived(a); setShowCalc(false); }} useLabel={t('Utiliser comme montant reçu', 'Use as amount received')} t={t} />}
        <div className={`rounded-xl border p-3 text-center ${r && r.ok ? 'border-emerald-500 bg-emerald-900/20' : r ? 'border-red-500/60 bg-red-900/20' : 'border-slate-700'}`} aria-live="polite">
          <div className="text-xs text-slate-300">{t('À rendre', 'Change to give')}</div>
          <div className="text-3xl font-extrabold text-white" data-pos-change>{r && r.ok ? formatCurrencyAr(r.change) : r ? t('Montant trop petit', 'Amount too small') : '—'}</div>
        </div>
        {error && <p role="alert" className="text-sm text-red-300 text-center">{error}</p>}
        <button type="button" disabled={!canValidate} onClick={() => onConfirm(received)} className="w-full min-h-[60px] rounded-xl bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 text-white text-lg font-bold active:scale-[0.99]">{busy ? t('Enregistrement…', 'Saving…') : t('Valider la vente', 'Confirm sale')}</button>
        <button type="button" disabled={busy} onClick={onClose} className="w-full min-h-[44px] rounded-xl border border-slate-600 text-slate-200 text-sm">{t('Retour au ticket', 'Back to ticket')}</button>
      </div>
    </div>,
    document.body,
  );
};
