// Caisse : paiement en ESPÈCES avec les vraies coupures de l'Ariary (100, 200, 500, 1 000, 2 000, 5 000, 10 000, 20 000 Ar) qui s'ADDITIONNENT : 20 000 + 20 000 = 40 000 reçus. Plan : TODO_CAISSE.md.
// Utilisé par : components/pos/PosPaySheet.tsx. Contrôlé par : npm run check:pos-cash (règles + exemples de BTK) et l'essai manuel scripts/manual/pos-cash-dom.tsx (vrais clics).
// Pour modifier : `MG_NOTES` = les coupures qui existent ; il n'y a PAS de billet de 50 000 ni de 100 000 (le plus gros est 20 000). On n'affiche que le total reçu et le à rendre : jamais le détail des billets.
import { MAX_AMOUNT, parseAmount } from './finance';

export const MG_NOTES = [100, 200, 500, 1000, 2000, 5000, 10000, 20000] as const;

/**
 * Montants totaux que le client peut donner rapidement. Le bouton ne représente
 * jamais une coupure à ajouter : il remplit directement le total reçu.
 * Les paliers sont construits avec des valeurs composables avec les coupures
 * malgaches et on garde peu de choix pour rester rapide sur téléphone.
 */
export function quickCashAmounts(due: number): number[] {
  const total = Math.max(0, Math.round(Number(due) || 0));
  if (total <= 0) return [];
  const steps = total < 5000 ? [2000, 5000, 10000] : [5000, 10000, 20000];
  // Total « rond » (5 000, 10 000…) : le client ajoute souvent une petite pièce pour faciliter la monnaie (5 000 → 6 000), en plus du billet suivant.
  const extra = total >= 5000 && total % 5000 === 0 ? [total + 1000] : [];
  return [...new Set([total, ...extra, ...steps.map(step => Math.ceil(total / step) * step)])]
    .filter(x => x >= total && x <= MAX_AMOUNT)
    .slice(0, 4);
}

/** Le montant du champ « Reçu » en Ar entier : vide, invalide ou négatif = 0. Accepte « 39 000 » et « 39000 ». */
export function receivedAmount(received: string): number {
  const txt = String(received ?? '').trim();
  const v = parseAmount(txt === '' ? '0' : txt);
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
}

/** Ajoute une coupure au montant reçu (texte du champ) et renvoie le nouveau texte (nombre entier). Une coupure qui n'existe pas, ou un total au-delà du maximum : le montant ne change pas. */
export function addNote(received: string, note: number): string {
  const cur = receivedAmount(received);
  if (!(MG_NOTES as readonly number[]).includes(note)) return String(cur);
  const sum = cur + note;
  return sum > MAX_AMOUNT ? String(cur) : String(sum);
}

export type CashStatus =
  | { kind: 'empty' }                                  // rien reçu pour l'instant
  | { kind: 'invalid' }                                // du texte qui n'est pas un montant
  | { kind: 'short'; missing: number }                 // pas assez : il manque `missing` Ar
  | { kind: 'ok'; change: number };                    // assez : `change` Ar à rendre (0 = compte juste)

/** Où en est le paiement : rien reçu, pas assez (combien il manque), ou assez (combien rendre). `due` = ce qui se paie en espèces. */
export function cashStatus(due: number, received: string): CashStatus {
  const txt = String(received ?? '').trim();
  if (txt === '') return { kind: 'empty' };
  const v = parseAmount(txt);
  if (!Number.isFinite(v) || v < 0 || v > MAX_AMOUNT) return { kind: 'invalid' };
  const got = Math.round(v);
  return got >= due ? { kind: 'ok', change: got - due } : { kind: 'short', missing: due - got };
}
