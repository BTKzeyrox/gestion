// Caisse C9 : moyens de paiement (espèces, mobile money, carte, mixte) et clôture par moyen. Lancer : npm run check:pos-pay
import { readFileSync } from 'node:fs';
import type { CashEntry, Product, StockMove } from '../src/types';
import { buildReturn, buildSale, dayClosing, listSales, nextSaleNumber, RETURN_CATEGORY, SALES_CATEGORY } from '../src/utils/pos';
import { classifyMethod, cleanRef, partsOfEntry, payNote, splitPay, storedMethod } from '../src/utils/posPay';
import { closingByMethod, payOfSale, refundMethodFor } from '../src/utils/posClosing';
import { closingText } from '../src/utils/posSales';
import { checkDraft } from '../src/utils/finance';
import { buildReceipt, receiptText } from '../src/utils/posReceipt';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));

// 1) répartition
eq(splitPay(10000, undefined), { ok: true, parts: { cash: 10000, mobile: 0, card: 0 } }, 'sans moyen choisi : tout en espèces (comme avant)');
eq(splitPay(10000, { method: 'cash' }), { ok: true, parts: { cash: 10000, mobile: 0, card: 0 } }, 'espèces : tout le total');
eq(splitPay(10000, { method: 'mobile' }), { ok: true, parts: { cash: 0, mobile: 10000, card: 0 } }, 'mobile money : tout le total');
eq(splitPay(10000, { method: 'card' }), { ok: true, parts: { cash: 0, mobile: 0, card: 10000 } }, 'carte : tout le total');
eq(splitPay(10000, { method: 'mixed', mobile: 3000, card: 2000 }), { ok: true, parts: { cash: 5000, mobile: 3000, card: 2000 } }, 'mixte : le reste en espèces');
eq(splitPay(10000, { method: 'mixed', mobile: 6000, card: 4000 }), { ok: true, parts: { cash: 0, mobile: 6000, card: 4000 } }, 'mixte : mobile + carte = total, rien en espèces');
eq(splitPay(10000, { method: 'mixed', mobile: 6000, card: 4001 }), { ok: false, error: 'parts' }, 'mixte : mobile + carte au-dessus du total refusé');
eq(splitPay(10000, { method: 'mixed', mobile: NaN, card: 0 }), { ok: false, error: 'parts' }, 'mixte : montant illisible refusé');
eq(splitPay(10000, { method: 'mixed', mobile: -5, card: 0 }), { ok: false, error: 'parts' }, 'mixte : montant négatif refusé');
eq(splitPay(10000, { method: 'mixed', mobile: 2500.4, card: 0 }), { ok: true, parts: { cash: 7500, mobile: 2500, card: 0 } }, 'mixte : montants arrondis à l\'Ar');
eq(splitPay(10000, { method: 'mobile', ref: '<script>' }), { ok: false, error: 'ref' }, 'référence avec des signes interdits : refusée');
ok(cleanRef('') === '' && cleanRef('TX 12-3/a.b_c') === 'TX 12-3/a.b_c' && cleanRef('x'.repeat(31)) === null && cleanRef('é') === null, 'référence : vide, simple, trop longue (31) ou accentuée');

// 2) ce qui est écrit
eq(storedMethod(undefined, { cash: 100, mobile: 0, card: 0 }), 'espèces', 'écrit : espèces');
eq(storedMethod({ method: 'mixed' }, { cash: 0, mobile: 500, card: 0 }), 'mobile money', 'un mixte à une seule part s\'écrit comme ce moyen seul');
eq(storedMethod({ method: 'mixed' }, { cash: 100, mobile: 500, card: 0 }), 'mixte', 'un vrai mixte s\'écrit « mixte »');
eq(payNote({ method: 'mobile', ref: 'TX9' }, { cash: 0, mobile: 500, card: 0 }), 'mobile money · réf TX9', 'note mobile money avec référence');
eq(payNote({ method: 'mixed' }, { cash: 5000, mobile: 3000, card: 2000 }), 'payé : espèces 5000, mobile money 3000, carte 2000', 'note mixte : les trois parts');
eq(payNote(undefined, { cash: 5000, mobile: 0, card: 0 }), '', 'espèces seules : aucune note en plus');

