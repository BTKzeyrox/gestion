// Caisse C9-crédit : vente à crédit liée à une fiche client, HORS LIGNE. Règle PURE : aucun écran, aucun réseau, aucune horloge, aucune écriture.
// Principe : pas de facture émise par le serveur (c'est ce qui empêcherait le hors ligne). La dette est lue dans les écritures déjà synchronisées :
//  • la VENTE à crédit = les mouvements de stock « Vente V-… · prix N · crédit <client> » (aucune ligne d'argent « Ventes » : rien n'est encaissé) ;
//  • un PAIEMENT du client = une entrée d'argent « Paiement V-… » (catégorie « Ventes », client_name rempli, moyen écrit si non espèces) ;
//  • un RETOUR / une annulation fait d'abord baisser la dette ; on ne rend de l'argent que si le client a déjà payé plus que ce qu'il garde.
// Dette d'une vente = ce que le client garde (total payable − retours) − ce qu'il a réellement versé (paiements − argent rendu), jamais négative.
// Utilisé par : db/parts/stock.ts, components/pos/PosCredits.tsx, components/pos/PosSales.tsx, utils/posClosing.ts. Contrôle : npm run check:pos-credit.
// Interrupteur : Réglages > Conditions > Caisse > « Vente à crédit (client lié) » (client_link), éteint au départ.
import type { CashEntry, Client } from '../types';
import { MAX_AMOUNT, parseAmount, type CashDraft } from './finance';
import { parseSaleNote, RETURN_CATEGORY, SALES_CATEGORY, type SaleView } from './pos';
import { cleanRef, PAY_STORED, PAY_REF_MAX, type PayMethod } from './posPay';

export interface CreditSale {
  no: string; date: string; client_id: string;
  total: number; // ce que le client doit pour cette vente au départ (après remise)
  returned: number; // valeur des articles rendus (la dette baisse d'autant)
  kept: number; // ce que le client garde = total − rendu
  paid: number; // paiements reçus
  refunded: number; // argent rendu au client (seulement s'il avait payé plus que ce qu'il garde)
  balance: number; // ce qui reste à payer (≥ 0)
  state: SaleView['state'];
}

const sumBy = (cash: CashEntry[], no: string, pred: (e: CashEntry) => boolean): number => {
  let t = 0;
  for (const e of cash) { if (!pred(e)) continue; const n = parseSaleNote(e.note); if (n && n.no === no) t += e.amount_ar; }
  return t;
};
/** Paiements reçus pour une vente à crédit (entrées « Paiement V-… »). */
export const paymentsOf = (no: string, cash: CashEntry[]): number => sumBy(cash, no, e => e.kind === 'in' && e.category === SALES_CATEGORY && parseSaleNote(e.note)?.kind === 'payment');
/** Argent rendu pour une vente (sorties « Retour client » : retours et annulation). */
export const refundsOf = (no: string, cash: CashEntry[]): number => sumBy(cash, no, e => e.kind === 'out' && e.category === RETURN_CATEGORY && parseSaleNote(e.note)?.kind !== 'sale');

/** Les ventes à crédit, avec ce qui reste à payer. Une vente payée comptant n'y figure jamais. */
export function creditSales(sales: SaleView[], cash: CashEntry[]): CreditSale[] {
  const out: CreditSale[] = [];
  for (const s of sales) {
    if (!s.credit) continue;
    const paid = paymentsOf(s.no, cash), refunded = refundsOf(s.no, cash);
    const kept = s.total - s.returnedAmount;
    out.push({ no: s.no, date: s.date, client_id: s.credit, total: s.total, returned: s.returnedAmount, kept, paid, refunded, balance: Math.max(0, kept - (paid - refunded)), state: s.state });
  }
  return out;
}

