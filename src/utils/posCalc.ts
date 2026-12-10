// Caisse : calculatrice « en direct » : l'expression tapée (2 + 3 × 4) et le RÉSULTAT affiché tout de suite, sans appuyer sur « = ». Ajoute aussi le texte à garder dans l'historique.
// Utilisé par : components/pos/PosCalculator.tsx. Contrôlé par : npm run check:pos-calc. Le moteur (touches, arrondis, erreurs) reste dans utils/pos.ts (calcPress) : on ne le refait pas ici, on l'appelle.
// Pour modifier : `expr` est la partie DÉJÀ validée de l'expression (« 2 + 3 × »), le nombre en cours de saisie est dans `display`. Un état sans `expr` (ancien) marche : on n'affiche juste pas d'expression.
import { calcInitial, calcPress, CALC_ERROR, CALC_MAX_DIGITS, type CalcKey, type CalcState } from './pos';

export type CalcXState = CalcState & { expr?: string; caret?: number }; // caret = place du curseur dans le nombre tapé (0 = avant le 1er caractère) ; absent = on tape à la fin, comme d'habitude
const isOpKey = (k: string): boolean => k === '+' || k === '-' || k === '×' || k === '÷';
const shownOp = (op: string): string => (op === '-' ? '−' : op);

/** Le nombre tapé (display) peut-il être modifié au curseur ? Pas après une erreur ni juste après un opérateur ou « = » (le nombre affiché est alors un résultat, pas une saisie). */
export const calcCanEdit = (st: CalcXState): boolean => !st.error && !st.fresh && st.display.length > 0;

/** Place le curseur dans le nombre tapé (borné entre 0 et la longueur). Sans effet si le nombre n'est pas modifiable. */
export function calcSetCaret(st: CalcXState, caret: number): CalcXState {
  if (!calcCanEdit(st)) return st;
  const c = Math.max(0, Math.min(st.display.length, Math.round(caret)));
  return st.caret === c ? st : { ...st, caret: c };
}

/**
 * Chiffre, virgule ou ⌫ tapé AU CURSEUR (quand un curseur a été placé). Renvoie null si cette touche ne s'applique pas au curseur (opérateur, =, C, % : le moteur normal s'en charge et le curseur disparaît).
 * Mêmes limites que le moteur : 15 chiffres au plus, une seule virgule, pas de zéros inutiles devant (07 → 7).
 */
export function calcEditAtCaret(st: CalcXState, key: CalcKey): CalcXState | null {
  if (st.caret === undefined || !calcCanEdit(st)) return null;
  const isDigit = /^[0-9]$/.test(key);
  if (!isDigit && key !== ',' && key !== '⌫') return null;
  const c = Math.max(0, Math.min(st.display.length, st.caret));
  const d = st.display;
  let out = d, at = c;
  if (key === '⌫') {
    if (c === 0) return st;
    out = d.slice(0, c - 1) + d.slice(c); at = c - 1;
  } else if (key === ',') {
    if (d.includes(',') || d.replace(/-/g, '').length >= CALC_MAX_DIGITS) return st;
    if (c <= (d.startsWith('-') ? 1 : 0)) { out = d.slice(0, c) + '0,' + d.slice(c); at = c + 2; } else { out = d.slice(0, c) + ',' + d.slice(c); at = c + 1; }
  } else {
    if (d.replace(/[-,]/g, '').length >= CALC_MAX_DIGITS) return st;
    out = d.slice(0, c) + key + d.slice(c); at = c + 1;
  }
  // zéros inutiles devant : « 07 » → « 7 » (le curseur recule avec)
  const m = /^(-?)0+(?=\d)/.exec(out);
  if (m) { const cut = m[0].length - m[1].length; out = m[1] + out.slice(m[0].length); at = Math.max(m[1].length, at - cut); }
  if (out === '' || out === '-') return { ...st, display: '0', fresh: true, caret: undefined };
  return { ...st, display: out, caret: Math.min(at, out.length) };
}