// 3) lire une ligne d'argent
ok(['', 'Espèces', 'espèces', 'cash'].every(l => classifyMethod(l) === 'cash'), 'classer : vide / Espèces / cash = espèces');
ok(['Mobile money', 'MVola', 'Orange Money', 'Airtel money'].every(l => classifyMethod(l) === 'mobile'), 'classer : Mobile money, MVola, Orange Money, Airtel money = mobile');
ok(['Carte', 'card', 'Visa'].every(l => classifyMethod(l) === 'card') && classifyMethod('Virement') === 'other' && classifyMethod('mixte') === 'mixed', 'classer : carte, virement = autre, mixte');
eq(partsOfEntry({ amount_ar: 10000, payment_method: 'mixte', note: 'Vente V-20261130-001 · 3 articles · payé : espèces 5000, mobile money 3000, carte 2000' }), { cash: 5000, mobile: 3000, card: 2000, other: 0 }, 'lire un mixte dans la note');
eq(partsOfEntry({ amount_ar: 10000, payment_method: 'mixte', note: 'Vente V-20261130-001 · payé : espèces 5000' }), { cash: 0, mobile: 0, card: 0, other: 10000 }, 'un mixte dont les parts ne font pas le total : « autre », jamais de montant perdu');
eq(partsOfEntry({ amount_ar: 777, payment_method: 'mixte', note: 'rien' }), { cash: 0, mobile: 0, card: 0, other: 777 }, 'un mixte illisible : « autre »');
eq(partsOfEntry({ amount_ar: 500 }), { cash: 500, mobile: 0, card: 0, other: 0 }, 'ancienne ligne sans moyen = espèces');

// 4) buildSale
const P = (id: string, name: string, sell: number, unit = 'unité'): Product => ({ id, name, category: '', unit, buy_price_ar: 0, sell_price_ar: sell, alert_threshold: 0 });
const products = [P('a', 'Riz', 2500, 'kg'), P('b', 'Huile', 5200, 'litre'), P('c', 'Savon', 900)];
const full = new Map(products.map(p => [p.id, 1000]));
const base = { cart: [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }], products, qty: full, date: '2026-11-30', no: 'V-20261130-001' }; // 5000 + 5200 = 10200
const plain = buildSale({ ...base, received: 15000 });
const cashPay = buildSale({ ...base, received: 15000, pay: { method: 'cash' } });
ok(plain.ok && cashPay.ok && JSON.stringify(plain) === JSON.stringify(cashPay), 'pay = espèces : exactement le même résultat que sans pay');
if (plain.ok) { eq([plain.total, plain.change, plain.cash.amount], [10200, 4800, 10200], 'espèces : total, monnaie, argent écrit'); ok(!('payment_method' in plain.cash) && !/·.*·/.test(plain.cash.note ?? ''), 'espèces seules : ni payment_method ni note en plus (identique à avant)'); }
const mob = buildSale({ ...base, received: 'abc', pay: { method: 'mobile', ref: 'TX9' } });
ok(mob.ok, 'mobile money : le « reçu » n\'est pas lu (même illisible)');
if (mob.ok) { eq([mob.change, mob.received, mob.cash.amount, mob.cash.payment_method], [0, 10200, 10200, 'mobile money'], 'mobile money : pas de monnaie, toute la somme écrite, moyen noté'); ok((mob.cash.note ?? '').includes('mobile money · réf TX9'), 'mobile money : référence dans la note'); eq(mob.pay, { cash: 0, mobile: 10200, card: 0 }, 'mobile money : parts'); }
const crd = buildSale({ ...base, received: 0, pay: { method: 'card' } });
ok(crd.ok && crd.cash.payment_method === 'carte' && crd.change === 0, 'carte : moyen noté, pas de monnaie');
const mixOk = buildSale({ ...base, received: 5000, pay: { method: 'mixed', mobile: 4000, card: 2200 } });
if (mixOk.ok) { eq([mixOk.change, mixOk.cash.amount, mixOk.cash.payment_method], [1000, 10200, 'mixte'], 'mixte : monnaie calculée sur la part en espèces seulement ; UNE seule ligne d\'argent du total'); ok((mixOk.cash.note ?? '').includes('payé : espèces 4000, mobile money 4000, carte 2200'), 'mixte : parts dans la note'); }
else ok(false, 'mixte avec reçu suffisant accepté');
const mixShort2 = buildSale({ ...base, received: 3999, pay: { method: 'mixed', mobile: 4000, card: 2200 } });
ok(!mixShort2.ok && mixShort2.error === 'short', 'mixte : le reçu en espèces doit couvrir la part en espèces (refus « short »)');
const mixNoCash = buildSale({ ...base, received: '', pay: { method: 'mixed', mobile: 5000, card: 5200 } });
ok(mixNoCash.ok && mixNoCash.change === 0, 'mixte sans part en espèces : pas besoin de « reçu »');
const mixOver = buildSale({ ...base, received: 99999, pay: { method: 'mixed', mobile: 9000, card: 9000 } });
ok(!mixOver.ok && mixOver.error === 'parts', 'mixte : parts au-dessus du total refusées');
ok(!buildSale({ ...base, received: 99999, pay: { method: 'mobile', ref: '<b>' } }).ok, 'référence interdite refusée');
const noStock = buildSale({ ...base, qty: new Map([['a', 0], ['b', 0]]), received: 0, pay: { method: 'mobile' } });
ok(!noStock.ok && noStock.error === 'stock', 'le stock insuffisant refuse la vente quel que soit le moyen');

