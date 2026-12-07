// Caisse : calculatrice à touches (0-9, virgule, + − × ÷, %, C, ⌫, =) avec résultat EN DIRECT (affiché avant « = ») et historique effacé après 1 h. Utilisé par : views/admin/PosPage.tsx (panneau déplaçable) et PosPaySheet.tsx. Plan : TODO_CAISSE.md (calculatrice).
// Un seul champ : l'expression à gauche (2 + 3 × 4), le résultat à droite (= 20) ; plus de ligne vide au-dessus. Pour modifier : l'affichage seulement ; le moteur est dans utils/pos.ts, l'expression et le direct dans utils/posCalc.ts, l'historique dans utils/posCalcHistory.ts.
// L'état de la calculatrice vit dans le parent : il reste quand on masque puis réaffiche la calculatrice. L'historique est partagé (panneau et fenêtre « Encaisser » voient la même liste).
import React, { useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronUp, Delete, History } from 'lucide-react';
import { type CalcKey, type CalcState } from '../../utils/pos';
import { calcFinish, calcKeyFromEvent, calcLive, calcLiveAmount, calcPressX, calcRecall, tailExpr, type CalcXState } from '../../utils/posCalc';
import { calcHistory } from '../../utils/posCalcHistory';
import { calcSession } from '../../utils/posCalcSession';

interface Props {
  state?: CalcState; // absent = la session partagée (utils/posCalcSession.ts) : seule la calculatrice est redessinée à chaque touche
  onChange?: (next: CalcState) => void;
  onUse?: (amount: string) => void; // « Utiliser comme montant reçu » (fenêtre de paiement)
  useLabel?: string;
  history?: boolean; // false = pas de bouton « Historique » ici (le panneau flottant a son icône dans sa barre)
  t: (fr: string, en: string) => string;
}
type Key = CalcKey | '00';
const ROWS: Key[][] = [['C', '⌫', '%', '÷'], ['7', '8', '9', '×'], ['4', '5', '6', '-'], ['1', '2', '3', '+'], ['0', '00', ',', '=']];
/** Affichage seulement : « 500000 » → « 500 000 » (partie entière groupée par 3, virgule et chiffres après inchangés). Le calcul garde les vrais nombres. */
export const spaced = (s: string): string => s.replace(/\d+(?:,\d*)?/g, m => { const [i, d] = m.split(','); return i.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + (d === undefined ? '' : ',' + d); });
const isOp = (k: string): boolean => k === '÷' || k === '×' || k === '-' || k === '+';
const keyBg = (k: string): React.CSSProperties | undefined => (k === '+' ? { background: '#16a34a' } : k === '=' ? { background: '#047857' } : undefined); // couleurs fixes : le thème de l'application ne doit pas les changer en bleu
const keyCls = (k: string): string => k === '+' ? 'bg-emerald-600 text-white' : k === '-' ? 'bg-orange-500 text-white' : k === '×' ? 'bg-violet-600 text-white' : k === '÷' ? 'bg-sky-600 text-white' : k === '=' ? 'bg-emerald-800 text-white text-3xl' : k === '⌫' ? 'bg-red-600 text-white' : k === 'C' ? 'bg-red-100 text-red-700' : k === '%' ? 'bg-slate-300 text-slate-900' : 'bg-white text-slate-900';
const shownOp = (k: string): string => (k === '-' ? '−' : k);
const sizeCls = (value: string): string => (value.length <= 7 ? 'text-5xl' : value.length <= 10 ? 'text-4xl' : value.length <= 13 ? 'text-3xl' : 'text-2xl'); // la taille baisse, la largeur ne change jamais