/** Appui sur une touche, comme calcPress, en gardant l'expression complète (« 2 + 3 × »). */
export function calcPressX(prev: CalcXState, key: CalcKey): CalcXState {
  const base: CalcXState = prev.error ? { ...calcInitial(), expr: '' } : prev; // après une erreur, tout repart de zéro
  const next = calcPress(prev, key) as CalcXState;
  if (next.error || key === 'C' || key === '=') return { ...next, expr: '' };
  const expr = base.expr ?? '';
  if (isOpKey(key)) {
    if (base.op && base.acc !== null && base.fresh) return { ...next, expr: expr ? `${expr.slice(0, -1)}${shownOp(key)}` : `${base.display} ${shownOp(key)}` }; // « 5 + × 3 » : on change d'opérateur
    if (base.op && base.acc !== null) return { ...next, expr: `${expr || `${String(base.acc).replace('.', ',')} ${shownOp(base.op)}`} ${base.display} ${shownOp(key)}`.trim() }; // on enchaîne : 2 + 3 ×
    return { ...next, expr: `${base.display} ${shownOp(key)}` }; // premier opérateur
  }
  return { ...next, expr }; // chiffres, virgule, ⌫, % : le début de l'expression ne change pas
}

export interface CalcLive { expr: string; value: string; preview: boolean; error: boolean }
/** Ce qu'on affiche : l'expression en cours et la valeur. Avec un opérateur en attente ET un second nombre tapé, `value` est le RÉSULTAT déjà calculé (`preview: true`). Une division par zéro en cours de frappe n'affiche pas d'erreur (elle viendrait seulement avec « = » ou l'opérateur suivant). */
export function calcLive(st: CalcXState): CalcLive {
  if (st.error) return { expr: '', value: CALC_ERROR, preview: false, error: true };
  const prefix = st.expr ?? '';
  if (st.op && st.acc !== null && prefix) {
    if (st.fresh) return { expr: prefix, value: st.display, preview: false, error: false }; // opérateur tout juste tapé
    const r = calcPress(st, '=');
    return { expr: `${prefix} ${st.display}`, value: r.error ? st.display : r.display, preview: !r.error, error: false };
  }
  return { expr: '', value: st.display, preview: false, error: false };
}

/** Le montant en Ar entier de ce qui est AFFICHÉ (le résultat en direct compris), pour « Utiliser ce résultat ». null = erreur ou négatif. */
export function calcLiveAmount(st: CalcXState): string | null {
  const live = calcLive(st);
  if (live.error) return null;
  const n = Number(live.value.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? String(Math.round(n)) : null;
}

/** Si cette touche vient de terminer un calcul (« = » avec un opérateur en attente), le calcul à garder dans l'historique ; sinon null. */
export function calcFinish(prev: CalcXState, key: CalcKey, next: CalcXState): { expr: string; result: string } | null {
  if (key !== '=' || prev.error || next.error || !prev.op || prev.acc === null) return null;
  const head = prev.expr || `${String(prev.acc).replace('.', ',')} ${shownOp(prev.op)}`;
  return { expr: `${head} ${prev.display}`.trim(), result: next.display };
}

/** Reprendre un résultat de l'historique : il devient le nombre de départ (on peut enchaîner avec un opérateur). */
export const calcRecall = (result: string): CalcXState => ({ ...calcInitial(), display: result, fresh: true, expr: '' });

/** Fin d'une expression trop longue : « … 3 × 4 » (on garde la fin, la plus récente). */
export function tailExpr(expr: string, max = 24): string {
  if (expr.length <= max) return expr;
  const cut = expr.slice(-(max - 1));
  const sp = cut.indexOf(' ');
  return `…${sp > 0 && sp < 6 ? cut.slice(sp) : cut}`;
}

/** Touche du clavier de l'ordinateur -> touche de la calculatrice (ou null si ce n'est pas une touche de calcul). Chiffres ; « , » ou « . » = virgule ; + - ; « * » ou « x » = × ; « / » = ÷ ; « % » ; « Entrée » ou « = » = égal ; « Retour arrière » = ⌫ ; « Suppr » ou « c » = tout effacer. Avec Ctrl, Cmd ou Alt : jamais (les raccourcis du navigateur restent libres). */
export function calcKeyFromEvent(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): CalcKey | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const k = e.key;
  if (/^[0-9]$/.test(k)) return k as CalcKey;
  switch (k) {
    case ',': case '.': return ',';
    case '+': return '+';
    case '-': return '-';
    case '*': case 'x': case 'X': return '×';
    case '/': return '÷';
    case '%': return '%';
    case '=': case 'Enter': return '=';
    case 'Backspace': return '⌫';
    case 'Delete': case 'c': case 'C': return 'C';
    default: return null;
  }
}