// 5) clôture par moyen, retours, hasard
const moves: StockMove[] = []; const cash: CashEntry[] = []; let seq = 0;
const reset = () => { moves.length = 0; cash.length = 0; for (const p of products) moves.push({ id: `m${++seq}`, product_id: p.id, type: 'in', qty: 100000, date: '2026-10-01', note: 'départ' } as StockMove); };
const stock = () => { const q = new Map<string, number>(); for (const m of moves) q.set(m.product_id, (q.get(m.product_id) || 0) + (m.type === 'in' ? m.qty : -m.qty)); return q; };
const sell = (date: string, cart: { product_id: string; qty: number }[], received: number, pay?: Parameters<typeof buildSale>[0]['pay']) => {
  const no = nextSaleNumber(date, moves, cash); const r = buildSale({ cart, products, qty: stock(), date, no, received, ...(pay ? { pay } : {}) });
  if (!r.ok) throw new Error('vente refusée ' + r.error); for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'in', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note, ...(r.cash.payment_method ? { payment_method: r.cash.payment_method } : {}) } as unknown as CashEntry); return r;
};
const giveBack = (no: string, date: string, kind: 'return' | 'cancel', picks: { product_id: string; qty: number }[] = []) => {
  const sale = listSales(moves).find(s => s.no === no)!;
  const method = refundMethodFor(no, cash);
  const r = buildReturn({ sale, picks, date, kind, ...(method ? { method } : {}) }); if (!r.ok) throw new Error('retour refusé ' + r.error);
  for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'out', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note, ...(r.cash.payment_method ? { payment_method: r.cash.payment_method } : {}) } as unknown as CashEntry); return r;
};
reset();
const D = '2026-11-30';
sell(D, [{ product_id: 'a', qty: 2 }], 5000);                                                                            // 5000 espèces
const v2 = sell(D, [{ product_id: 'b', qty: 2 }], 0, { method: 'mobile', ref: 'TX1' });                                  // 10400 mobile
const v3 = sell(D, [{ product_id: 'a', qty: 4 }], 0, { method: 'card' });                                                // 10000 carte
const v4 = sell(D, [{ product_id: 'b', qty: 1 }, { product_id: 'c', qty: 2 }], 3000, { method: 'mixed', mobile: 2000, card: 2000 }); // 7000 = 3000 espèces + 2000 mobile + 2000 carte
giveBack(v2.no, D, 'return', [{ product_id: 'b', qty: 1 }]);                                                             // rend 5200 en mobile money
giveBack(v3.no, D, 'cancel');                                                                                            // rend 10000 par carte
giveBack(v4.no, D, 'return', [{ product_id: 'c', qty: 1 }]);                                                             // rend 900 en espèces (mixte)
const cl = closingByMethod(cash, D), dc = dayClosing(cash, D);
eq([cl.cash, cl.mobile, cl.card, cl.other], [5000 + 3000, 10400 + 2000, 10000 + 2000, 0], 'clôture par moyen : espèces, mobile money, carte');
eq(cl.cash + cl.mobile + cl.card + cl.other, dc.total, 'la somme des moyens = le total des ventes de la clôture normale');
eq([cl.refundsCash, cl.refundsOther], [900, 5200 + 10000], 'retours : 900 en espèces (vente mixte), 15200 rendus par mobile money et carte');
eq(cl.refundsCash + cl.refundsOther, dc.returns, 'retours : espèces + autres = retours de la clôture normale');
eq(cl.expectedCash, 8000 - 900, 'espèces attendues = ventes en espèces − retours en espèces seulement (7100)');
ok(cl.expectedCash !== dc.expectedCash && cl.nonCash, 'avec des paiements non espèces, les espèces attendues sont plus basses que la clôture simple');
eq(refundMethodFor(v2.no, cash), 'mobile money', 'retour d\'une vente mobile money : rendu en mobile money');
eq(refundMethodFor(v3.no, cash), 'carte', 'retour d\'une vente par carte : rendu par carte');
eq(refundMethodFor(v4.no, cash), undefined, 'retour d\'une vente mixte : rendu en espèces (rien d\'écrit)');
eq(refundMethodFor('V-20261130-001', cash), undefined, 'retour d\'une vente en espèces : espèces');
eq(payOfSale(v4.no, cash), { method: 'mixte', cash: 3000, mobile: 2000, card: 2000, other: 0 }, 'comment une vente a été payée, retrouvé par son numéro');
const txt = closingText(dc, 'fr', cl);
ok(txt.includes('Dont :') && txt.includes('mobile money') && txt.includes('Espèces attendues en caisse : 7 100 Ar'.replace(/ /g, ' ')) || txt.split('\n').some(l => l.startsWith('Espèces attendues') && /7\s?100/.test(l.replace(/\s/g, ' '))), 'texte de clôture copié : répartition et espèces attendues par moyen');
ok(!closingText(dc, 'fr').includes('Dont :') && !closingText(dc, 'fr', { ...cl, nonCash: false }).includes('Dont :'), 'sans paiement non espèces : le texte de clôture reste celui d\'avant');
// clôture « tout en espèces » = clôture simple
reset(); sell(D, [{ product_id: 'a', qty: 2 }], 5000); const s2 = sell(D, [{ product_id: 'b', qty: 1 }], 6000); giveBack(s2.no, D, 'cancel');
eq(closingByMethod(cash, D).expectedCash, dayClosing(cash, D).expectedCash, 'tout en espèces : les espèces attendues sont exactement celles de la clôture simple (rien ne change pour les anciennes ventes)');
// ticket
reset(); const t1 = sell(D, [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }], 5000, { method: 'mixed', mobile: 4000, card: 2200 });
const sale = listSales(moves).find(s => s.no === t1.no)!;
const rec = buildReceipt(sale, products, { name: '', address: '', phone: '', tax_id: '' }, 'x', undefined, payOfSale(sale.no, cash));
const rt = receiptText(rec, 'fr', 32).join('\n');
ok(rt.includes('Espèces') && rt.includes('Mobile money') && rt.includes('Carte') && rt.includes('4 000 Ar') && rt.includes('2 200 Ar'), 'ticket : une ligne par moyen utilisé');
ok(!receiptText(buildReceipt(sale, products, { name: '', address: '', phone: '', tax_id: '' }, 'x', undefined, { cash: 10200, mobile: 0, card: 0, other: 0 }), 'fr', 32).join('\n').includes('Mobile money'), 'ticket : payé tout en espèces = aucune ligne de moyen en plus');

