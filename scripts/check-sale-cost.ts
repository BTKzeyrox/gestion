// Coût du jour sur chaque vente : le bénéfice ne change pas quand le prix d'achat change plus tard. Lancer : npm run check:sale-cost
import type { Product, StockMove } from '../src/types';
import { buildSale, listSales } from '../src/utils/pos';
import { soldProducts, marginSummary } from '../src/utils/posStats';
import { checkMoveDraft } from '../src/utils/stock';
let ok = 0, bad = 0;
const t = (c: boolean, m: string) => { if (c) ok++; else { bad++; console.error('KO', m); } };
const P = (buy: number): Product => ({ id: 'a', name: 'Assiette', category: '', unit: 'unité', buy_price_ar: buy, sell_price_ar: 2000, alert_threshold: 0 });
const day = '2026-12-09';
const qty = new Map([['a', 100]]);
const b = buildSale({ cart: [{ product_id: 'a', qty: 3 }], products: [P(1000)], qty, date: day, no: 'V-20261209-001', received: 10000 });
t(b.ok, 'vente construite');
if (b.ok) {
  t(b.moves[0].cost_ar === 1000, 'la sortie garde le coût du jour (1000)');
  const c = checkMoveDraft(b.moves[0]);
  t(c.ok && c.clean.cost_ar === 1000, 'le coût passe la vérification du mouvement');
  const mv: StockMove[] = b.moves.map((m, i) => ({ id: 'm' + i, ...(c.ok ? c.clean : {}) } as StockMove));
  const sales = listSales(mv);
  t(sales[0].lines[0].cost === 1000, 'la ligne de vente porte le coût 1000');
  // le prix d'achat passe à 1500 après la vente : le bénéfice de CETTE vente ne bouge pas
  const s1 = soldProducts(sales, [P(1500)], day, day);
  t(s1[0].cost === 3000 && s1[0].margin === 3000, 'prix d\'achat change plus tard : coût 3000 et marge 3000 inchangés');
  // retour d'une pièce : coût et argent baissent d'une pièce au coût du jour
  const ret: StockMove = { id: 'r1', product_id: 'a', type: 'in', qty: 1, date: day, note: 'Retour V-20261209-001 · prix 2000' } as StockMove;
  const s2 = soldProducts(listSales([...mv, ret]), [P(1500)], day, day);
  t(s2[0].qty === 2 && s2[0].cost === 2000 && s2[0].margin === 2000, 'après un retour d\'1 pièce : coût 2000, marge 2000');
  // vente ancienne (sans coût gardé) : on garde l'ancien comportement (prix d'achat actuel)
  const old: StockMove[] = [{ id: 'o1', product_id: 'a', type: 'out', qty: 2, date: day, note: 'Vente V-20261209-002 · prix 2000' } as StockMove];
  const s3 = soldProducts(listSales(old), [P(1500)], day, day);
  t(s3[0].cost === 3000, 'vente ancienne : prix d\'achat actuel (1500 × 2)');
  const s4 = soldProducts(listSales(old), [P(0)], day, day);
  t(s4[0].cost === null && marginSummary(s4).withoutCost === 1, 'ancienne vente sans aucun prix : coût inconnu (pas deviné)');
  // mélange : une vente avec coût + une ancienne, même produit
  const s5 = soldProducts(listSales([...mv, ...old]), [P(1500)], day, day);
  t(s5[0].cost === 3000 + 3000, 'deux ventes du même produit : 3×1000 + 2×1500');
}
t(!buildSale({ cart: [{ product_id: 'a', qty: 1 }], products: [P(0)], qty, date: day, no: 'V-20261209-003', received: 10000 }).ok || ((buildSale({ cart: [{ product_id: 'a', qty: 1 }], products: [P(0)], qty, date: day, no: 'V-20261209-003', received: 10000 }) as any).moves?.[0]?.cost_ar === undefined), 'sans prix d\'achat : pas de coût écrit');
t(!checkMoveDraft({ product_id: 'a', type: 'in', qty: 1, date: day, cost_ar: 500 } as any).ok || (checkMoveDraft({ product_id: 'a', type: 'in', qty: 1, date: day, cost_ar: 500 } as any) as any).clean.cost_ar === undefined, 'une entrée ne porte pas de coût de vente');
console.log(`${ok} OK, ${bad} KO`); if (bad) process.exit(1);