export interface ClientDebt { client_id: string; name: string; known: boolean; owed: number; open: number; oldest: string; sales: CreditSale[] }
/** Ce que chaque client doit (les clients qui ne doivent plus rien n'y sont pas), le plus gros solde d'abord ; une fiche client supprimée garde sa dette (nom « — »). */
export function clientDebts(credits: CreditSale[], clients: Pick<Client, 'id' | 'name'>[], unknownName = '—'): ClientDebt[] {
  const names = new Map(clients.map(c => [c.id, c.name]));
  const by = new Map<string, ClientDebt>();
  for (const c of credits) {
    if (c.balance <= 0) continue;
    const d = by.get(c.client_id) ?? { client_id: c.client_id, name: names.get(c.client_id) ?? unknownName, known: names.has(c.client_id), owed: 0, open: 0, oldest: c.date, sales: [] };
    d.owed += c.balance; d.open += 1; if (c.date < d.oldest) d.oldest = c.date; d.sales.push(c);
    by.set(c.client_id, d);
  }
  for (const d of by.values()) d.sales.sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no)); // les plus anciennes d'abord
  return [...by.values()].sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
}

/** Total de ce qui reste à encaisser (toutes les ventes à crédit). */
export const creditOutstanding = (credits: CreditSale[]): number => credits.reduce((t, c) => t + c.balance, 0);

export type PaymentError = 'amount' | 'over' | 'ref' | 'method' | 'settled';
export type PaymentResult = { ok: true; cash: CashDraft; balanceAfter: number } | { ok: false; error: PaymentError };
const METHODS: PayMethod[] = ['cash', 'mobile', 'card'];

/** Paiement (total ou partiel) d'UNE vente à crédit : jamais plus que ce qui reste à payer, au moins 1 Ar. L'argent s'écrit dans « Ventes », lié à la vente par son numéro. */
export function buildPayment(i: { credit: CreditSale; amount: string | number; method?: PayMethod; ref?: string; date: string; clientName: string }): PaymentResult {
  const method = i.method ?? 'cash';
  if (!METHODS.includes(method)) return { ok: false, error: 'method' };
  if (i.credit.balance <= 0) return { ok: false, error: 'settled' };
  const amount = parseAmount(i.amount);
  if (!Number.isFinite(amount) || amount < 1 || !Number.isInteger(amount) || amount > MAX_AMOUNT) return { ok: false, error: 'amount' };
  if (amount > i.credit.balance) return { ok: false, error: 'over' };
  const ref = cleanRef(i.ref);
  if (ref === null) return { ok: false, error: 'ref' };
  const stored = PAY_STORED[method];
  const note = `Paiement ${i.credit.no}${method !== 'cash' ? ` · ${stored}` : ''}${ref ? ` · réf ${ref.slice(0, PAY_REF_MAX)}` : ''}`;
  return { ok: true, balanceAfter: i.credit.balance - amount, cash: { kind: 'in', category: SALES_CATEGORY, amount, date: i.date, note, client_name: i.clientName.slice(0, 80), ...(method !== 'cash' ? { payment_method: stored } : {}) } };
}

export type ClientPaymentResult = { ok: true; payments: { no: string; cash: CashDraft }[]; balanceAfter: number } | { ok: false; error: PaymentError };
/** Un montant versé par un client, réparti sur ses ventes ouvertes, les plus anciennes d'abord (une ligne d'argent par vente touchée). Refus si le montant dépasse tout ce que le client doit. */
export function buildClientPayment(i: { debt: ClientDebt; amount: string | number; method?: PayMethod; ref?: string; date: string }): ClientPaymentResult {
  const amount = parseAmount(i.amount);
  if (!Number.isFinite(amount) || amount < 1 || !Number.isInteger(amount) || amount > MAX_AMOUNT) return { ok: false, error: 'amount' };
  if (amount > i.debt.owed) return { ok: false, error: 'over' };
  let left = amount;
  const payments: { no: string; cash: CashDraft }[] = [];
  for (const c of i.debt.sales) {
    if (left <= 0) break;
    const part = Math.min(left, c.balance);
    const r = buildPayment({ credit: c, amount: part, ...(i.method ? { method: i.method } : {}), ...(i.ref !== undefined ? { ref: i.ref } : {}), date: i.date, clientName: i.debt.name });
    if (!r.ok) return { ok: false, error: r.error };
    payments.push({ no: c.no, cash: r.cash }); left -= part;
  }
  return { ok: true, payments, balanceAfter: i.debt.owed - amount };
}

/** Ventes faites à crédit un jour donné (pour la clôture : ce n'est pas de l'argent entré). */
export function creditSoldOn(sales: SaleView[], date: string): { count: number; total: number } {
  let count = 0, total = 0;
  for (const s of sales) if (s.credit && s.date === date) { count += 1; total += s.total; }
  return { count, total };
}
