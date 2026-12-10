// Prix payé article par article : assiette 3000 → 2500, fourchette 2000 → 1500, cup 10000 → 9000, le reste au prix normal. Lancer : npm run check:sale-lines
import type { Product, StockMove } from '../src/types';
import { buildReturn, buildSale, isItemSale, listSales, parseSaleNote } from '../src/utils/pos';
import { soldProducts, upGain } from '../src/utils/posStats';
import { computeDiscount } from '../src/utils/posDiscount';
import { refundValue } from '../src/utils/posSellerReturn';
import { sellerSaleBody } from '../src/utils/posSeller';
import { makePending, pendingBody } from '../src/utils/posSellerOffline';
let ok = 0, bad = 0;
const t = (c: boolean, m: string) => { if (c) ok++; else { bad++; console.error('KO', m); } };
const P = (id: string, name: string, sell: number): Product => ({ id, name, category: '', unit: 'unité', buy_price_ar: Math.round(sell / 2), sell_price_ar: sell, alert_threshold: 0 });
const prods = [P('a', 'Assiette', 3000), P('f', 'Fourchette', 2000), P('c', 'Cup', 10000), P('x', 'Verre', 1000)];
const day = '2026-12-10', no = 'V-20261210-001';
const qty = new Map(prods.map(p => [p.id, 100]));
const cart = [{ product_id: 'a', qty: 1 }, { product_id: 'f', qty: 1 }, { product_id: 'c', qty: 1 }, { product_id: 'x', qty: 2 }];
const paid = { a: 2500, f: 1500, c: 9000 }; // le verre ne baisse pas
const b = buildSale({ cart, products: prods, qty, date: day, no, received: 15000, paid });
t(b.ok, 'vente à prix par article construite');
if (b.ok) {
  t(b.gross === 17000 && b.total === 15000 && b.discount === 2000, 'catalogue 17000, payé 15000, remise 2000');
  const m = (id: string) => b.moves.find(x => x.product_id === id)!;
  t(m('a').note === 'Vente V-20261210-001 · prix 3000 · payé 2500 · remise 2000', 'note assiette : prix · payé · remise');
  t(m('x').note === 'Vente V-20261210-001 · prix 1000 · payé 1000 · remise 2000', 'note du verre (non baissé) : payé = prix normal');
  t(b.cash.amount === 15000, "l'argent encaissé = 15000");
  const n = parseSaleNote(m('a').note)!;
  t(n.price === 3000 && n.paid === 2500 && n.discount === 2000, 'la note se relit (prix, payé, remise)');
  const mv: StockMove[] = b.moves.map((x, i) => ({ id: 'm' + i, ...x } as StockMove));
  const s = listSales(mv)[0];
  t(isItemSale(s.lines) && s.gross === 17000 && s.total === 15000 && s.discount === 2000, 'la vente relue : catalogue, payé, remise justes');
  t(s.lines.find(l => l.product_id === 'a')!.paid === 2500 && s.lines.find(l => l.product_id === 'x')!.paid === 1000, 'chaque ligne garde son prix payé');
  // retour d'une assiette : rendu EXACT 2500 (au prorata ce serait 2559)
  const r1 = buildReturn({ sale: s, picks: [{ product_id: 'a', qty: 1 }], date: day, kind: 'return' });
  t(r1.ok && r1.amount === 2500, 'retour assiette : 2500 exact');
  const r2 = buildReturn({ sale: s, picks: [{ product_id: 'x', qty: 1 }], date: day, kind: 'return' });
  t(r2.ok && r2.amount === 1000, 'retour d\'un verre (1 sur 2) : 1000');
  if (r1.ok) {
    const mv2: StockMove[] = [...mv, ...r1.moves.map((x, i) => ({ id: 'r' + i, ...x } as StockMove))];
    const s2 = listSales(mv2)[0];
    t(s2.returnedAmount === 2500 && s2.state === 'partial', 'après le retour : rendu 2500, vente partielle');
    const c = buildReturn({ sale: s2, picks: [], date: day, kind: 'cancel' });
    t(c.ok && c.amount === 15000 - 2500, "annuler le reste : on rend exactement le reste du payé (12500), total rendu = 15000");
  }
  // statistiques par produit : l'argent de chaque article est exact
  const sp = soldProducts(listSales(mv), prods, day, day);
  t(sp.find(x => x.product.id === 'a')!.amount === 2500 && sp.find(x => x.product.id === 'c')!.amount === 9000 && sp.find(x => x.product.id === 'x')!.amount === 2000, 'rapport par produit : assiette 2500, cup 9000, verres 2000');
}
// refus
t(!buildSale({ cart, products: prods, qty, date: day, no, received: 20000, paid: { a: 3500 } }).ok, 'prix payé plus haut que le catalogue : refusé');
t(!buildSale({ cart, products: prods, qty, date: day, no, received: 20000, paid: { a: 0 } }).ok, 'prix payé à 0 : refusé');
t(!buildSale({ cart, products: prods, qty, date: day, no, received: 20000, paid: { a: 2500.5 } }).ok, 'prix payé avec virgule : refusé');
t(!buildSale({ cart, products: prods, qty, date: day, no, received: 20000, paid: { a: 2500 }, discount: 100 }).ok, 'prix par article + remise globale : refusé');
t(!buildSale({ cart, products: prods, qty, date: day, no, received: 20000, paid, discountCap: 1000 }).ok, 'baisse au-dessus du plafond : refusé');
// sans prix par article : comme avant
const old = buildSale({ cart, products: prods, qty, date: day, no, received: 20000, discount: 1000 });
t(old.ok && old.moves[0].note === 'Vente V-20261210-001 · prix 3000 · remise 1000', 'remise globale seule : note comme avant (pas de « payé »)');
// remise (computeDiscount) : le prix par article passe le plafond du réglage, sans arrondi à 50
const dr = computeDiscount(17000, { kind: 'ar', value: '2000', paid }, { enabled: true, maxPct: 30, round50: true });
t(dr.ok && dr.discount === 2000 && dr.rounding === 0, 'prix par article : remise 2000, pas d\'arrondi en plus');
t(!computeDiscount(17000, { kind: 'ar', value: '2000', paid }, { enabled: true, maxPct: 10, round50: false }).ok, 'plafond 10 % dépassé : refusé');
// côté vendeur : la demande au serveur ne contient JAMAIS de total ni de remise, seulement les prix payés
const sb = sellerSaleBody('id1', cart, prods, 16000, undefined, 2000, paid);
t(sb.ok && sb.total === 15000 && sb.change === 1000 && !('discount' in sb.body) && sb.body.lines.find(l => l.product_id === 'a')?.paid === 2500 && sb.body.lines.find(l => l.product_id === 'x')?.paid === undefined, 'corps vendeur : lignes avec « paid », aucune remise, aucun total');
t(!sellerSaleBody('id1', cart, prods, 16000, undefined, 100, paid).ok, 'vendeur : remise annoncée différente des prix payés : refusée');
t(!sellerSaleBody('id1', cart, prods, 16000, undefined, 2500, { a: 99999 }).ok, 'vendeur : prix payé au-dessus du catalogue : refusé');
const pend = makePending('id1', cart, prods, 16000, '2026-12-10T08:00:00.000Z', 2000, paid);
t(pend.ok && pend.sale.total === 15000 && pend.sale.lines.find(l => l.product_id === 'a')?.paid === 2500, 'vente gardée sans réseau : prix payés gardés');
if (pend.ok) { const pb = pendingBody(pend.sale); t(!('discount' in pb) && pb.lines.find(l => l.product_id === 'c')?.paid === 9000, 'renvoi : lignes avec « paid », pas de remise en plus'); }
// retour côté vendeur : prix payé exact
t(refundValue({ total: 15000, discount: 2000, lines: [{ product_id: 'a', name: 'A', qty: 1, price: 3000, paid: 2500, returned: 0 }, { product_id: 'x', name: 'X', qty: 2, price: 1000, paid: 1000, returned: 0 }] } as never, [{ product_id: 'a', qty: 1 }]) === 2500, 'retour vendeur : 2500 exact');