export const PosCalculator: React.FC<Props> = ({ state, onChange, onUse, useLabel, history: showHistoryBtn = true, t }) => {
  const session = useSyncExternalStore(calcSession.subscribe, calcSession.get, calcSession.getServer);
  const controlled = state !== undefined; // un état donné (essais, ancien usage) est respecté tel quel
  const st = (controlled ? state : session) as CalcXState;
  const live = calcLive(st);
  const amount = calcLiveAmount(st);
  const typed = live.preview ? st.display : live.value; // ce qui est tapé (le 2e nombre), pas le résultat en direct
  const history = useSyncExternalStore(calcHistory.subscribe, calcHistory.getSnapshot, calcHistory.getServerSnapshot);
  const [showHistory, setShowHistory] = useState(false);

  const change = (next: CalcState) => { if (controlled) onChange?.(next); else calcSession.set(next); };
  const press = (k: CalcKey) => {
    const base = (controlled ? st : calcSession.get()) as CalcXState; // l'état le plus récent (pas celui du dernier affichage)
    const next = calcPressX(base, k);
    const done = calcFinish(base, k, next);
    if (done) calcHistory.add(done); // un calcul terminé avec « = » entre dans l'historique
    change(next);
  };
  // Clavier d'ordinateur : seulement quand le focus est DANS la calculatrice (après un clic ou une touche) ; la recherche et les champs de montant ne sont jamais gênés
  const onKey = (e: React.KeyboardEvent) => {
    const k = calcKeyFromEvent(e);
    if (k === null) return;
    e.preventDefault(); // une touche de calcul ne doit pas aussi « cliquer » le bouton qui a le focus
    e.stopPropagation();
    press(k);
  };
  return (
    <div style={{ background: '#fde68a' }} className="space-y-2 rounded-xl p-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" data-pos-calc role="group" aria-label={t('Calculatrice', 'Calculator')} tabIndex={0} onKeyDown={onKey} aria-keyshortcuts="0 1 2 3 4 5 6 7 8 9 , . + - * / % Enter Backspace Delete" data-pos-calc-keys>
      <div style={{ background: '#fffbeb', color: '#111827' }} className="rounded-xl px-3 py-2 h-[88px] overflow-hidden flex flex-col justify-center" data-pos-calc-field>
        <div className="truncate text-left text-sm" style={{ color: '#4b5563' }} data-pos-calc-expr title={live.expr}>{spaced(tailExpr(live.expr, 22)) || '\u00a0'}</div>
        {/* Le gros chiffre = ce que l'on TAPE ; le résultat en direct est en petit dessous (après « = » il redevient le gros chiffre) */}
        <div className={`text-right font-extrabold leading-none whitespace-nowrap overflow-hidden ${sizeCls(spaced(typed))}`} style={{ color: live.error ? '#dc2626' : '#111827' }} aria-live="polite" data-pos-calc-result>
          <span data-pos-calc-display>{live.error ? t('Erreur', 'Error') : spaced(typed)}</span>
        </div>
        <div className="text-right text-base font-bold leading-tight h-5 truncate" style={{ color: '#047857' }} data-pos-calc-preview>{live.preview ? <><span aria-hidden="true">= </span>{spaced(live.value)}</> : '\u00a0'}</div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {ROWS.flat().map(k => (
          <button
            key={k}
            type="button"
            onClick={() => { if (k === '00') { press('0'); press('0'); } else press(k); }}
            aria-label={k === '⌫' ? t('Effacer un chiffre', 'Delete a digit') : k === 'C' ? t('Tout effacer', 'Clear all') : k === '-' ? t('Moins', 'Minus') : k === '+' ? t('Plus', 'Plus') : k === '×' ? t('Multiplier', 'Multiply') : k === '÷' ? t('Diviser', 'Divide') : k === '=' ? t('Égale', 'Equals') : k === '%' ? t('Pourcentage', 'Percent') : k === ',' ? t('Virgule', 'Decimal comma') : k === '00' ? t('Double zéro', 'Double zero') : k}
            style={keyBg(k)}
            className={`min-h-[54px] rounded-lg font-extrabold active:scale-95 ${isOp(k) ? 'text-5xl leading-none' : 'text-2xl'} ${keyCls(k)}`}
          >{k === '⌫' ? <Delete className="w-8 h-8 mx-auto" strokeWidth={2.5} aria-hidden="true" /> : shownOp(k)}</button>
        ))}
      </div>
      {onUse && (
        <button type="button" disabled={amount === null} onClick={() => amount !== null && onUse(amount)} className="w-full min-h-[48px] rounded-lg border border-emerald-500 text-emerald-200 disabled:opacity-40 text-sm font-semibold">{useLabel || t('Utiliser ce résultat', 'Use this result')}{amount !== null ? ` (${Number(amount).toLocaleString('fr-FR')} Ar)` : ''}</button>
      )}
      {showHistoryBtn && (
      <div data-pos-calc-history-box>
        <button type="button" aria-expanded={showHistory} onClick={() => setShowHistory(v => !v)} data-pos-calc-history-toggle className="w-full min-h-[44px] rounded-lg border border-slate-600 text-slate-200 text-sm font-semibold flex items-center justify-center gap-2">
          <History className="w-4 h-4" aria-hidden="true" />{t('Historique', 'History')}{history.length > 0 ? ` (${history.length})` : ''}
          {showHistory ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
        </button>
        {showHistory && (
          <div className="mt-2 space-y-1.5" data-pos-calc-history>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-2" data-pos-calc-history-empty>{t('Aucun calcul pour l\'instant.', 'No calculation yet.')}</p>
            ) : (
              <ul className="space-y-1 max-h-44 overflow-y-auto overscroll-contain">
                {history.map(h => (
                  <li key={h.id}>
                    <button type="button" onClick={() => change(calcRecall(h.result))} data-pos-calc-history-item aria-label={`${t('Reprendre', 'Reuse')} ${spaced(h.result)} (${h.expr})`} className="w-full min-h-[44px] rounded-lg bg-slate-800/70 border border-slate-700 px-3 py-1 flex items-baseline gap-2 text-left active:scale-[0.99]">
                      <span className="flex-1 min-w-0 truncate text-xs text-slate-300" title={h.expr}>{spaced(tailExpr(h.expr, 30))}</span>
                      <span className="shrink-0 text-base font-extrabold text-white">= {spaced(h.result)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2">
              <p className="flex-1 text-[11px] text-slate-400">{t('Effacé automatiquement après 1 h', 'Automatically deleted after 1 hour')}</p>
              {history.length > 0 && <button type="button" onClick={() => calcHistory.clear()} data-pos-calc-history-clear className="min-h-[44px] px-3 rounded-lg border border-slate-600 text-xs text-slate-200">{t('Vider l\'historique', 'Clear history')}</button>}
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
};
