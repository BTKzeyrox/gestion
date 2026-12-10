// Caisse C9 : remises (en Ar ou en %), plafond, arrondi à 50 Ar, retours au prorata. L'argent ne se perd jamais. Lancer : npm run check:pos-discount
import { readFileSync } from 'node:fs';
import type { CashEntry, Product, StockMove } from '../src/types';
import { buildReturn, buildSale, dayClosing, listSales, netShare, nextSaleNumber, parseSaleNote, RETURN_CATEGORY, SALES_CATEGORY } from '../src/utils/pos';
import { computeDiscount, manualCap, totalCap } from '../src/utils/posDiscount';
import { soldAmount, soldProducts, spread } from '../src/utils/posStats';
import { pickAmount } from '../src/utils/posSales';
import { buildReceipt, receiptText } from '../src/utils/posReceipt';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));
const on = { enabled: true, maxPct: 20, round50: false };

// 1) calcul de la remise
eq(computeDiscount(10000, undefined, on), { ok: true, manual: 0, rounding: 0, discount: 0, total: 10000 }, 'pas de saisie = pas de remise');
eq(computeDiscount(10000, { kind: 'pct', value: '10' }, on), { ok: true, manual: 1000, rounding: 0, discount: 1000, total: 9000 }, '10 % de 10 000 = 1 000');
eq(computeDiscount(10200, { kind: 'pct', value: '7,5' }, on), { ok: true, manual: 765, rounding: 0, discount: 765, total: 9435 }, 'pourcentage avec virgule, arrondi à l\'Ar');
eq(computeDiscount(10000, { kind: 'ar', value: '1 500' }, on), { ok: true, manual: 1500, rounding: 0, discount: 1500, total: 8500 }, 'remise en Ar avec espace');
eq(computeDiscount(10000, { kind: 'ar', value: 2000 }, on), { ok: true, manual: 2000, rounding: 0, discount: 2000, total: 8000 }, 'remise à exactement le plafond (20 %) : acceptée');
eq(computeDiscount(6000, { kind: 'final', value: '5000' }, on), { ok: true, manual: 1000, rounding: 0, discount: 1000, total: 5000 }, 'prix final 5 000 sur 6 000 : remise 1 000 (16,7 %)');
eq(computeDiscount(40000, { kind: 'final', value: '35 000' }, on), { ok: true, manual: 5000, rounding: 0, discount: 5000, total: 35000 }, 'prix final 35 000 sur 40 000 : remise 5 000 (12,5 %)');
eq(computeDiscount(10000, { kind: 'final', value: 10000 }, on), { ok: true, manual: 0, rounding: 0, discount: 0, total: 10000 }, 'prix final = prix : pas de remise');
eq(computeDiscount(10000, { kind: 'final', value: 10001 }, on), { ok: false, error: 'value' }, 'prix final plus haut que le prix : refusé');
eq(computeDiscount(10000, { kind: 'final', value: 0 }, on), { ok: false, error: 'value' }, 'prix final 0 : refusé');
eq(computeDiscount(10000, { kind: 'final', value: 7999 }, on), { ok: false, error: 'cap' }, 'prix final sous le plafond (20 %) : refusé');
eq(computeDiscount(10000, { kind: 'final', value: 8000 }, on), { ok: true, manual: 2000, rounding: 0, discount: 2000, total: 8000 }, 'prix final au plafond : accepté');
eq(computeDiscount(10000, { kind: 'final', value: 'abc' }, on), { ok: false, error: 'value' }, 'prix final illisible : refusé');
eq(computeDiscount(10000, { kind: 'ar', value: 2001 }, on), { ok: false, error: 'cap' }, 'un Ar au-dessus du plafond : refusée');
eq(computeDiscount(10000, { kind: 'pct', value: '25' }, on), { ok: false, error: 'cap' }, '25 % avec un plafond de 20 % : refusée');
eq(computeDiscount(10000, { kind: 'pct', value: '25' }, { ...on, maxPct: 100 }), { ok: true, manual: 2500, rounding: 0, discount: 2500, total: 7500 }, 'plafond relevé à 100 % : acceptée');
eq(computeDiscount(10000, { kind: 'pct', value: '100' }, { ...on, maxPct: 100 }), { ok: false, error: 'total' }, '100 % : refusée (il doit rester au moins 1 Ar à payer)');
eq(computeDiscount(10000, { kind: 'ar', value: '10000' }, { ...on, maxPct: 100 }), { ok: false, error: 'total' }, 'remise égale à la vente : refusée');
for (const bad of ['abc', '-5', '0', '0,0', '1e3', '1.2.3', 'NaN']) eq(computeDiscount(10000, { kind: 'ar', value: bad }, on), { ok: false, error: 'value' }, `saisie illisible « ${bad} » : refusée`);
eq(computeDiscount(10000, { kind: 'pct', value: '101' }, { ...on, maxPct: 100 }), { ok: false, error: 'value' }, 'plus de 100 % : illisible');
eq(computeDiscount(10, { kind: 'pct', value: '1' }, on), { ok: false, error: 'value' }, 'une remise qui s\'arrondit à 0 Ar : refusée, pas silencieuse');
eq(computeDiscount(10000, { kind: 'ar', value: '5' }, { ...on, enabled: false }), { ok: true, manual: 0, rounding: 0, discount: 0, total: 10000 }, 'réglage « Remises » éteint : la saisie est ignorée');
eq(computeDiscount(10230, undefined, { ...on, round50: true }), { ok: true, manual: 0, rounding: 30, discount: 30, total: 10200 }, 'arrondi à 50 vers le bas : 10 230 → 10 200');
eq(computeDiscount(10250, undefined, { ...on, round50: true }), { ok: true, manual: 0, rounding: 0, discount: 0, total: 10250 }, 'déjà un multiple de 50 : rien');
eq(computeDiscount(10299, undefined, { ...on, round50: true }), { ok: true, manual: 0, rounding: 49, discount: 49, total: 10250 }, 'arrondi : jusqu\'à 49 Ar');
eq(computeDiscount(30, undefined, { ...on, round50: true }), { ok: true, manual: 0, rounding: 0, discount: 0, total: 30 }, 'petit total (≤ 50) : pas d\'arrondi (il doit rester de quoi payer)');
eq(computeDiscount(10000, { kind: 'pct', value: '10' }, { ...on, round50: true }), { ok: true, manual: 1000, rounding: 0, discount: 1000, total: 9000 }, 'remise puis arrondi : 9 000 déjà rond');
eq(computeDiscount(10200, { kind: 'pct', value: '10' }, { ...on, round50: true }), { ok: true, manual: 1020, rounding: 30, discount: 1050, total: 9150 }, 'remise puis arrondi : 10 200 − 1 020 = 9 180 → 9 150');
eq([manualCap(10000, 20), manualCap(10000, 0), manualCap(10000, 150), manualCap(1, 20), manualCap(5, 100)], [2000, 0, 9999, 0, 4], 'plafond manuel : 20 % ; 0 % = aucune ; jamais plus que « vente − 1 »');
eq([totalCap(10000, 20, false), totalCap(10000, 20, true), totalCap(100, 100, true)], [2000, 2049, 99], 'plafond total : + 49 Ar d\'arrondi si l\'arrondi est allumé, jamais plus que « vente − 1 »');
ok(spread(1000, [1, 1, 1]).reduce((a, b) => a + b, 0) === 1000 && JSON.stringify(spread(1000, [1, 1, 1])) === '[334,333,333]', 'répartition au plus grand reste : 1 000 en 3 parts = 334, 333, 333');
eq(spread(7, [0, 0]), [7, 0], 'répartition : poids nuls, tout sur la première ligne');
eq(spread(5, []), [], 'répartition : aucune ligne');

