// Caisse C9 : clôture du jour PAR MOYEN DE PAIEMENT (espèces, mobile money, carte, autre) et espèces attendues dans le tiroir. Règle PURE : lit seulement les lignes d'argent.
// Même règle que `dayClosing` (utils/pos.ts) pour le total des ventes et des retours ; en plus : seule la part en espèces des ventes entre dans le tiroir, et un retour rendu par mobile money ou carte ne sort pas du tiroir.
// Une ligne sans moyen écrit = espèces (comme avant) : sans aucun paiement non espèces, `expectedCash` est identique à `dayClosing(...).expectedCash`.
// Utilisé par : components/pos/PosSales.tsx, utils/posSales.ts (texte de clôture). Contrôle : npm run check:pos-pay.
import type { CashEntry } from '../types';
import { parseSaleNote, RETURN_CATEGORY, SALES_CATEGORY } from './pos';
import { classifyMethod, partsOfEntry } from './posPay';

export interface MethodClosing {
  date: string;
  cash: number; mobile: number; card: number; other: number; // ventes de la journée par moyen (leur somme = le total des ventes)
  refundsCash: number; refundsOther: number; // argent rendu : en espèces (sort du tiroir) ou autrement (mobile money, carte : ne sort pas du tiroir)
  expectedCash: number; // espèces attendues = ventes en espèces − retours en espèces
  nonCash: boolean; // vrai s'il y a eu au moins un paiement autre qu'en espèces ce jour-là
}

export function closingByMethod(cash: CashEntry[], date: string): MethodClosing {
  let c = 0, m = 0, k = 0, o = 0, rc = 0, ro = 0;
  for (const e of cash) {
    if (e.date !== date) continue;
    const n = parseSaleNote(e.note);
    if (!n) continue;
    if (e.kind === 'in' && e.category === SALES_CATEGORY && n.kind === 'sale') { const p = partsOfEntry(e); c += p.cash; m += p.mobile; k += p.card; o += p.other; }
    else if (e.kind === 'out' && e.category === RETURN_CATEGORY && n.kind !== 'sale') { if (classifyMethod(e.payment_method) === 'cash') rc += e.amount_ar; else ro += e.amount_ar; }
  }
  return { date, cash: c, mobile: m, card: k, other: o, refundsCash: rc, refundsOther: ro, expectedCash: c - rc, nonCash: m + k + o > 0 || ro > 0 };
}

/** Comment une vente a été payée, retrouvé dans l'argent par son numéro (pour le ticket et pour rendre l'argent de la même façon). Introuvable = espèces. */
export function payOfSale(no: string, cash: CashEntry[]): { method: string; cash: number; mobile: number; card: number; other: number } {
  for (const e of cash) {
    const n = parseSaleNote(e.note);
    if (n && n.kind === 'sale' && n.no === no && e.kind === 'in' && e.category === SALES_CATEGORY) return { method: String(e.payment_method || 'espèces'), ...partsOfEntry(e) };
  }
  return { method: 'espèces', cash: 0, mobile: 0, card: 0, other: 0 };
}

/** Moyen à écrire sur l'argent rendu : le même que la vente si elle a été payée par un seul moyen non espèces (mobile money, carte) ; sinon espèces (rien d'écrit). */
export function refundMethodFor(no: string, cash: CashEntry[]): string | undefined {
  const p = payOfSale(no, cash);
  if (p.mobile > 0 && p.cash === 0 && p.card === 0 && p.other === 0) return 'mobile money';
  if (p.card > 0 && p.cash === 0 && p.mobile === 0 && p.other === 0) return 'carte';
  return undefined;
}
