// Caisse C5 : graphiques de ventes. Les totaux des graphiques = les écritures de la caisse (ventes par jour, produits, marge). Lancer : npm run check:pos-stats
import { readFileSync } from 'node:fs';
import type { CashEntry, Product, StockMove } from '../src/types';
import { buildReturn, buildSale, dayClosing, listSales, nextSaleNumber, SALES_CATEGORY, RETURN_CATEGORY } from '../src/utils/pos';
import { lossSummary, marginSummary, productResults, profitSummary, salesPerDay, soldAmount, soldProducts, storageTotals, sumDays, topMargin, topSold, unsoldProducts } from '../src/utils/posStats';
import { ALL_SPACES, inSpace, stockRows, stockSellValue, stockValue, withoutBuyPrice } from '../src/utils/stock';

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));

const P = (id: string, name: string, buy: number, sell: number, unit = 'unité'): Product => ({ id, name, category: '', unit, buy_price_ar: buy, sell_price_ar: sell, alert_threshold: 0 });
const products = [P('a', 'Riz', 1800, 2500, 'kg'), P('b', 'Huile', 4000, 5200, 'litre'), P('c', 'Savon', 0, 900), P('d', 'Sel', 500, 800), P('e', 'Sucre', 2000, 2600, 'kg')];
let seq = 0;
const moves: StockMove[] = [];
const cash: CashEntry[] = [];
// stock de départ : 100 de chaque (entrées du 01/11)
for (const p of products) moves.push({ id: `m${++seq}`, product_id: p.id, type: 'in', qty: 100, date: '2026-11-01', note: 'départ' } as StockMove);
const stock = () => { const q = new Map<string, number>(); for (const p of products) q.set(p.id, 0); for (const m of moves) q.set(m.product_id, (q.get(m.product_id) || 0) + (m.type === 'in' ? m.qty : m.type === 'out' ? -m.qty : m.qty)); return q; };
const addSale = (date: string, cart: { product_id: string; qty: number }[]): string => {
  const no = nextSaleNumber(date, moves, cash);
  const r = buildSale({ cart, products, qty: stock(), date, no, received: 10_000_000 });
  if (!r.ok) throw new Error('vente refusée : ' + r.error);
  for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'in', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry);
  return no;
};
const addReturn = (no: string, date: string, kind: 'return' | 'cancel', picks: { product_id: string; qty: number }[] = []) => {
  const sale = listSales(moves).find(s => s.no === no)!;
  const r = buildReturn({ sale, picks, date, kind });
  if (!r.ok) throw new Error('retour refusé : ' + r.error);
  for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'out', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry);
};

// ---------- Un petit magasin, sur 6 jours ----------
const v1 = addSale('2026-11-24', [{ product_id: 'a', qty: 2.5 }, { product_id: 'b', qty: 1 }]);   // 6250 + 5200
const v2 = addSale('2026-11-25', [{ product_id: 'a', qty: 4 }, { product_id: 'c', qty: 3 }]);      // 10000 + 2700
const v3 = addSale('2026-11-26', [{ product_id: 'd', qty: 10 }]);                                    // 8000
addReturn(v2, '2026-11-26', 'return', [{ product_id: 'a', qty: 1 }]);                               // rend 2500, un autre jour
const v4 = addSale('2026-11-28', [{ product_id: 'b', qty: 2 }, { product_id: 'a', qty: 1 }]);     // 10400 + 2500
addReturn(v4, '2026-11-28', 'cancel');                                                               // annulée : rend 12900
const v5 = addSale('2026-11-29', [{ product_id: 'a', qty: 3 }]);                                    // 7500
void v1; void v3; void v5;
const sales = listSales(moves);

// 1) ventes par jour = clôture du jour
const days7 = salesPerDay(cash, '2026-11-29', 7);
eq(days7.map(d => d.date), ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'], '7 jours, du plus ancien au plus récent, se terminant à aujourd\'hui');
eq(days7.map(d => d.net), [0, 11450, 12700, 8000 - 2500, 0, 0, 7500], 'net par jour : ventes moins argent rendu (le retour compte le jour où l\'argent est rendu)');
ok(days7.every(d => JSON.stringify(d) === JSON.stringify(dayClosing(cash, d.date))), 'chaque jour est exactement la clôture du jour de la Caisse');
eq(salesPerDay(cash, '2026-11-29', 30).length, 30, '30 jours');
eq(salesPerDay(cash, '2026-11-29', 0).length, 1, 'au moins 1 jour');
eq(salesPerDay(cash, '2026-11-29', 9999).length, 120, 'jamais plus de 120 jours');
const week = sumDays(days7);
eq(week, { sales: 5, total: 11450 + 12700 + 8000 + 12900 + 7500, returns: 2500 + 12900, net: 11450 + 12700 + 5500 + 0 + 7500 }, 'total de la semaine : 5 ventes, argent reçu, argent rendu, net');