// 2) la vente
const P = (id: string, name: string, sell: number, buy = 0, unit = 'unité'): Product => ({ id, name, category: '', unit, buy_price_ar: buy, sell_price_ar: sell, alert_threshold: 0 });
const products = [P('a', 'Riz', 2500, 1800, 'kg'), P('b', 'Huile', 5200, 4000, 'litre'), P('c', 'Savon', 900, 0)];
const moves: StockMove[] = []; const cash: CashEntry[] = []; let seq = 0;
const reset = () => { moves.length = 0; cash.length = 0; for (const p of products) moves.push({ id: `m${++seq}`, product_id: p.id, type: 'in', qty: 100000, date: '2026-10-01', note: 'départ' } as StockMove); };
const stock = () => { const q = new Map<string, number>(); for (const m of moves) q.set(m.product_id, (q.get(m.product_id) || 0) + (m.type === 'in' ? m.qty : -m.qty)); return q; };
const sell = (date: string, cart: { product_id: string; qty: number }[], received: number, discount?: number, cap?: number) => {
  const no = nextSaleNumber(date, moves, cash); const r = buildSale({ cart, products, qty: stock(), date, no, received, ...(discount !== undefined ? { discount, ...(cap !== undefined ? { discountCap: cap } : {}) } : {}) });
  if (!r.ok) throw new Error('vente refusée ' + r.error); for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'in', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry); return r;
};
const giveBack = (no: string, date: string, kind: 'return' | 'cancel', picks: { product_id: string; qty: number }[] = []) => {
  const sale = listSales(moves).find(s => s.no === no)!;
  const r = buildReturn({ sale, picks, date, kind }); if (!r.ok) throw new Error('retour refusé ' + r.error);
  for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'out', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry); return r;
};
reset();
const D = '2026-11-30';
const cart1 = [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }]; // 5000 + 5200 = 10200
const s1 = sell(D, cart1, 10000, 1200); // payé 9000
eq([s1.gross, s1.discount, s1.total, s1.change, s1.cash.amount], [10200, 1200, 9000, 1000, 9000], 'vente avec remise : prix du catalogue 10 200, remise 1 200, payé 9 000, monnaie sur 9 000, argent écrit = payé');
ok(s1.moves.every(m => parseSaleNote(m.note)?.discount === 1200 && (parseSaleNote(m.note)?.price ?? 0) > 0) && /remise 1200/.test(s1.cash.note ?? ''), 'la remise est écrite dans les notes des mouvements (et dans la note de l\'argent) ; les prix restent ceux du catalogue');
const view1 = listSales(moves).find(s => s.no === s1.no)!;
eq([view1.gross, view1.discount, view1.total, view1.returnedAmount, view1.state], [10200, 1200, 9000, 0, 'ok'], 'la vente reconstruite retrouve brut, remise, payé');
ok(buildSale({ cart: cart1, products, qty: stock(), date: D, no: 'V-20261130-777', received: 99999 }).ok && (buildSale({ cart: cart1, products, qty: stock(), date: D, no: 'V-20261130-777', received: 99999 }) as any).discount === 0, 'sans remise : discount = 0, rien ne change');
for (const [d, cap, name] of [[-1, undefined, 'négative'], [1.5, undefined, 'avec des centimes'], [10200, undefined, 'égale à la vente'], [20000, undefined, 'plus grande que la vente'], [2001, 2000, 'au-dessus du plafond transmis'], [NaN, undefined, 'illisible']] as [number, number | undefined, string][]) {
  const r = buildSale({ cart: cart1, products, qty: stock(), date: D, no: 'V-20261130-778', received: 99999, discount: d, ...(cap !== undefined ? { discountCap: cap } : {}) });
  ok(!r.ok && r.error === 'discount', `remise ${name} : refusée par la vente`);
}
const v2 = buildSale({ cart: cart1, products, qty: stock(), date: D, no: 'V-20261130-779', received: 8999, discount: 1200 });
ok(!v2.ok && v2.error === 'short', 'le reçu doit couvrir le total APRÈS remise (8 999 < 9 000 : refusé)');
const v3 = buildSale({ cart: cart1, products, qty: stock(), date: D, no: 'V-20261130-780', received: 9000, discount: 1200 });
ok(v3.ok && v3.change === 0, 'le reçu exact après remise est accepté');
const vm = buildSale({ cart: cart1, products, qty: stock(), date: D, no: 'V-20261130-781', received: 0, discount: 1200, pay: { method: 'mobile' } });
ok(vm.ok && vm.cash.amount === 9000 && vm.pay.mobile === 9000, 'remise + mobile money : le mobile money paie le total après remise');
// clôture : le total des ventes est ce qui a été payé
eq(dayClosing(cash, D).total, 9000, 'clôture du jour : le total des ventes = ce qui a été payé (9 000)');

