// Champ pour un montant (prix, coût, somme…) : « 12500 » s'écrit « 12 500 » pendant la frappe, le clavier reste numérique, le curseur ne saute pas.
// Même mode d'emploi qu'un <input> : `onChange` reçoit un objet avec `target.value` = les chiffres SANS espace (« 12500 »), donc les calculs, la sauvegarde et le serveur ne changent pas.
// Utilisé par : fiche produit (prix de vente, d'achat, coût), Finance, factures, bons de commande, budgets, plan/réel, Réglages de la Caisse, retours. Contrôlé par : npm run check:money-input.
import React, { useLayoutEffect, useRef } from 'react';
import { groupDigits, ungroupDigits } from '../utils/formatUtils';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string | number | undefined | null;
  onChange: (e: { target: { value: string } }) => void;
  /** Autorise une virgule (quantités, pourcentages). Les prix en Ar restent des entiers. */
  decimal?: boolean;
};

/** Ce que tape la personne → la valeur gardée (chiffres seulement, sans espace ; une virgule/point si `decimal`). */
export const cleanMoney = (raw: string, decimal = false): string => {
  const s = ungroupDigits(raw);
  if (!decimal) return s.replace(/\D/g, '');
  const m = s.replace(',', '.').replace(/[^\d.]/g, '');
  const i = m.indexOf('.');
  return i < 0 ? m : m.slice(0, i + 1) + m.slice(i + 1).replace(/\./g, '');
};

export const MoneyInput: React.FC<Props> = ({ value, onChange, decimal, inputMode, ...rest }) => {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null); // nombre de chiffres avant le curseur, à remettre après l'espacement
  const shown = groupDigits(value == null ? '' : String(value));
  useLayoutEffect(() => {
    const el = ref.current, n = caret.current;
    caret.current = null;
    if (!el || n == null || document.activeElement !== el) return;
    let pos = 0, seen = 0;
    while (pos < shown.length && seen < n) { if (/[\d.,]/.test(shown[pos])) seen++; pos++; }
    try { el.setSelectionRange(pos, pos); } catch { /* type non géré : le curseur reste où il est */ }
  }, [shown]);
  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode={inputMode || (decimal ? 'decimal' : 'numeric')}
      autoComplete={rest.autoComplete || 'off'}
      value={shown}
      onChange={e => {
        const el = e.target;
        const before = el.value.slice(0, el.selectionStart ?? el.value.length);
        caret.current = (before.match(/[\d.,]/g) || []).length;
        onChange({ target: { value: cleanMoney(el.value, decimal) } });
      }}
    />
  );
};