// 2) les totaux des graphiques = les écritures de la caisse
const cashNet = (s: string, e: string) => cash.filter(c => c.date >= s && c.date <= e).reduce((t, c) => t + (c.category === SALES_CATEGORY && c.kind === 'in' ? c.amount_ar : c.category === RETURN_CATEGORY && c.kind === 'out' ? -c.amount_ar : 0), 0);
eq(week.net, cashNet('2026-11-23', '2026-11-29'), 'ventes par jour : le total de la semaine = l\'argent de la caisse (entrées « Ventes » − sorties « Retour client »)');
eq(soldAmount(sales, '2026-11-01', '2026-11-30'), cashNet('2026-11-01', '2026-11-30'), 'par produit : l\'argent net vendu = l\'argent de la caisse sur le mois');
const rowsAll = soldProducts(sales, products, '2026-11-01', '2026-11-30');
eq(rowsAll.reduce((t, r) => t + r.amount, 0), cashNet('2026-11-01', '2026-11-30'), 'la somme des produits vendus = l\'argent de la caisse');

// 3) produits les plus vendus
const rice = rowsAll.find(r => r.product.id === 'a')!;
eq([rice.qty, rice.amount], [2.5 + 3 + 3, 6250 + 7500 + 7500], 'riz : quantité et argent nets (le kilo rendu et la vente annulée sont déduits)');
eq(topSold(rowsAll).map(r => r.product.id), ['a', 'd', 'b', 'c'], 'classement par argent : riz, sel, huile, savon (le sucre n\'a rien vendu)');
ok(!rowsAll.some(r => r.product.id === 'e'), 'un produit sans vente n\'est pas dans les vendus');
eq(soldProducts(sales, products, '2026-11-26', '2026-11-26').map(r => r.product.id), ['d'], 'une période courte ne garde que les ventes de ces jours');
eq(soldProducts(sales, products, '2026-12-01', '2026-12-31'), [], 'période sans vente : rien');
eq(soldProducts(sales, products.filter(p => p.id !== 'a'), '2026-11-01', '2026-11-30').some(r => r.product.id === 'a'), false, 'un produit hors du stockage choisi n\'est pas compté');

// 4) produits qui ne se vendent pas
const rows = stockRows(products, moves);
eq(unsoldProducts(rows, rowsAll).map(r => r.product.id), ['e'], 'qui ne se vend pas : le sucre (en stock, aucune vente)');
eq(unsoldProducts(rows, soldProducts(sales, products, '2026-11-29', '2026-11-29')).map(r => r.product.id), ['e', 'b', 'd', 'c'].sort((x, y) => (rows.find(r => r.product.id === y)!.value - rows.find(r => r.product.id === x)!.value) || x.localeCompare(y)).filter(id => id !== 'a'), 'sur une seule journée : tout ce qui n\'a pas été vendu ce jour-là, les plus chers en stock d\'abord');
ok(unsoldProducts(rows.map(r => ({ ...r, qty: 0 })), rowsAll).length === 0, 'sans stock, un produit n\'est pas « qui ne se vend pas »');

// 5) marge
const m = marginSummary(rowsAll);
const costA = Math.round(8.5 * 1800), costB = Math.round(1 * 4000), costD = Math.round(10 * 500);
eq([m.amount, m.cost, m.margin], [21250 + 5200 + 8000, costA + costB + costD, (21250 + 5200 + 8000) - (costA + costB + costD)], 'marge = vente − achat sur les produits qui ont un prix d\'achat');
eq([m.withoutCost, m.withoutCostAmount], [1, 2700], 'le savon (sans prix d\'achat) est compté à part, jamais dans la marge');
eq(m.pct, Math.round(((34450 - (costA + costB + costD)) / 34450) * 1000) / 10, 'pourcentage de marge (une décimale), calculé sans le savon');
eq(topMargin(rowsAll).map(r => r.product.id), ['a', 'd', 'b'], 'meilleures marges : sans le produit sans prix d\'achat');
eq(marginSummary([]), { amount: 0, cost: 0, margin: 0, pct: null, withoutCost: 0, withoutCostAmount: 0 }, 'aucune vente : zéros, pas de pourcentage inventé');

