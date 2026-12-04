// Caisse C9-crédit : vente à crédit liée à un client, HORS LIGNE. La dette se lit dans les écritures déjà synchronisées ; l'argent ne se perd jamais. Lancer : npm run check:pos-credit
import { readFileSync } from 'node:fs';
import type { CashEntry, Product, StockMove } from '../src/types';
import { buildReturn, buildSale, dayClosing, listSales, nextSaleNumber, parseSaleNote, RETURN_CATEGORY, SALES_CATEGORY } from '../src/utils/pos';
import { buildClientPayment, buildPayment, clientDebts, creditOutstanding, creditSales, creditSoldOn, paymentsOf, refundsOf } from '../src/utils/posCredit';
import { closingByMethod } from '../src/utils/posClosing';
import { closingText } from '../src/utils/posSales';
import { soldAmount, soldProducts } from '../src/utils/posStats';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));

// 1) notes
eq(parseSaleNote('Vente V-20261202-001 · prix 2500 · crédit cl-abc1'), { kind: 'sale', no: 'V-20261202-001', price: 2500, credit: 'cl-abc1' }, 'note de vente à crédit : le client est lu');
eq(parseSaleNote('Vente V-20261202-001 · prix 2500 · remise 300 · crédit cl-abc1'), { kind: 'sale', no: 'V-20261202-001', price: 2500, discount: 300, credit: 'cl-abc1' }, 'remise puis crédit : les deux sont lus');
eq(parseSaleNote('Vente V-20261202-001 · prix 2500'), { kind: 'sale', no: 'V-20261202-001', price: 2500 }, 'ancienne note : lue comme avant (aucun crédit)');
eq(parseSaleNote('Paiement V-20261202-001 · mobile money · réf TX1'), { kind: 'payment', no: 'V-20261202-001' }, 'note de paiement : numéro de la vente et sorte « payment »');