// 3) retours au prorata : toujours exactement le payé, jamais plus
reset();
const t1 = sell(D, [{ product_id: 'a', qty: 3 }, { product_id: 'b', qty: 2 }, { product_id: 'c', qty: 4 }], 99999, 2345); // 7500 + 10400 + 3600 = 21500 ; payé 19155
const b1 = listSales(moves).find(s => s.no === t1.no)!;
eq([b1.gross, b1.total], [21500, 19155], 'vente 21 500, remise 2 345, payé 19 155');
const r1 = giveBack(t1.no, D, 'return', [{ product_id: 'a', qty: 1 }]);   // 2500 de catalogue
eq(r1.amount, netShare(21500, 2345, 2500), 'retour d\'un article à 2 500 : rendu au prorata de ce qui a été payé (2 227)');
ok(r1.amount < 2500 && r1.amount > 0, 'le retour rend MOINS que le prix du catalogue (le client avait une remise)');
eq(pickAmount(listSales(moves).find(s => s.no === t1.no)!, { b: 1 }), buildReturn({ sale: listSales(moves).find(s => s.no === t1.no)!, picks: [{ product_id: 'b', qty: 1 }], date: D, kind: 'return' }).ok ? (buildReturn({ sale: listSales(moves).find(s => s.no === t1.no)!, picks: [{ product_id: 'b', qty: 1 }], date: D, kind: 'return' }) as any).amount : -1, 'l\'aperçu du montant à rendre = ce qui sera écrit');
giveBack(t1.no, D, 'return', [{ product_id: 'c', qty: 2 }]);
const c1 = giveBack(t1.no, D, 'cancel');
const refunds = cash.filter(c => c.kind === 'out' && c.category === RETURN_CATEGORY).reduce((t, c) => t + c.amount_ar, 0);
eq(refunds, 19155, 'retours puis annulation du reste : le total rendu = EXACTEMENT ce qui a été payé (19 155)');
const after = listSales(moves).find(s => s.no === t1.no)!;
eq([after.state, after.returnedAmount, after.total - after.returnedAmount], ['cancelled', 19155, 0], 'la vente annulée : rendu = payé, net 0');
void c1;