// 6) tirage au hasard : 300 magasins, les totaux restent égaux à l'argent de la caisse
{
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let bad = 0;
  for (let run = 0; run < 300; run++) {
    moves.length = 0; cash.length = 0;
    for (const p of products) moves.push({ id: `r${p.id}${run}`, product_id: p.id, type: 'in', qty: 1000, date: '2026-10-01', note: 'départ' } as StockMove);
    const nos: string[] = [];
    const nSales = 1 + Math.floor(rnd() * 8);
    for (let i = 0; i < nSales; i++) {
      const day = 1 + Math.floor(rnd() * 20);
      const date = `2026-11-${String(day).padStart(2, '0')}`;
      const lines = products.filter(() => rnd() < 0.5).map(p => ({ product_id: p.id, qty: ['kg', 'litre'].includes(p.unit) ? Math.round((0.5 + rnd() * 5) * 2) / 2 : 1 + Math.floor(rnd() * 6) }));
      if (!lines.length) continue;
      try { nos.push(addSale(date, lines)); } catch { /* vente refusée : on passe */ }
    }
    for (const no of nos) {
      if (rnd() < 0.5) continue;
      const sale = listSales(moves).find(s => s.no === no)!;
      const day = Math.min(28, Number(sale.date.slice(8)) + Math.floor(rnd() * 5));
      const date = `2026-11-${String(day).padStart(2, '0')}`;
      try {
        if (rnd() < 0.3) addReturn(no, date, 'cancel');
        else { const l = sale.lines[Math.floor(rnd() * sale.lines.length)]; const q = Math.min(l.remaining, ['kg', 'litre'].includes(products.find(p => p.id === l.product_id)!.unit) ? 0.5 : 1); if (q > 0) addReturn(no, date, 'return', [{ product_id: l.product_id, qty: q }]); }
      } catch { /* retour refusé : on passe */ }
    }
    const s = listSales(moves);
    const a = cashNet('2026-11-01', '2026-11-30');
    const days = sumDays(salesPerDay(cash, '2026-11-30', 30)).net;
    const prod = soldProducts(s, products, '2026-11-01', '2026-11-30').reduce((t, r) => t + r.amount, 0);
    if (a !== days || a !== prod || a !== soldAmount(s, '2026-11-01', '2026-11-30')) bad++;
  }
  ok(bad === 0, `300 magasins tirés au hasard : ventes par jour = produits vendus = argent de la caisse (${bad} différence(s))`);
}

