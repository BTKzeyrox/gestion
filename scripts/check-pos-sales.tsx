// Essai de l'onglet « Ventes du jour » de la Caisse (C4), sans écran réel ni réseau : retour, annulation, clôture, rôles, retour en arrière, aides pures, FR et EN.
// Lancer : npm run check:pos-sales
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';

const mem: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
g.window = g; g.document = { hidden: false, documentElement: {}, addEventListener() {}, removeEventListener() {} };
let calls = 0; g.fetch = async () => { calls++; throw new Error('RESEAU'); };

const { db } = await import('../src/db/store');
const { AppProvider } = await import('../src/context/AppContext');
const { PosPage } = await import('../src/views/admin/PosPage');
const { PosSales } = await import('../src/components/pos/PosSales');
const S = await import('../src/utils/stock');
const P = await import('../src/utils/pos');
const X = await import('../src/utils/posSales');
const { todayMada } = await import('../src/utils/stats');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const bad = (html: string) => /NaN|Infinity|undefined|\[object|\bnull\b/.test(html);
const clean = (html: string) => html.replace(/<!-- -->/g, '').replace(/&#x27;/g, "'").replace(/[\u202f\u00a0]/g, ' ');
const tFr = (fr: string, _en: string) => fr, tEn = (_fr: string, en: string) => en;
const sales = (lang: 'fr' | 'en') => clean(renderToString(<PosSales t={lang === 'fr' ? tFr : tEn} lang={lang} />));
const page = (lang: 'fr' | 'en') => { mem.delta_lang = lang; return clean(renderToString(<AppProvider><PosPage /></AppProvider>)); };
const qtyOf = (id: string) => S.quantities(db.getProducts(), db.getStockMoves()).get(id) || 0;

// ---------- 1) Aides pures ----------
ok(X.shiftDate('2026-11-29', -1) === '2026-11-28' && X.shiftDate('2026-12-01', -1) === '2026-11-30' && X.shiftDate('2026-12-31', 1) === '2027-01-01', 'jour d\'avant / d\'après : passage de mois et d\'année');
ok(X.shiftDate('2028-03-01', -1) === '2028-02-29' && X.shiftDate('2027-03-01', -1) === '2027-02-28', 'jour d\'avant : année bissextile');
ok(X.shiftDate('pas une date', 1) === 'pas une date' && X.shiftDate('2026-02-31', 1) === '2026-02-31', 'date fausse : renvoyée telle quelle, jamais d\'erreur');
ok(X.fmtDay('2026-11-29') === '29/11/2026' && X.fmtDay('x') === 'x', 'date lisible jj/mm/aaaa');
const mv = (no: string, at: string | undefined, type: 'out' | 'in' = 'out', kind = 'Vente', pid = 'p1') => ({ id: `${no}${at}${kind}`, product_id: pid, type, qty: 1, date: '2026-11-29', note: `${kind} ${no} · prix 1000`, ...(at ? { created_at: at } : {}) }) as any;
const tm = X.saleTimes([mv('V-20261129-001', '2026-11-29T08:30:00.000Z'), mv('V-20261129-001', '2026-11-29T08:31:00.000Z'), mv('V-20261129-002', undefined), mv('V-20261129-003', 'pas une date'), mv('V-20261129-004', '2026-11-29T20:59:00.000Z'), mv('V-20261129-001', '2026-11-29T09:00:00.000Z', 'in', 'Retour')]);
ok(tm.get('V-20261129-001') === '11:30', 'heure de la vente : première ligne, en heure de Madagascar (08:30 UTC = 11:30)');
ok(!tm.has('V-20261129-002') && !tm.has('V-20261129-003'), 'horodatage absent ou faux : pas d\'heure, pas d\'erreur');
ok(tm.get('V-20261129-004') === '23:59', 'heure : 20:59 UTC = 23:59 le même soir');
const sv = (no: string, date: string, lines: any[]) => ({ no, date, lines, total: 0, returnedAmount: 0, state: 'ok' }) as any;
const sale1 = sv('V-1', '2026-11-29', [{ product_id: 'a', qty: 3, returned: 1, remaining: 2, price: 1500 }, { product_id: 'b', qty: 1.5, returned: 0, remaining: 1.5, price: 3000 }]);
ok(X.salesOfDay([sale1, sv('V-2', '2026-11-28', [])], '2026-11-29').length === 1, 'ventes d\'un jour : seulement celles de ce jour');
ok(X.saleItems(sale1) === 4.5, 'articles d\'une vente : somme des quantités (3 + 1,5)');
ok(X.pickAmount(sale1, { a: 2, b: 1.5 }) === 3000 + 4500, 'montant rendu : quantité × prix, arrondi à l\'Ar');
ok(X.pickAmount(sale1, { a: 99 }) === 3000 && X.pickAmount(sale1, { a: -1, b: NaN as any, zz: 5 }) === 0, 'montant rendu : plafonné au reste ; négatif, NaN, produit inconnu = 0');
ok(JSON.stringify(X.picksToLines({ a: 2, b: 0, c: -1, d: NaN as any })) === JSON.stringify([{ product_id: 'a', qty: 2 }]), 'choix de retour : les quantités à 0, négatives ou fausses sont ignorées');
const cl = { date: '2026-11-29', sales: 5, total: 45000, returns: 2000, net: 43000, expectedCash: 43000 };
ok(X.closingText(cl, 'fr') === 'Clôture de la caisse du 29/11/2026\nVentes : 5 · 45 000 Ar\nRetours rendus : 2 000 Ar\nEspèces attendues en caisse : 43 000 Ar', 'texte de clôture en français (copiable)');
ok(/Cash register closing for 29\/11\/2026/.test(X.closingText(cl, 'en')) && !/Clôture|Ventes|Espèces/.test(X.closingText(cl, 'en')), 'texte de clôture en anglais');

// ---------- 2) Le magasin : retour et annulation ----------
db.enterDemo('admin');
const today = todayMada();
const q0 = S.quantities(db.getProducts(), db.getStockMoves());
const [a, b] = db.getProducts().filter(p => p.sell_price_ar > 0 && (q0.get(p.id) || 0) >= 5);
const total = a.sell_price_ar * 3 + b.sell_price_ar * 2;
const sold = db.sellCart([{ product_id: a.id, qty: 3 }, { product_id: b.id, qty: 2 }], total);
const no = sold.sale!.no;
ok(sold.success && P.listSales(db.getStockMoves()).find(s => s.no === no)?.state === 'ok', 'départ : une vente de 3 + 2 articles');
const qa = qtyOf(a.id), qb = qtyOf(b.id), cash0 = db.getCash().length, moves0 = db.getStockMoves().length;
const r1 = db.returnSale(no, [{ product_id: a.id, qty: 1 }], 'return');
ok(r1.success && r1.amount === a.sell_price_ar && r1.no === no, 'retour de 1 article : montant = prix de la vente');
ok(qtyOf(a.id) === qa + 1 && qtyOf(b.id) === qb, 'le stock de CE produit remonte de 1 (l\'autre ne bouge pas)');
ok(db.getCash().length === cash0 + 1 && db.getStockMoves().length === moves0 + 1, 'une entrée « sortie d\'argent » et un mouvement écrits');
const ce = db.getCash()[0];
ok(ce.kind === 'out' && ce.category === 'Retour client' && ce.amount_ar === a.sell_price_ar && ce.date === today && P.parseSaleNote(ce.note)?.kind === 'return', 'argent : sortie « Retour client » du montant rendu, numéro dans la note');
ok(db.getStockMoves()[0].type === 'in' && P.parseSaleNote(db.getStockMoves()[0].note)?.kind === 'return', 'stock : entrée avec « Retour » et le numéro');
let s1 = P.listSales(db.getStockMoves()).find(s => s.no === no)!;
ok(s1.state === 'partial' && s1.returnedAmount === a.sell_price_ar && s1.lines.find(l => l.product_id === a.id)!.remaining === 2, 'la vente est « retour partiel », reste 2 sur la première ligne');
ok(db.getStockMoves().some(m => m.type === 'out' && P.parseSaleNote(m.note)?.kind === 'sale') && db.getCash().some(c => c.kind === 'in' && c.category === 'Ventes'), 'rien n\'est supprimé : la vente et son argent sont toujours là');
const qa1 = qtyOf(a.id);
const tooMuch = db.returnSale(no, [{ product_id: a.id, qty: 3 }], 'return');
ok(!tooMuch.success && tooMuch.error === 'qty' && qtyOf(a.id) === qa1 && db.getCash().length === cash0 + 1, 'rendre plus que le reste : refusé, RIEN d\'écrit');
ok(db.returnSale(no, [], 'return').error === 'empty' && db.returnSale(no, [{ product_id: 'inconnu', qty: 1 }], 'return').error === 'sale' && db.returnSale('V-20260101-999', [], 'cancel').error === 'sale', 'rien choisi, produit inconnu, vente inconnue : refusés');
const frac = db.returnSale(no, [{ product_id: a.id, qty: 0.4 }], 'return');
ok(!frac.success && frac.error === 'qty' && qtyOf(a.id) === qa1 && db.getCash().length === cash0 + 1, 'quantité décimale (0,4) sur une unité entière : refusée, RIEN d\'écrit');
// Annulation de tout le reste
s1 = P.listSales(db.getStockMoves()).find(s => s.no === no)!;
const expectBack = s1.lines.reduce((t, l) => t + Math.round(l.remaining * l.price), 0);
const can = db.returnSale(no, [], 'cancel');
ok(can.success && can.amount === expectBack, 'annulation : tout ce qui reste est rendu (montant exact)');
ok(qtyOf(a.id) === q0.get(a.id) && qtyOf(b.id) === q0.get(b.id), 'après annulation : les deux stocks sont EXACTEMENT revenus au départ');
s1 = P.listSales(db.getStockMoves()).find(s => s.no === no)!;
ok(s1.state === 'cancelled' && s1.lines.every(l => l.remaining === 0), 'la vente est « annulée », plus rien à rendre');
const closed = P.dayClosing(db.getCash(), today);
ok(closed.returns >= total - 0 && closed.net === closed.total - closed.returns, 'clôture : les retours sont déduits (net = ventes − retours)');
const again = db.returnSale(no, [], 'cancel');
ok(!again.success && again.error === 'already' && db.returnSale(no, [{ product_id: a.id, qty: 1 }], 'return').error === 'already', 'annuler ou rendre deux fois : refusé (« déjà rendu »)');

// ---------- 3) Tout ou rien (retour en arrière) ----------
const sold2 = db.sellCart([{ product_id: a.id, qty: 2 }], a.sell_price_ar * 2);
const no2 = sold2.sale!.no;
const qaBefore = qtyOf(a.id), movesBefore = db.getStockMoves().length, cashBefore = db.getCash().length;
const origCash = db.addCash.bind(db);
(db as any).addCash = () => ({ success: false, error: 'refus' });
const failed = db.returnSale(no2, [{ product_id: a.id, qty: 1 }], 'return');
(db as any).addCash = origCash;
ok(!failed.success && qtyOf(a.id) === qaBefore && db.getStockMoves().length === movesBefore && db.getCash().length === cashBefore, 'si l\'argent est refusé : le stock revient en arrière, RIEN n\'est écrit');
ok(db.returnSale(no2, [{ product_id: a.id, qty: 1 }], 'return').success, 'après la panne : le retour marche normalement');

// ---------- 3b) Raison du retour, produit abîmé, échange ----------
let exNo = '';
{
  const ST = await import('../src/utils/posStats');
  const sB = db.sellCart([{ product_id: a.id, qty: 2 }], a.sell_price_ar * 2);
  const noB = sB.sale!.no; exNo = noB;
  const qa1 = qtyOf(a.id), mvN = db.getStockMoves().length, cashN = db.getCash().length;
  const dmg = db.returnSale(noB, [{ product_id: a.id, qty: 1 }], 'return', { reason: 'Défaut', restock: false });
  ok(dmg.success && dmg.amount === a.sell_price_ar && qtyOf(a.id) === qa1 && db.getStockMoves().length === mvN + 2 && db.getCash().length === cashN + 1, 'produit abîmé : le client est remboursé, le stock ne remonte pas (une entrée + une sortie), une ligne d\'argent');
  const lossMove = db.getStockMoves().find(m => m.type === 'out' && (m.note || '').startsWith('Perte retour '));
  ok(!!lossMove && lossMove!.note === `Perte retour ${noB} · Défaut` && P.parseSaleNote(lossMove!.note) === null, 'produit abîmé : la sortie « Perte retour V-… · Défaut » est écrite et n\'est pas une vente');
  ok(db.getCash()[0].note.includes('Défaut') && P.parseSaleNote(db.getCash()[0].note)?.kind === 'return', 'la raison est gardée dans l\'argent, qui reste lu comme un retour');
  const ls = ST.lossSummary(db.getStockMoves(), db.getProducts(), '2000-01-01', '2100-01-01');
  ok(ls.rows.some(r => r.product.id === a.id && r.qty >= 1), '« Bénéfice et pertes » compte ce produit abîmé comme perte');
  ok(P.listSales(db.getStockMoves()).find(x => x.no === noB)?.state === 'partial', 'la vente reste « retour partiel » (la sortie de perte n\'est pas lue comme un retour)');
  // échange du reste (1 × a) contre 1 × b
  const need = Math.max(0, b.sell_price_ar - a.sell_price_ar);
  const qa2 = qtyOf(a.id), qb2 = qtyOf(b.id), mv2 = db.getStockMoves().length, cash2 = db.getCash().length;
  if (need > 0) {
    const short = db.exchangeSale(noB, [{ product_id: a.id, qty: 1 }], [{ product_id: b.id, qty: 1 }], need - 1);
    ok(!short.success && short.error === 'short' && db.getStockMoves().length === mv2 && db.getCash().length === cash2 && qtyOf(a.id) === qa2, 'échange avec un montant trop petit : refusé, RIEN n\'est écrit (le retour n\'est pas fait non plus)');
  }
  const bigQty = db.exchangeSale(noB, [{ product_id: a.id, qty: 1 }], [{ product_id: b.id, qty: 9999 }], 0);
  ok(!bigQty.success && db.getStockMoves().length === mv2 && db.getCash().length === cash2, 'échange vers un produit sans assez de stock : refusé, rien n\'est écrit');
  const ex = db.exchangeSale(noB, [{ product_id: a.id, qty: 1 }], [{ product_id: b.id, qty: 1 }], need, { reason: 'Le client change de produit' });
  ok(ex.success && ex.refund === a.sell_price_ar && ex.sale?.total === b.sell_price_ar, 'échange : rendu = prix de l\'ancien produit, nouvelle vente = prix du nouveau');
  ok(qtyOf(a.id) === qa2 + 1 && qtyOf(b.id) === qb2 - 1, 'échange : l\'ancien produit remonte, le nouveau sort');
  ok(db.getCash().length === cash2 + 2 && db.getStockMoves().length === mv2 + 2, 'échange : deux lignes d\'argent (rendu, encaissé) et deux mouvements');
  ok(P.listSales(db.getStockMoves()).find(x => x.no === noB)?.state === 'returned', 'après l\'échange : la vente d\'origine est « retournée »');
  ok(db.exchangeSale(noB, [{ product_id: a.id, qty: 1 }], [{ product_id: b.id, qty: 1 }], 99999).error === 'already', 'échanger deux fois la même ligne : refusé (déjà rendu)');
  ok(db.exchangeSale('V-20260101-999', [{ product_id: a.id, qty: 1 }], [{ product_id: b.id, qty: 1 }], 0).error === 'sale', 'échange d\'une vente inconnue : refusé');
}

// ---------- 4) Rôles ----------
db.enterDemo('employee');
ok(db.exchangeSale(exNo, [{ product_id: a.id, qty: 1 }], [{ product_id: b.id, qty: 1 }], 0).error === 'admin', 'un employé ne peut pas échanger (réservé au responsable)');
ok(db.returnSale(no2, [], 'cancel').error === 'admin' && db.returnSale(no2, [{ product_id: a.id, qty: 1 }], 'return').error === 'admin', 'un employé ne peut ni rendre ni annuler (réservé au responsable)');

// ---------- 5) Écran ----------
db.enterDemo('admin');
const s0 = db.sellCart([{ product_id: a.id, qty: 2 }, { product_id: b.id, qty: 1 }], a.sell_price_ar * 2 + b.sell_price_ar);
const noS = s0.sale!.no;
const ret = db.returnSale(noS, [{ product_id: a.id, qty: 1 }], 'return');
const fr = sales('fr'), en = sales('en');
ok(!bad(fr) && !bad(en) && fr.length > 800, 'l\'onglet s\'affiche en FR et EN sans NaN ni undefined');
ok(fr.includes('data-pos-sales') && fr.includes('data-pos-closing') && fr.includes(`data-pos-sale="${noS}"`), 'écran : clôture et la vente du jour (avec son numéro)');
ok(fr.includes('Clôture du jour') && fr.includes('Espèces attendues') && fr.includes('Copier le récapitulatif') && fr.includes('Retour partiel'), 'FR : clôture, espèces attendues, copier, état « Retour partiel »');
ok(en.includes('Day closing') && en.includes('Cash expected') && en.includes('Copy the summary') && en.includes('Partial return'), 'EN : mêmes éléments en anglais');
ok(!/Clôture|Espèces|Copier|Retour partiel|Aujourd/.test(en) && !/Day closing|Cash expected|Copy the summary|Partial return|Today/.test(fr), 'aucun libellé de l\'autre langue');
const cl2 = P.dayClosing(db.getCash(), today);
ok(fr.includes(`${cl2.expectedCash.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} Ar`), 'les espèces attendues affichées = le calcul de la clôture');
ok(/Aujourd'hui · \d\d\/\d\d\/\d{4}/.test(fr) && /Today · \d\d\/\d\d\/\d{4}/.test(en), 'jour affiché (aujourd\'hui) en jj/mm/aaaa');
ok(fr.includes('aria-label="Jour précédent"') && /aria-label="Jour suivant"[^>]*disabled|disabled[^>]*aria-label="Jour suivant"/.test(fr), 'jour suivant désactivé aujourd\'hui (pas de futur)');
ok((fr.match(/min-h-\[44px\]/g) || []).length >= 3 && fr.includes('min-h-[56px]'), 'cibles tactiles : 44 px et 56 px');
const pg = page('fr'), pgEn = page('en');
ok(pg.includes('data-pos-tabs') && pg.includes('>Ventes<') && pg.includes('>Vente<') && pgEn.includes('>Sales<') && pgEn.includes('>Sale<'), 'la page Caisse a les deux onglets « Vente » et « Ventes du jour » (FR et EN)');
ok(pg.includes('aria-selected="true"') && /data-pos-tab="sell"/.test(pg) && pg.includes('Encaisser') && !pg.includes('data-pos-closing'), 'au départ : onglet « Vente » (ticket, Encaisser), la clôture est dans l\'autre onglet');

// ---------- 6) Câblage et guide ----------
const pageSrc = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8'), salesSrc = fs.readFileSync('src/components/pos/PosSales.tsx', 'utf8'), guide = fs.readFileSync('scripts/make-guide.ts', 'utf8');
ok(/<PosSales t=\{t\} lang=\{l\}/.test(pageSrc) && /useState<'sell' \| 'sales'( \| 'credits')?>/.test(pageSrc), 'PosPage : onglets Vente / Ventes du jour (et Crédits si le réglage est allumé), le ticket reste en place');
ok(/db\.returnSale\(/.test(salesSrc) && /createSaleLock/.test(salesSrc) && /askConfirm/.test(salesSrc), 'PosSales : écrit par db.returnSale, verrou contre le double toucher, confirmation avant d\'écrire');
ok(/components\/pos\/PosSales\.tsx/.test(guide) && /utils\/posSales\.ts/.test(guide), 'guide : les nouveaux fichiers sont listés');
ok(!/prévus \(C4, C5\)/.test(fs.readFileSync('src/utils/siteKnowledge.ts', 'utf8')), 'guide : la fiche Caisse ne dit plus que les retours sont « prévus »');
ok(calls === 0, `aucun appel réseau (${calls})`);
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