// 4) hasard : 500 magasins avec remises, retours, arrondi
{
  let seed = 23; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let bad = 0, over = 0, neg = 0, closingBad = 0, statsBad = 0, allocBad = 0;
  for (let run = 0; run < 500; run++) {
    reset(); const nos: string[] = [];
    for (let i = 0; i < 1 + Math.floor(rnd() * 6); i++) {
      const cart = products.filter(() => rnd() < 0.6).map(p => ({ product_id: p.id, qty: p.unit === 'kg' ? Math.round((0.5 + rnd() * 4) * 2) / 2 : 1 + Math.floor(rnd() * 5) }));
      if (!cart.length) continue;
      const gross = cart.reduce((t, l) => t + Math.round(products.find(p => p.id === l.product_id)!.sell_price_ar * l.qty), 0);
      const kind = rnd() < 0.5 ? 'pct' : 'ar';
      const input = rnd() < 0.8 ? { kind: kind as 'pct' | 'ar', value: kind === 'pct' ? String(1 + Math.floor(rnd() * 30)) : String(1 + Math.floor(rnd() * gross * 0.3)) } : undefined;
      const dr = computeDiscount(gross, input, { enabled: true, maxPct: 20, round50: rnd() < 0.5 });
      if (!dr.ok) continue;
      try { nos.push(sell(D, cart, dr.total + Math.floor(rnd() * 400), dr.discount, totalCap(gross, 20, true)).no); } catch { /* refusée */ }
    }
    for (const no of nos) {
      for (let k = 0; k < 3; k++) {
        if (rnd() < 0.4) continue;
        const s = listSales(moves).find(x => x.no === no)!; if (s.state === 'cancelled' || s.state === 'returned') break;
        try {
          if (rnd() < 0.3) giveBack(no, D, 'cancel');
          else { const live = s.lines.filter(l => l.remaining > 0); const l = live[Math.floor(rnd() * live.length)]; const unit = products.find(p => p.id === l.product_id)!.unit; const q = Math.min(l.remaining, unit === 'kg' ? 0.5 : 1); if (q > 0) giveBack(no, D, 'return', [{ product_id: l.product_id, qty: q }]); }
        } catch { /* refus (montant arrondi à 0) : on passe */ }
      }
    }
    const sales = listSales(moves);
    for (const s of sales) {
      const refunded = cash.filter(c => c.kind === 'out' && c.category === RETURN_CATEGORY && parseSaleNote(c.note)?.no === s.no).reduce((t, c) => t + c.amount_ar, 0);
      if (refunded > s.total) over++;                      // jamais plus rendu que payé
      if (refunded !== s.returnedAmount) bad++;            // l'argent rendu = ce que la vente reconstruite annonce
      if (s.total - s.returnedAmount < 0) neg++;
      if (s.state === 'cancelled' || s.state === 'returned') { if (refunded !== s.total) bad++; } // tout rendu = exactement le payé
    }
    const net = cash.reduce((t, c) => t + (c.category === SALES_CATEGORY && c.kind === 'in' ? c.amount_ar : c.category === RETURN_CATEGORY && c.kind === 'out' ? -c.amount_ar : 0), 0);
    const cl = dayClosing(cash, D); if (cl.net !== net) closingBad++;
    const rows = soldProducts(sales, products, '2026-11-01', '2026-11-30');
    if (soldAmount(sales, '2026-11-01', '2026-11-30') !== net || rows.reduce((t, r) => t + r.amount, 0) !== net) statsBad++;
    if (rows.some(r => r.amount < 0 || !Number.isInteger(r.amount))) allocBad++;
  }
  ok(over === 0, `500 magasins : jamais plus rendu que payé (${over} cas)`);
  ok(bad === 0, `500 magasins : l'argent rendu = ce que la vente annonce ; tout rendu = exactement le payé (${bad} écart(s))`);
  ok(neg === 0, `500 magasins : jamais de net négatif (${neg} cas)`);
  ok(closingBad === 0, `500 magasins : la clôture du jour = ventes payées − argent rendu (${closingBad} écart(s))`);
  ok(statsBad === 0, `500 magasins : graphiques (par jour, par produit) = argent de la caisse, remises comprises (${statsBad} écart(s))`);
  ok(allocBad === 0, `500 magasins : l'argent réparti par produit reste en Ar entiers et jamais négatif (${allocBad} cas)`);
}