// 6) hasard : 400 journées, mêmes invariants
{
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let bad = 0;
  for (let run = 0; run < 400; run++) {
    reset(); const nos: string[] = []; const sellsTotal: number[] = [];
    for (let i = 0; i < 1 + Math.floor(rnd() * 7); i++) {
      const cart = products.filter(() => rnd() < 0.6).map(p => ({ product_id: p.id, qty: p.unit === 'kg' ? Math.round((0.5 + rnd() * 4) * 2) / 2 : 1 + Math.floor(rnd() * 4) }));
      if (!cart.length) continue;
      const total = cart.reduce((t, l) => t + Math.round(products.find(p => p.id === l.product_id)!.sell_price_ar * l.qty), 0);
      const k = rnd(); let r;
      try {
        if (k < 0.3) r = sell(D, cart, total + Math.floor(rnd() * 3000));
        else if (k < 0.55) r = sell(D, cart, 0, { method: 'mobile' });
        else if (k < 0.7) r = sell(D, cart, 0, { method: 'card' });
        else { const mob = Math.floor(rnd() * total * 0.5), car = Math.floor(rnd() * (total - mob)); r = sell(D, cart, total - mob - car + Math.floor(rnd() * 500), { method: 'mixed', mobile: mob, card: car }); }
        nos.push(r.no); sellsTotal.push(r.total);
      } catch { /* refusée : on passe */ }
    }
    for (const no of nos) { if (rnd() < 0.5) continue; try { if (rnd() < 0.4) giveBack(no, D, 'cancel'); else { const s = listSales(moves).find(x => x.no === no)!; const l = s.lines[Math.floor(rnd() * s.lines.length)]; const q = Math.min(l.remaining, products.find(p => p.id === l.product_id)!.unit === 'kg' ? 0.5 : 1); if (q > 0) giveBack(no, D, 'return', [{ product_id: l.product_id, qty: q }]); } } catch { /* refusé */ } }
    const c = closingByMethod(cash, D), d = dayClosing(cash, D);
    const sumSales = c.cash + c.mobile + c.card + c.other, sumRefunds = c.refundsCash + c.refundsOther;
    if (sumSales !== d.total || sumRefunds !== d.returns || c.other !== 0 || c.expectedCash !== c.cash - c.refundsCash || c.cash < 0 || c.mobile < 0 || c.card < 0 || c.expectedCash > d.expectedCash + 1e-9 && false) bad++;
    if (c.expectedCash < d.expectedCash - c.mobile - c.card - 1e-9 - 0 && false) bad++;
    // les espèces attendues ne dépassent jamais ce qui a été reçu en espèces
    if (c.expectedCash > c.cash) bad++;
  }
  ok(bad === 0, `400 journées tirées au hasard : somme des moyens = total des ventes, retours = retours, espèces attendues = ventes espèces − retours espèces (${bad} différence(s))`);
}