const P = (id: string, name: string, sell: number, unit = 'unité'): Product => ({ id, name, category: '', unit, buy_price_ar: 0, sell_price_ar: sell, alert_threshold: 0 });
const products = [P('a', 'Riz', 2500, 'kg'), P('b', 'Huile', 5200, 'litre'), P('c', 'Savon', 900)];
const moves: StockMove[] = []; const cash: CashEntry[] = []; let seq = 0;
const reset = () => { moves.length = 0; cash.length = 0; for (const p of products) moves.push({ id: `m${++seq}`, product_id: p.id, type: 'in', qty: 100000, date: '2026-10-01', note: 'départ' } as StockMove); };
const stock = () => { const q = new Map<string, number>(); for (const m of moves) q.set(m.product_id, (q.get(m.product_id) || 0) + (m.type === 'in' ? m.qty : -m.qty)); return q; };
const D = '2026-12-02';
const sell = (cart: { product_id: string; qty: number }[], opts: { received?: number; discount?: number; client?: string; date?: string } = {}) => {
  const date = opts.date ?? D; const no = nextSaleNumber(date, moves, cash);
  const r = buildSale({ cart, products, qty: stock(), date, no, received: opts.received ?? 0, ...(opts.discount ? { discount: opts.discount } : {}), ...(opts.client ? { credit: { client_id: opts.client } } : {}) });
  if (!r.ok) throw new Error('vente refusée ' + r.error);
  for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  if (!r.credit) cash.push({ id: `c${++seq}`, kind: 'in', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry);
  return r;
};
const pay = (no: string, amount: number, method: 'cash' | 'mobile' | 'card' = 'cash', date = D) => {
  const c = creditSales(listSales(moves), cash).find(x => x.no === no)!;
  const r = buildPayment({ credit: c, amount, method, date, clientName: 'Client' }); if (!r.ok) throw new Error('paiement refusé ' + r.error);
  cash.push({ id: `c${++seq}`, kind: 'in', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note, client_name: r.cash.client_name, ...(r.cash.payment_method ? { payment_method: r.cash.payment_method } : {}) } as unknown as CashEntry); return r;
};
const back = (no: string, kind: 'return' | 'cancel', picks: { product_id: string; qty: number }[] = [], date = D) => {
  const sale = listSales(moves).find(s => s.no === no)!;
  const r = buildReturn({ sale, picks, date, kind, ...(sale.credit ? { credit: { paid: paymentsOf(no, cash), refunded: refundsOf(no, cash) } } : {}) });
  if (!r.ok) throw new Error('retour refusé ' + r.error);
  for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  if (r.amount >= 1) cash.push({ id: `c${++seq}`, kind: 'out', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry);
  return r;
};

// 2) la vente à crédit
reset();
const cart = [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }]; // 10 200
const v1 = sell(cart, { client: 'cl-ravo', discount: 200 });
eq([v1.credit, v1.gross, v1.total, v1.change, v1.received], ['cl-ravo', 10200, 10000, 0, 0], 'vente à crédit : le client doit 10 000 (10 200 − remise 200), pas de monnaie, rien reçu');
ok(!cash.some(c => parseSaleNote(c.note)?.no === v1.no), 'AUCUNE ligne d\'argent n\'est écrite pour la vente à crédit');
ok(v1.moves.every(m => parseSaleNote(m.note)?.credit === 'cl-ravo' && parseSaleNote(m.note)?.discount === 200), 'chaque mouvement porte le client et la remise');
const view = listSales(moves).find(s => s.no === v1.no)!;
eq([view.credit, view.total, view.state], ['cl-ravo', 10000, 'ok'], 'la vente reconstruite retrouve le client');
ok(creditSales(listSales(moves), cash).length === 1 && creditSales(listSales(moves), cash)[0].balance === 10000, 'dette : 10 000');
for (const bad of ['', 'a b', 'cl/abc', '<x>', 'x'.repeat(81)]) { const r = buildSale({ cart, products, qty: stock(), date: D, no: 'V-20261202-900', received: 0, credit: { client_id: bad } }); ok(!r.ok && r.error === 'client', `identifiant de client refusé : « ${bad.slice(0, 12)} »`); }
const ns = buildSale({ cart, products, qty: new Map([['a', 0], ['b', 0]]), date: D, no: 'V-20261202-901', received: 0, credit: { client_id: 'cl-ravo' } });
ok(!ns.ok && ns.error === 'stock', 'le stock insuffisant refuse aussi une vente à crédit');
const plain = sell([{ product_id: 'c', qty: 1 }], { received: 900 });
ok(!creditSales(listSales(moves), cash).some(c => c.no === plain.no), 'une vente payée comptant n\'est jamais une dette');
eq(dayClosing(cash, D).total, 900, 'la clôture du jour ne compte que l\'argent entré (la vente à crédit n\'y est pas)');
eq(creditSoldOn(listSales(moves), D), { count: 1, total: 10000 }, 'ventes à crédit du jour : 1 vente, 10 000');

// 3) paiements
const c1 = () => creditSales(listSales(moves), cash).find(x => x.no === v1.no)!;
eq(buildPayment({ credit: c1(), amount: 0, date: D, clientName: 'R' }), { ok: false, error: 'amount' }, 'paiement de 0 : refusé');
eq(buildPayment({ credit: c1(), amount: 'abc', date: D, clientName: 'R' }), { ok: false, error: 'amount' }, 'paiement illisible : refusé');
eq(buildPayment({ credit: c1(), amount: 10001, date: D, clientName: 'R' }), { ok: false, error: 'over' }, 'paiement au-dessus de la dette : refusé');
eq(buildPayment({ credit: c1(), amount: 1000, ref: '<b>', date: D, clientName: 'R' }), { ok: false, error: 'ref' }, 'référence interdite : refusée');
eq(buildPayment({ credit: c1(), amount: 1000, method: 'virement' as any, date: D, clientName: 'R' }), { ok: false, error: 'method' }, 'moyen inconnu : refusé');
const p1 = pay(v1.no, 4000, 'mobile');
eq([p1.cash.kind, p1.cash.category, p1.cash.amount, p1.cash.payment_method, p1.balanceAfter], ['in', SALES_CATEGORY, 4000, 'mobile money', 6000], 'paiement partiel en mobile money : argent entré dans « Ventes », il reste 6 000');
ok(/^Paiement V-20261202-001 · mobile money/.test(p1.cash.note ?? '') && p1.cash.client_name === 'Client', 'la note lie le paiement à la vente ; le nom du client est écrit');
pay(v1.no, 6000);
eq([c1().paid, c1().balance], [10000, 0], 'après le dernier paiement : dette 0');
eq(buildPayment({ credit: c1(), amount: 1, date: D, clientName: 'R' }), { ok: false, error: 'settled' }, 'une vente soldée n\'accepte plus de paiement');
eq(dayClosing(cash, D).total, 900, 'les paiements de dettes ne sont pas des ventes du jour (clôture simple inchangée)');
const cm = closingByMethod(cash, D);
eq([cm.debtCash, cm.debtMobile, cm.debtCard], [6000, 4000, 0], 'clôture par moyen : dettes encaissées en espèces et en mobile money');
eq(cm.expectedCash, 900 + 6000, 'espèces attendues : ventes en espèces + dettes payées en espèces');
ok(cm.nonCash, 'la clôture affiche le détail dès qu\'il y a un paiement de dette');
const txt = closingText(dayClosing(cash, D), 'fr', cm, creditSoldOn(listSales(moves), D));
ok(/Vendu à crédit \(pas encaissé\) : 1/.test(txt) && /Dettes encaissées :/.test(txt), 'texte de clôture : « Vendu à crédit » et « Dettes encaissées »');

// 4) retours d'une vente à crédit
reset();
const w = sell([{ product_id: 'a', qty: 4 }, { product_id: 'b', qty: 2 }], { client: 'cl-x' }); // 10000 + 10400 = 20400
const cw = () => creditSales(listSales(moves), cash).find(x => x.no === w.no)!;
const r1 = back(w.no, 'return', [{ product_id: 'a', qty: 2 }]);   // rend 5000 de marchandise, rien payé
eq([r1.value, r1.amount, cw().kept, cw().balance], [5000, 0, 15400, 15400], 'retour sans rien payé : la dette baisse de 5 000, AUCUN argent rendu');
pay(w.no, 9000);
eq([cw().paid, cw().balance], [9000, 6400], 'le client paie 9 000 : reste 6 400');
const r2 = back(w.no, 'return', [{ product_id: 'b', qty: 1 }]);  // rend 5200 : garde 10200, a payé 9000 → toujours rien à rendre
eq([r2.value, r2.amount, cw().kept, cw().balance], [5200, 0, 10200, 1200], 'retour : il garde 10 200, a payé 9 000 : rien à rendre, reste 1 200');
const r3 = back(w.no, 'return', [{ product_id: 'b', qty: 1 }]);  // rend encore 5200 : garde 5000, a payé 9000 → rend 4000
eq([r3.value, r3.amount, cw().kept, cw().balance], [5200, 4000, 5000, 0], 'retour : il garde 5 000 mais a payé 9 000 : on lui rend 4 000 en argent, dette 0');
eq([cw().paid, cw().refunded, cw().paid - cw().refunded], [9000, 4000, 5000], 'argent gardé par la boutique = ce que le client garde (5 000)');
const r4 = back(w.no, 'cancel');                                    // annule le reste (a: 2)
eq([r4.amount, cw().kept, cw().refunded, cw().balance, cw().state], [5000, 0, 9000, 0, 'cancelled'], 'annulation : tout l\'argent versé est rendu (9 000 au total), dette 0');
reset();
const w2 = sell([{ product_id: 'b', qty: 1 }], { client: 'cl-x' });
const rc = back(w2.no, 'cancel');
eq([rc.amount, creditSales(listSales(moves), cash).find(x => x.no === w2.no)!.balance], [0, 0], 'annuler une vente à crédit jamais payée : rien à rendre, dette effacée');
ok(!cash.some(c => c.kind === 'out'), 'et aucune sortie d\'argent n\'est écrite');
// ventes comptant : rien ne change
reset();
const cashSale = sell([{ product_id: 'a', qty: 2 }], { received: 5000 });
const cashBack = buildReturn({ sale: listSales(moves).find(s => s.no === cashSale.no)!, picks: [{ product_id: 'a', qty: 1 }], date: D, kind: 'return' });
ok(cashBack.ok && cashBack.amount === 2500 && cashBack.value === 2500, 'vente comptant : le retour rend le montant, `value` = `amount` (comme avant)');

// 5) répartition d'un paiement de client
reset();
const o1 = sell([{ product_id: 'a', qty: 2 }], { client: 'cl-r', date: '2026-11-28' });     // 5000
const o2 = sell([{ product_id: 'b', qty: 1 }], { client: 'cl-r', date: '2026-11-30' });     // 5200
const o3 = sell([{ product_id: 'c', qty: 3 }], { client: 'cl-s', date: '2026-12-01' });     // 2700
let debts = clientDebts(creditSales(listSales(moves), cash), [{ id: 'cl-r', name: 'Ravo' }, { id: 'cl-s', name: 'Soa' }]);
eq(debts.map(d => [d.name, d.owed, d.open, d.oldest]), [['Ravo', 10200, 2, '2026-11-28'], ['Soa', 2700, 1, '2026-12-01']], 'dettes par client : le plus gros solde d\'abord, plus ancienne vente');
eq(debts[0].sales.map(s => s.no), [o1.no, o2.no], 'les ventes d\'un client sont rangées de la plus ancienne à la plus récente');
const cp = buildClientPayment({ debt: debts[0], amount: 6000, date: D });
ok(cp.ok && cp.payments.length === 2 && cp.payments[0].no === o1.no && cp.payments[0].cash.amount === 5000 && cp.payments[1].no === o2.no && cp.payments[1].cash.amount === 1000 && cp.balanceAfter === 4200, 'un paiement de 6 000 solde la plus ancienne (5 000) puis 1 000 sur la suivante ; reste 4 200');
eq(buildClientPayment({ debt: debts[0], amount: 10201, date: D }), { ok: false, error: 'over' }, 'plus que tout ce que le client doit : refusé');
eq(buildClientPayment({ debt: debts[0], amount: 0, date: D }), { ok: false, error: 'amount' }, 'paiement client de 0 : refusé');
if (cp.ok) for (const p of cp.payments) cash.push({ id: `c${++seq}`, kind: 'in', category: p.cash.category, amount_ar: p.cash.amount, date: p.cash.date, note: p.cash.note, client_name: p.cash.client_name } as unknown as CashEntry);
debts = clientDebts(creditSales(listSales(moves), cash), [{ id: 'cl-r', name: 'Ravo' }]);
eq(debts.map(d => [d.name, d.known, d.owed]), [['Ravo', true, 4200], ['—', false, 2700]], 'un client dont la fiche a été supprimée garde sa dette (nom « — »)');
eq(creditOutstanding(creditSales(listSales(moves), cash)), 4200 + 2700, 'total à encaisser = somme des dettes');

// 6) hasard : 500 magasins
{
  let seed = 31; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let bad = 0, neg = 0, over = 0, ident = 0, cons = 0, closeBad = 0, canBad = 0, allocBad = 0;
  for (let run = 0; run < 500; run++) {
    reset(); const nos: string[] = [];
    for (let i = 0; i < 1 + Math.floor(rnd() * 5); i++) {
      const cartR = products.filter(() => rnd() < 0.6).map(p => ({ product_id: p.id, qty: p.unit === 'kg' ? Math.round((0.5 + rnd() * 4) * 2) / 2 : 1 + Math.floor(rnd() * 5) }));
      if (!cartR.length) continue;
      const gross = cartR.reduce((t, l) => t + Math.round(products.find(p => p.id === l.product_id)!.sell_price_ar * l.qty), 0);
      const disc = rnd() < 0.4 ? 1 + Math.floor(rnd() * gross * 0.2) : 0;
      const credit = rnd() < 0.7;
      try { const r = sell(cartR, credit ? { client: rnd() < 0.5 ? 'cl-a' : 'cl-b', ...(disc ? { discount: disc } : {}) } : { received: gross - disc + 100, ...(disc ? { discount: disc } : {}) }); nos.push(r.no); } catch { /* refusée */ }
    }
    for (let step = 0; step < 8; step++) {
      for (const no of nos) {
        const s = listSales(moves).find(x => x.no === no)!;
        if (rnd() < 0.5) continue;
        try {
          const c = creditSales(listSales(moves), cash).find(x => x.no === no);
          if (c && c.balance > 0 && rnd() < 0.6) pay(no, 1 + Math.floor(rnd() * c.balance), (['cash', 'mobile', 'card'] as const)[Math.floor(rnd() * 3)]);
          else if (s.state !== 'cancelled' && s.state !== 'returned') {
            if (rnd() < 0.25) back(no, 'cancel');
            else { const live = s.lines.filter(l => l.remaining > 0); const l = live[Math.floor(rnd() * live.length)]; const unit = products.find(p => p.id === l.product_id)!.unit; const q = Math.min(l.remaining, unit === 'kg' ? 0.5 : 1); if (q > 0) back(no, 'return', [{ product_id: l.product_id, qty: q }]); }
          }
        } catch { /* refus (montant arrondi à 0…) : on passe */ }
      }
    }
    const sales = listSales(moves), credits = creditSales(sales, cash);
    for (const c of credits) {
      const pe = c.paid - c.refunded;
      if (c.balance < 0) neg++;
      if (c.refunded > c.paid) over++;
      if (pe < 0 || pe > c.kept) bad++;
      if (c.state === 'cancelled' && (c.kept !== 0 || c.balance !== 0 || c.refunded !== c.paid)) canBad++;
      if (c.balance !== c.kept - pe) bad++;
    }
    // argent : paiements − retours = ce que les clients ont réellement versé ; ventes comptant = payé − rendu
    const cashNet = cash.reduce((t, c) => t + (c.category === SALES_CATEGORY && c.kind === 'in' ? c.amount_ar : c.category === RETURN_CATEGORY && c.kind === 'out' ? -c.amount_ar : 0), 0);
    const expected = sales.reduce((t, s) => { const cr = credits.find(c => c.no === s.no); return t + (cr ? cr.paid - cr.refunded : s.total - s.returnedAmount); }, 0);
    if (cashNet !== expected) cons++;
    // identité : vendu − argent entré = ce qui reste dû
    if (soldAmount(sales, '2026-10-01', '2026-12-31') - cashNet !== creditOutstanding(credits)) ident++;
    if (soldProducts(sales, products, '2026-10-01', '2026-12-31').reduce((t, r) => t + r.amount, 0) !== soldAmount(sales, '2026-10-01', '2026-12-31')) ident++;
    // clôture
    const dc = dayClosing(cash, D), cl = closingByMethod(cash, D);
    const payToday = cash.filter(c => c.kind === 'in' && parseSaleNote(c.note)?.kind === 'payment').reduce((t, c) => t + c.amount_ar, 0);
    if (cl.debtCash + cl.debtMobile + cl.debtCard + cl.debtOther !== payToday || cl.cash + cl.mobile + cl.card + cl.other !== dc.total) closeBad++;
    // répartition d'un paiement client
    const debt = clientDebts(credits, [{ id: 'cl-a', name: 'A' }, { id: 'cl-b', name: 'B' }])[0];
    if (debt) { const amt = 1 + Math.floor(rnd() * debt.owed); const r = buildClientPayment({ debt, amount: amt, date: D }); if (!r.ok || r.payments.reduce((t, p) => t + Number(p.cash.amount), 0) !== amt || r.balanceAfter !== debt.owed - amt || r.payments.some((p, i) => Number(p.cash.amount) > debt.sales[i].balance)) allocBad++; }
  }
  ok(neg === 0, `500 magasins : la dette n'est jamais négative (${neg})`);
  ok(over === 0, `500 magasins : jamais plus rendu que payé (${over})`);
  ok(bad === 0, `500 magasins : argent gardé = entre 0 et ce que le client garde ; dette = ce qu'il garde − ce qu'il a versé (${bad})`);
  ok(canBad === 0, `500 magasins : une vente annulée rend tout ce qui avait été versé et n'a plus de dette (${canBad})`);
  ok(cons === 0, `500 magasins : l'argent de la caisse = ce que les clients ont réellement versé + ventes comptant, retours déduits (${cons})`);
  ok(ident === 0, `500 magasins : vendu − argent entré = ce qui reste dû ; graphiques par produit = total vendu (${ident})`);
  ok(closeBad === 0, `500 magasins : clôture : dettes encaissées = paiements du jour ; ventes du jour inchangées (${closeBad})`);
  ok(allocBad === 0, `500 magasins : un paiement de client est réparti exactement (${allocBad})`);
}

// 7) hors ligne, réglage, écran
const stt = readFileSync('src/db/parts/stock.ts', 'utf8');
ok(/credit && \(ps\.client_link !== true \|\| !this\.getClients\(\)\.some\(c => c\.id === credit\.client_id && c\.active !== false\)\)\) return \{ success: false, error: 'client' \}/.test(stt), 'magasin : vendre à crédit exige le réglage allumé et un client actif de la liste');
ok(/if \(!built\.credit\) \{[\s\S]{0,200}this\.addCash\(built\.cash\)/.test(stt) && /if \(built\.amount >= 1\) \{[\s\S]{0,200}this\.addCash\(built\.cash\)/.test(stt), 'magasin : aucune ligne d\'argent pour une vente à crédit ; un retour n\'écrit de l\'argent que s\'il y a de l\'argent à rendre');
const credBlock = stt.slice(stt.indexOf('Caisse C9-crédit : ventes à crédit'), stt.indexOf('Caisse du vendeur (C8'));
ok(credBlock.length > 500 && !/this\.api\(|await |issueInvoice|saveInvoiceDraft|payInvoice|fetch\(/.test(credBlock), 'HORS LIGNE : ni appel serveur, ni facture, ni attente dans les méthodes de crédit (tout est écrit localement puis synchronisé)');
ok(/receiveCreditPayment[\s\S]{0,300}isMoneyRole[\s\S]{0,260}client_link !== true/.test(credBlock) && /receiveClientPayment[\s\S]{0,300}isMoneyRole/.test(credBlock), 'magasin : encaisser une dette = responsable seul, réglage allumé');
ok(/ps\.payments === true \? method : 'cash'/.test(credBlock), 'magasin : un paiement de dette par mobile money ou carte exige aussi « Moyens de paiement »');
ok(!/fetch\(|setInterval|setTimeout|Date\.now\(\)|new Date\(/.test(readFileSync('src/utils/posCredit.ts', 'utf8')), 'règles du crédit : ni réseau, ni horloge, ni minuteur');
ok(/id: 'client_link'/.test(readFileSync('src/utils/posSettings.ts', 'utf8')), 'le réglage « Vente à crédit (client lié) » est dans l\'écran des réglages (éteint au départ)');
const sh = readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8');
ok(/\(methods \|\| creditOn\) &&/.test(sh) && /\.\.\.\(creditOn \? \['credit' as const\] : \[\]\)/.test(sh), 'fenêtre de paiement : l\'onglet « À crédit » n\'existe que si le réglage est allumé');
ok(/method === 'credit' && \(\s*<div className="space-y-2" data-pos-credit>/.test(sh) && /data-pos-credit-client/.test(sh) && /min-h-\[48px\]/.test(sh), 'fenêtre de paiement : choix du client dans une liste');
ok(/creditClient !== ''/.test(sh) && /onConfirm\('0', undefined, dInput, \{ client_id: creditClient \}\)/.test(sh), 'fenêtre de paiement : impossible de valider sans client ; rien n\'est reçu');
ok(/Marche sans réseau/.test(sh), 'fenêtre de paiement : dit que ça marche sans réseau');
const pg = readFileSync('src/views/admin/PosPage.tsx', 'utf8');
ok(/creditOn=\{posSet\.client_link === true\} clients=\{db\.getClients\(\)\.filter\(c => c\.active !== false\)/.test(pg) && /db\.sellCart\(cart, received, pay, discount, credit\)/.test(pg), 'Caisse : le crédit n\'apparaît que si le réglage est allumé, avec les clients actifs');
ok(/posSet\.client_link === true && <button[\s\S]{0,200}data-pos-tab="credits"/.test(pg) && /tab === 'credits' && posSet\.client_link === true \? <PosCredits/.test(pg), 'Caisse : l\'onglet « Crédits » n\'existe que si le réglage est allumé');
ok(/data-pos-done-credit/.test(pg), 'Caisse : après une vente à crédit, le bandeau dit « À crédit » et le client (pas « À rendre »)');
const pc = readFileSync('src/components/pos/PosCredits.tsx', 'utf8');
ok(/db\.receiveClientPayment\(clientId, a, methodsOn \? method : 'cash', ref\)/.test(pc) && /db\.receiveCreditPayment\(no, balance, methodsOn \? method : 'cash', ref\)/.test(pc) && /data-pos-pay-client/.test(pc) && /data-pos-pay-sale/.test(pc), 'Crédits : encaisser un montant (réparti) ou solder une vente');
ok(/min-h-\[44px\]/.test(pc) && /min-h-\[48px\]/.test(pc) && /aria-expanded=\{open\}/.test(pc) && /data-pos-credits-empty/.test(pc), 'Crédits : gros boutons, liste repliable, message quand personne ne doit rien');
ok(!/this\.api|fetch\(|issueInvoice|saveInvoiceDraft|payInvoice/.test(pc), 'Crédits : aucun appel serveur ni facture (hors ligne)');
const sl = readFileSync('src/components/pos/PosSales.tsx', 'utf8');
ok(/data-pos-credit-badge/.test(sl) && /data-pos-credit-detail/.test(sl) && /data-pos-closing-credit/.test(sl), 'Ventes du jour : badge « À crédit », détail du client, ligne « vendu à crédit » dans la clôture');
ok(/creditPreview\(s, picksToLines\(picks\), 'return'\)/.test(sl) && /creditPreview\(s, \[\], 'cancel'\)/.test(sl) && /aucun argent à rendre/.test(sl), 'Ventes du jour : le retour d\'une vente à crédit dit « la dette baisse », et « aucun argent à rendre » quand c\'est le cas');
// ticket
const rcSrc = readFileSync('src/utils/posReceipt.ts', 'utf8');
ok(/credit: 'À CRÉDIT', due: 'Reste à payer'/.test(rcSrc) && /if \(r\.credit\) out\.push\(rule, center\(w\.credit, W\), center\(r\.credit\.client, W\), row\(w\.due/.test(rcSrc), 'ticket : « À CRÉDIT », le client, « Reste à payer »');
{
  const { buildReceipt, receiptText } = await import('../src/utils/posReceipt');
  reset(); const rs = sell([{ product_id: 'a', qty: 2 }], { client: 'cl-r' });
  const rr = buildReceipt(listSales(moves).find(s => s.no === rs.no)!, products, { name: '', address: '', phone: '', tax_id: '' }, 'x', undefined, undefined, { client: 'Ravo', balance: 5000 });
  const tt = receiptText(rr, 'fr', 32).join('\n');
  ok(/À CRÉDIT/.test(tt) && /Ravo/.test(tt) && /Reste à payer\s+5 000 Ar/.test(tt) && !/Monnaie rendue/.test(tt), 'ticket d\'une vente à crédit : client, reste à payer 5 000, pas de monnaie');
  ok(!/À CRÉDIT/.test(receiptText(buildReceipt(listSales(moves).find(s => s.no === rs.no)!, products, { name: '', address: '', phone: '', tax_id: '' }, 'x'), 'fr', 32).join('\n')), 'ticket sans crédit : aucune ligne « À CRÉDIT »');
}
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