// 5) ticket
reset();
const tk = sell(D, cart1, 20000, 1200);
const rcpt = buildReceipt(listSales(moves).find(s => s.no === tk.no)!, products, { name: '', address: '', phone: '', tax_id: '' }, 'x', { received: 20000, change: tk.change });
eq([rcpt.subtotal, rcpt.discount, rcpt.total], [10200, 1200, 9000], 'ticket : sous-total, remise, total payé');
const txt = receiptText(rcpt, 'fr', 32).join('\n');
ok(/Sous-total\s+10 200 Ar/.test(txt) && /Remise\s+-1 200 Ar/.test(txt) && /TOTAL\s+9 000 Ar/.test(txt) && /Monnaie rendue\s+11 000 Ar/.test(txt), 'ticket : Sous-total 10 200, Remise -1 200, TOTAL 9 000, monnaie sur le total payé');
ok(!receiptText(buildReceipt(listSales(moves).find(s => s.no === tk.no)!, products, { name: '', address: '', phone: '', tax_id: '' }, 'x'), 'fr', 32).every(l => !l.includes('Remise')), 'ticket : la ligne Remise est là quand il y en a une');
reset(); const nd = sell(D, cart1, 20000);
ok(!receiptText(buildReceipt(listSales(moves).find(s => s.no === nd.no)!, products, { name: '', address: '', phone: '', tax_id: '' }, 'x'), 'fr', 32).join('\n').includes('Remise'), 'ticket sans remise : aucune ligne Remise ni Sous-total');

