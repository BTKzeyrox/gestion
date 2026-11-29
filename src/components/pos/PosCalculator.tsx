// Caisse : calculatrice à touches (0-9, virgule, + − × ÷, %, C, ⌫, =), pour calculer sans quitter le site. Utilisé par : views/admin/PosPage.tsx et PosPaySheet.tsx. Plan : TODO_CAISSE.md (calculatrice).
// Pour modifier : l'affichage seulement ; les calculs sont dans utils/pos.ts (calcPress, calcToAmount). L'état vit dans le parent : il reste quand on masque puis réaffiche la calculatrice.
import React from 'react';
import { calcPress, calcToAmount, type CalcKey, type CalcState } from '../../utils/pos';

interface Props {
  state: CalcState;
  onChange: (next: CalcState) => void;
  onUse?: (amount: string) => void; // « Utiliser comme montant reçu » (fenêtre de paiement)
  useLabel?: string;
  t: (fr: string, en: string) => string;
}
const ROWS: CalcKey[][] = [['C', '⌫', '%', '÷'], ['7', '8', '9', '×'], ['4', '5', '6', '-'], ['1', '2', '3', '+'], ['0', ',', '=']];
const isOp = (k: string): boolean => k === '÷' || k === '×' || k === '-' || k === '+';
const shownOp = (k: string): string => (k === '-' ? '−' : k);

export const PosCalculator: React.FC<Props> = ({ state, onChange, onUse, useLabel, t }) => {
  const amount = calcToAmount(state);
  return (
    <div className="space-y-2" data-pos-calc role="group" aria-label={t('Calculatrice', 'Calculator')}>
      <div className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2 text-right" aria-live="polite">
        <div className="text-[11px] text-slate-400 min-h-[16px]">{state.acc !== null && state.op ? `${String(state.acc).replace('.', ',')} ${shownOp(state.op)}` : ''}</div>
        <div className={`text-3xl font-extrabold break-all ${state.error ? 'text-red-300' : 'text-white'}`} data-pos-calc-display>{state.error ? t('Erreur', 'Error') : state.display}</div>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {ROWS.flat().map(k => (
          <button
            key={k}
            type="button"
            onClick={() => onChange(calcPress(state, k))}
            aria-label={k === '⌫' ? t('Effacer un chiffre', 'Delete a digit') : k === 'C' ? t('Tout effacer', 'Clear all') : k === '-' ? t('Moins', 'Minus') : k === '+' ? t('Plus', 'Plus') : k === '×' ? t('Multiplier', 'Multiply') : k === '÷' ? t('Diviser', 'Divide') : k === '=' ? t('Égale', 'Equals') : k === '%' ? t('Pourcentage', 'Percent') : k === ',' ? t('Virgule', 'Decimal comma') : k}
            className={`min-h-[52px] rounded-lg text-xl font-bold active:scale-95 ${k === '0' ? 'col-span-2' : ''} ${k === '=' ? 'bg-emerald-600 text-white' : isOp(k) ? 'bg-sky-700 text-white' : k === 'C' ? 'bg-red-900/60 text-red-200 border border-red-500/50' : 'bg-slate-800 text-white border border-slate-600'}`}
          >{shownOp(k)}</button>
        ))}
      </div>
      {onUse && (
        <button type="button" disabled={amount === null} onClick={() => amount !== null && onUse(amount)} className="w-full min-h-[48px] rounded-lg border border-emerald-500 text-emerald-200 disabled:opacity-40 text-sm font-semibold">{useLabel || t('Utiliser ce résultat', 'Use this result')}{amount !== null ? ` (${Number(amount).toLocaleString('fr-FR')} Ar)` : ''}</button>
      )}
    </div>
  );
};
