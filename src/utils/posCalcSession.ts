// Caisse : l'ÉTAT de la calculatrice (nombre en cours, opérateur, expression) vit ICI, hors de la page. Plan : TODO_CAISSE.md (calculatrice, tablette 2 Go).
// Pourquoi : quand l'état était dans PosPage, CHAQUE touche refaisait le rendu de TOUTE la page Caisse (30 cartes produit, ticket…), ce qui pèse sur une petite tablette. Ici, seule la calculatrice est redessinée.
// Utilisé par : components/pos/PosCalculator.tsx (panneau déplaçable et fenêtre « Encaisser » partagent le même état) ; views/admin/PosPage.tsx remet à zéro en quittant la page. Contrôlé par : npm run check:pos-calc.
// Pour modifier : l'état n'est PAS retenu sur l'appareil (contrairement à l'historique) : fermer ou recharger la Caisse repart de 0, comme avant.
import { calcInitial, type CalcState } from './pos';

/** Un magasin d'état minimal, compatible useSyncExternalStore : lire, écrire, remettre à zéro, s'abonner. Ne prévient les abonnés que si l'état change vraiment. */
export function createCalcSession() {
  let state: CalcState = calcInitial();
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(fn => fn());
  return {
    get: (): CalcState => state,
    getServer: (): CalcState => INITIAL,
    set(next: CalcState): void { if (next === state) return; state = next; emit(); },
    reset(): void { const fresh = calcInitial(); if (JSON.stringify(fresh) === JSON.stringify(state)) return; state = fresh; emit(); },
    subscribe(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; },
    _subs: (): number => subs.size,
  };
}
const INITIAL: CalcState = calcInitial();
export const calcSession = createCalcSession();