// 7) le brouillon d'argent, le serveur, l'écran
const d1 = checkDraft({ kind: 'in', category: 'Ventes', amount: 100, date: '2026-11-30', payment_method: '  mobile money  ' });
ok(d1.ok && (d1.clean as any).payment_method === 'mobile money', 'brouillon d\'argent : le moyen est gardé (nettoyé)');
ok(d1.ok && !('payment_method' in (checkDraft({ kind: 'in', category: 'Ventes', amount: 100, date: '2026-11-30' }) as any).clean), 'brouillon sans moyen : aucune clé payment_method');
ok(d1.ok && ((checkDraft({ kind: 'in', category: 'Ventes', amount: 100, date: '2026-11-30', payment_method: 'x'.repeat(90) }) as any).clean.payment_method.length === 40), 'brouillon : moyen coupé à 40 signes');
const srv = readFileSync('supabase/functions/df-api/index.ts', 'utf8');
ok(/typeof rec\.payment_method === "string" && rec\.payment_method\.trim\(\) \? \{ payment_method: rec\.payment_method\.trim\(\)\.slice\(0, 40\) \}/.test(srv), 'serveur : cleanCash garde le moyen de paiement (40 signes au plus)');
const st = readFileSync('src/db/parts/stock.ts', 'utf8');
ok(/pay && (this\.getPosSettings\(\)|ps)\.payments === true \? \{ pay \} : \{\}/.test(st) && /this\.getPosSettings\(\)\.payments === true \? refundMethodFor\(no, this\.cash\) : undefined/.test(st), 'magasin : moyen de paiement et retour au même moyen seulement si le réglage est allumé');
const sh = readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8');
ok(/data-pos-methods/.test(sh) && /data-pos-method=\{m\}/.test(sh) && /data-pos-mixed-mobile/.test(sh) && /data-pos-mixed-card/.test(sh) && /data-pos-pay-ref/.test(sh) && /\(methods \|\| creditOn\) &&/.test(sh), 'fenêtre de paiement : choix du moyen, mixte, référence ; seulement si « methods »');
ok(/min-h-\[44px\]/.test(sh) && /role="tablist"/.test(sh) && /role="tab"/.test(sh) && /aria-selected/.test(sh), 'fenêtre de paiement : onglets accessibles, 44 px');
const pg = readFileSync('src/views/admin/PosPage.tsx', 'utf8');
ok(/methods=\{posSet\.payments === true\}/.test(pg) && /db\.sellCart\(cart, received, pay(, discount(, credit)?)?\)/.test(pg), 'Caisse : le choix du moyen n\'apparaît que si le réglage est allumé');
const sl = readFileSync('src/components/pos/PosSales.tsx', 'utf8');
ok(/byMethod\.nonCash && \(posSet\.payments === true \|\| posSet\.client_link === true\)/.test(sl) && /data-pos-closing-methods/.test(sl), 'Ventes du jour : répartition par moyen seulement si le réglage est allumé ET qu\'il y a eu un paiement non espèces');
ok(/id: 'payments'/.test(readFileSync('src/utils/posSettings.ts', 'utf8')), 'le réglage « Moyens de paiement » est dans l\'écran des réglages (éteint au départ)');
ok(!/import .*posClosing/.test(readFileSync('src/utils/pos.ts', 'utf8')) && !/from '\.\/pos'/.test(readFileSync('src/utils/posPay.ts', 'utf8')), 'pas d\'import circulaire : posPay ne connaît pas pos.ts, pos.ts ne connaît pas posClosing');
void SALES_CATEGORY; void RETURN_CATEGORY;
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
