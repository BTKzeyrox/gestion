// Caisse : icône « historique » de la calculatrice (dans la barre du panneau). Un clic ouvre la liste des derniers calculs PAR-DESSUS (le panneau ne grandit pas) ; toucher un calcul reprend son résultat.
// Utilisé par : views/admin/PosPage.tsx, views/PosSellerPage.tsx (via PosFloatingPanel `actions`). L'historique est partagé avec la calculatrice (utils/posCalcHistory.ts) et s'efface après 1 h.
import React, { useState, useSyncExternalStore } from 'react';
import { History } from 'lucide-react';
import { calcRecall, tailExpr } from '../../utils/posCalc';
import { calcHistory } from '../../utils/posCalcHistory';
import { calcSession } from '../../utils/posCalcSession';
import { spaced } from './PosCalculator';

export const PosCalcHistory: React.FC<{ t: (fr: string, en: string) => string }> = ({ t }) => {
  const history = useSyncExternalStore(calcHistory.subscribe, calcHistory.getSnapshot, calcHistory.getServerSnapshot);
  const [open, setOpen] = useState(false);
  const label = t('Historique des calculs', 'Calculation history');
  return (
    <div className="relative shrink-0">
      <button type="button" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(v => !v)} data-pos-calc-history-toggle
        className={`min-h-[48px] min-w-[48px] rounded-lg flex items-center justify-center active:scale-95 ${open ? 'bg-amber-400 text-slate-900' : 'bg-slate-700 text-amber-200'}`}>
        <History className="w-7 h-7" strokeWidth={2.5} aria-hidden="true" />
        {history.length > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-900 text-[11px] font-extrabold flex items-center justify-center" aria-hidden="true">{history.length}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-20 w-64 rounded-xl border border-slate-600 bg-[#0f1722] p-2 shadow-2xl" data-pos-calc-history>
          {history.length === 0 ? (
            <p className="text-xs text-slate-300 text-center py-3" data-pos-calc-history-empty>{t('Aucun calcul pour l\'instant.', 'No calculation yet.')}</p>
          ) : (
            <ul className="space-y-1 max-h-52 overflow-y-auto overscroll-contain">
              {history.map(h => (
                <li key={h.id}>
                  <button type="button" onClick={() => { calcSession.set(calcRecall(h.result)); setOpen(false); }} data-pos-calc-history-item aria-label={`${t('Reprendre', 'Reuse')} ${h.result} (${h.expr})`}
                    className="w-full min-h-[44px] rounded-lg bg-slate-800 px-3 py-1 flex items-baseline gap-2 text-left">
                    <span className="flex-1 min-w-0 truncate text-xs text-slate-300" title={h.expr}>{spaced(tailExpr(h.expr, 30))}</span>
                    <span className="shrink-0 text-base font-extrabold text-white">= {spaced(h.result)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-2 mt-1">
            <p className="flex-1 text-[11px] text-slate-400">{t('Effacé après 1 h', 'Deleted after 1 hour')}</p>
            {history.length > 0 && <button type="button" onClick={() => calcHistory.clear()} data-pos-calc-history-clear className="min-h-[40px] px-3 rounded-lg border border-slate-600 text-xs text-slate-200">{t('Vider', 'Clear')}</button>}
          </div>
        </div>
      )}
    </div>
  );
};