// 6) anciennes ventes, réglages, serveur, écran
eq(parseSaleNote('Vente V-20261130-001 · prix 2500'), { kind: 'sale', no: 'V-20261130-001', price: 2500 }, 'ancienne note (sans remise) : lue comme avant');
eq(parseSaleNote('Vente V-20261130-001 · prix 2500 · remise 300'), { kind: 'sale', no: 'V-20261130-001', price: 2500, discount: 300 }, 'note avec remise : lue');
eq(parseSaleNote('Vente V-20261130-001 · 3 articles · remise 300'), { kind: 'sale', no: 'V-20261130-001' }, 'note d\'argent : le numéro seul est lu (la remise vient des mouvements)');
const stt = readFileSync('src/db/parts/stock.ts', 'utf8');
ok(/computeDiscount\(gross, discount, \{ enabled: ps\.discounts === true, maxPct, round50: ps\.round_50 === true \}\)/.test(stt) && /discountCap: totalCap\(gross, maxPct, ps\.round_50 === true\)/.test(stt), 'magasin : remise et arrondi suivent les réglages (éteints au départ) et le plafond est contrôlé deux fois');
const set = readFileSync('src/db/parts/settings.ts', 'utf8');
ok(/setDiscountCap[\s\S]{0,260}role !== 'admin'\) return/.test(set) && /Number\.isInteger\(pct\) \|\| pct < 1 \|\| pct > 100/.test(set), 'magasin : plafond des remises = responsable seul, entier de 1 à 100');
const sh = readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8');
ok(/discountOn &&[\s\S]{0,200}data-pos-discount/.test(sh) && /data-pos-discount-input/.test(sh) && !/data-pos-discount-kind/.test(sh) && /kind: 'final'/.test(sh) && /min-h-\[48px\]/.test(sh), 'fenêtre de paiement : UN seul champ « Prix payé par le client » (prix final), seulement si le réglage est allumé ; plus de boutons % / Ar');
ok(/PosNumPad/.test(sh) && /inputMode="none"/.test(sh) && !/inputMode="numeric"/.test(sh) && !/inputMode="decimal"/.test(sh), 'fenêtre de paiement : pavé de chiffres, aucun champ n\'ouvre le clavier du téléphone');
ok(/const dr = computeDiscount\(total, dInput, \{ enabled: discountOn, maxPct, round50 \}\)/.test(sh) && /const net = \(dr\.ok \? dr\.total : total\)/.test(sh) && /splitPay\(net, pay\)/.test(sh) && /canValidate = !busy && dr\.ok/.test(sh), 'fenêtre de paiement : tout (total, monnaie, mixte) se calcule sur le total APRÈS remise ; une remise refusée bloque la validation');
ok(/data-pos-pay-discount/.test(sh) && /data-pos-discount-error/.test(sh), 'fenêtre de paiement : prix, remise et arrondi affichés ; erreur claire');
const pg = readFileSync('src/views/admin/PosPage.tsx', 'utf8');
ok(/discountOn=\{posSet\.discounts === true\} maxPct=\{posSet\.discount_free === true \? 100 : \(posSet\.discount_max_pct \?\? DEFAULT_MAX_PCT\)\} round50=\{posSet\.round_50 === true\}/.test(pg) && /db\.sellCart\(cart, received, pay, discount(, credit)?\)/.test(pg), 'Caisse : la remise et l\'arrondi n\'apparaissent que si leurs réglages sont allumés ; plafond 20 % par défaut');
ok(/remise', 'discount'\)\} −\$\{formatCurrencyAr\(done\.discount\)\}/.test(pg) || /done\.discount > 0/.test(pg), 'Caisse : la remise est rappelée après la vente');
ok(/s\.discount > 0 \? ` · \$\{t\('remise'/.test(readFileSync('src/components/pos/PosSales.tsx', 'utf8')), 'Ventes du jour : la remise est affichée sur la vente');
const sec = readFileSync('src/components/PosSettingsSection.tsx', 'utf8');
ok(/on\.discounts && !on\.discount_free && \(/.test(sec) && /data-pos-cap-input/.test(sec) && /db\.setDiscountCap\(n\)/.test(sec) && /DEFAULT_MAX_PCT/.test(sec), 'réglages : le champ « Remise maximale » n\'apparaît que si « Remises » est allumé');
const ps = readFileSync('src/utils/posSettings.ts', 'utf8');
ok(/id: 'discounts'/.test(ps) && /id: 'round_50'/.test(ps), 'les réglages « Remises » et « Arrondi à 50 Ar » sont dans l\'écran des réglages (éteints au départ)');
ok(!/setInterval|setTimeout|Date\.now\(\)|fetch\(/.test(readFileSync('src/utils/posDiscount.ts', 'utf8')), 'règles de remise : ni horloge ni réseau');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