// 6b) Tous les stockages : pertes, bénéfice net, résultat par produit, valeur par stockage
{
  const mk = (id: string, buy: number, sell: number, storage: string): Product => ({ id, name: id.toUpperCase(), category: '', unit: 'unité', buy_price_ar: buy, sell_price_ar: sell, alert_threshold: 0, photo_url: '', storage_id: storage } as Product);
  const pa = mk('a', 100, 150, 'main'), pb = mk('b', 200, 300, 's2'), pc = mk('c', 0, 50, 's2');
  const mv = (id: string, product_id: string, type: 'in' | 'out' | 'adjust', qty: number, date: string, extra: Partial<StockMove> = {}): StockMove => ({ id, product_id, type, qty, date, note: '', ...extra } as StockMove);
  const moves: StockMove[] = [
    mv('1', 'a', 'in', 100, '2026-11-01'), mv('2', 'b', 'in', 50, '2026-11-01'), mv('3', 'c', 'in', 10, '2026-11-01'),
    mv('4', 'a', 'out', 3, '2026-11-05', { note: 'casse' }),                  // perte : sortie qui n'est pas une vente
    mv('5', 'b', 'adjust', -2, '2026-11-06', { reason: 'inventory' }),         // perte : ajustement négatif
    mv('6', 'b', 'adjust', 5, '2026-11-06'),                                    // ajustement positif : pas une perte
    mv('7', 'a', 'out', 4, '2026-11-07', { work_post_id: 'w1' }),               // sortie de travail : pas une perte
    mv('8', 'c', 'out', 1, '2026-11-08', { note: 'perdu' }),                    // perte d'un produit sans prix d'achat
    mv('9', 'a', 'out', 2, '2026-12-20', { note: 'hors période' }),
  ];
  const products3 = [pa, pb, pc];
  const loss = lossSummary(moves, products3, '2026-11-01', '2026-11-30');
  ok(loss.cost === 3 * 100 + 2 * 200 && loss.rows.length === 3 && loss.withoutCost === 1, 'pertes : casse + ajustement négatif au prix d\'achat ; le travail, l\'ajustement positif et l\'autre période ne comptent pas ; sans prix d\'achat = à part');
  const empty = lossSummary(moves, products3, '2027-01-01', '2027-01-31');
  ok(empty.cost === 0 && empty.rows.length === 0, 'pertes : période sans perte = 0');
  const ms = marginSummary([{ product: pa, qty: 10, amount: 1500, cost: 1000, margin: 500 }, { product: pc, qty: 2, amount: 100, cost: null, margin: null }]);
  const pr = profitSummary(ms, loss);
  ok(pr.margin === 500 && pr.loss === 700 && pr.net === -200 && pr.withoutCost === 2, 'bénéfice net = marge − pertes (ici une perte nette), produits sans prix d\'achat comptés à part');
  const res = productResults([{ product: pa, qty: 10, amount: 1500, cost: 1000, margin: 500 }], loss, stockRows(products3, moves));
  const ra = res.find(x => x.product.id === 'a')!, rb = res.find(x => x.product.id === 'b')!, rc = res.find(x => x.product.id === 'c')!;
  ok(ra.net === 200 && ra.lossCost === 300 && rb.net === -400 && rc.net === null, 'résultat par produit : net = marge − pertes ; perte seule = net négatif ; sans prix d\'achat = pas de net');
  ok(res[res.length - 1].product.id === 'c' && res[0].product.id === 'a', 'résultat par produit : meilleurs d\'abord, sans net à la fin');
  const spaces = [{ id: 'main', name: 'Stockage 1' }, { id: 's2', name: 'Stockage 2' }];
  const tot = storageTotals(products3, moves, spaces);
  const sumBuy = tot.reduce((t, x) => t + x.buyValue, 0), allRows = stockRows(products3, moves);
  ok(tot.length === 2 && tot[0].products === 1 && tot[1].products === 2 && sumBuy === allRows.reduce((t, r) => t + r.value, 0), 'valeur par stockage : la somme des stockages = la valeur de tous les produits (aucun compté deux fois)');
  ok(tot[1].sellValue === Math.round(53 * 300 + 9 * 50) && tot[1].buyValue === 53 * 200, 'valeur par stockage : au prix d\'achat et au prix de vente de chaque produit');
  const r3 = stockRows(products3, moves);
  ok(stockSellValue(r3) === tot.reduce((t, x) => t + x.sellValue, 0) && stockSellValue(r3) > 0, 'valeur de vente : quantité × prix de vente, la même que « Par stockage »');
  const noBuyRows = stockRows([mk('x', 0, 500, 'main'), mk('y', 0, 100, 'main')], [mv('m1', 'x', 'in', 4, '2026-11-01'), mv('m2', 'y', 'in', 3, '2026-11-01')]);
  ok(stockValue(noBuyRows) === 0 && stockSellValue(noBuyRows) === 4 * 500 + 3 * 100 && withoutBuyPrice(noBuyRows) === 2, 'sans prix d\'achat : valeur d\'achat 0, mais valeur de vente comptée et produits signalés');
  ok(withoutBuyPrice(stockRows([mk('z', 0, 100, 'main')], [])) === 0, 'sans prix d\'achat : un produit sans stock n\'est pas signalé');
  const only = inSpace(products3, moves, 's2'), every = inSpace(products3, moves, ALL_SPACES);
  ok(only.products.length === 2 && every.products.length === 3 && every.moves.length === moves.length, '« Tous les stockages » : tous les produits et leurs mouvements ; un stockage : seulement les siens');
}

// 7) l'écran : 4 cartes, derrière leur filtre, en lecture seule
const g = readFileSync('src/views/admin/graphs/GraphsStock.tsx', 'utf8');
for (const id of ['salesperday', 'topsold', 'unsold', 'salesmargin', 'storagevalue', 'profitloss', 'productresults']) ok(new RegExp(`show\\('${id}'\\) && \\(\\s*<GraphCard id="${id}"`).test(g), `carte « ${id} » : dans GraphsStock, derrière son filtre`);
ok(/salesPerDay\(db\.getCashNet\(\)/.test(g) && !/db\.getCash\(\)/.test(g) && /listSales\(db\.getStockMoves\(\)\)/.test(g), 'les cartes lisent la caisse qui compte (getCashNet, sans les paiements annulés) et les ventes reconstruites (rien de nouveau dans la base)');
ok(!/db\.(sellCart|returnSale|add|save|update|delete|remove)/.test(g), 'les cartes ne font que lire : aucune écriture');
ok(!/setInterval|setTimeout|Date\.now\(\)|fetch\(/.test(readFileSync('src/utils/posStats.ts', 'utf8')), 'règles pures : ni horloge cachée ni réseau');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