// ---- prix plus haut que le prix normal (réglage « Prix plus haut que le prix normal », hausse maximale en %) ----
const up1 = buildSale({ cart: [{ product_id: 'a', qty: 1 }], products: prods, qty, date: day, no, received: 6000, paid: { a: 4000 }, maxUpPct: 50 });
t(up1.ok && up1.gross === 3000 && up1.total === 4000 && up1.discount === 0, 'assiette 3000 vendue 4000 : total 4000, aucune remise');
t(up1.ok && up1.cash.amount === 4000 && up1.moves[0].note === 'Vente V-20261210-001 · prix 3000 · payé 4000', 'la caisse reçoit 4000 ; la note dit « prix 3000 · payé 4000 »');
t(!buildSale({ cart: [{ product_id: 'a', qty: 1 }], products: prods, qty, date: day, no, received: 6000, paid: { a: 4000 } }).ok, 'réglage éteint (pas de hausse maximale) : prix plus haut refusé');
t(!buildSale({ cart: [{ product_id: 'a', qty: 1 }], products: prods, qty, date: day, no, received: 6000, paid: { a: 4501 }, maxUpPct: 50 }).ok, 'au-dessus de la hausse maximale (4501 > 4500) : refusé');
t(buildSale({ cart: [{ product_id: 'a', qty: 1 }], products: prods, qty, date: day, no, received: 6000, paid: { a: 4500 }, maxUpPct: 50 }).ok, 'pile à la hausse maximale (4500) : accepté');
const mix = buildSale({ cart, products: prods, qty, date: day, no, received: 20000, paid: { a: 2500, c: 11000 }, maxUpPct: 50, discountCap: 5000 });
t(mix.ok && mix.gross === 17000 && mix.discount === 500 && mix.total === 17500, 'une baisse (−500) et une hausse (+1000) : total 17500, remise 500');
if (mix.ok) {
  const mvm: StockMove[] = mix.moves.map((x, i) => ({ id: 'u' + i, ...x } as StockMove));
  const sm = listSales(mvm)[0];
  t(sm.total === 17500 && sm.gross === 17000 && isItemSale(sm.lines), 'la vente relue : total 17500 (catalogue 17000)');
  const rc = buildReturn({ sale: sm, picks: [{ product_id: 'c', qty: 1 }], date: day, kind: 'return' });
  t(rc.ok && rc.amount === 11000, 'retour de la cup vendue 11000 : on rend 11000');
  t(upGain(listSales(mvm), day, day) === 1000, 'Gain des hausses : +1000 (la cup vendue 11000 au lieu de 10000)');
  const spm = soldProducts(listSales(mvm), prods, day, day);
  t(spm.find(x => x.product.id === 'c')!.amount === 11000 && spm.find(x => x.product.id === 'c')!.margin === 11000 - 5000, 'rapport : la cup rapporte 11000 et le bénéfice est 11000 − 5000 = 6000');
}
// vendeur : corps du serveur avec hausse
const sbu = sellerSaleBody('id2', [{ product_id: 'a', qty: 1 }], prods, 5000, undefined, 0, { a: 4000 }, 50);
t(sbu.ok && sbu.total === 4000 && sbu.change === 1000 && sbu.body.lines[0].paid === 4000 && !('discount' in sbu.body), 'corps vendeur avec hausse : paid 4000, aucun total envoyé, aucune remise');
t(!sellerSaleBody('id2', [{ product_id: 'a', qty: 1 }], prods, 5000, undefined, 0, { a: 4000 }).ok, 'vendeur : hausse sans réglage : refusée');
// PaySheet : hausse
t(computeDiscount(3000, { kind: 'ar', value: '', paid: { a: 4000 }, up: 1000 }, { enabled: false, maxPct: 20, round50: true }).ok, 'computeDiscount : une hausse seule (remises éteintes, arrondi allumé) ne crée ni remise ni arrondi');
t(computeDiscount(3000, { kind: 'ar', value: '2500', paid: { a: 500 } }, { enabled: true, maxPct: 100, round50: false }).ok && !computeDiscount(3000, { kind: 'ar', value: '2500', paid: { a: 500 } }, { enabled: true, maxPct: 20, round50: false }).ok, '« sans limite » : baisser de 3000 à 500 passe avec 100 %, refusé avec 20 %');
console.log(`${ok} OK, ${bad} KO`);
process.exit(bad ? 1 : 0);
