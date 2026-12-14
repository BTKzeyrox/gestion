// Contrôle de la Caisse, étape C1 (règles pures `src/utils/pos.ts`), sans réseau ni écran.
// Il vérifie aussi que le VRAI serveur (blocs CASH et STOCK extraits de df-api) garde les écritures d'une vente telles quelles.
// Lancer : npm run check:pos
import fs from 'node:fs';
import { join } from 'node:path';
import { transformSync } from 'esbuild';
import * as P from '../src/utils/pos';
import { checkDraft } from '../src/utils/finance';
import { checkMoveDraft, quantities } from '../src/utils/stock';
import type { CashEntry, Product, StockMove } from '../src/types';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };

const prod = (id: string, name: string, sell: number, unit = 'unité', category = '', buy = 0): Product => ({ id, name, category, unit, buy_price_ar: buy, sell_price_ar: sell, alert_threshold: 0 });
const PRODUCTS: Product[] = [
  prod('p1', 'Lait concentré', 3500, 'boîte', 'Épicerie'),
  prod('p2', 'Lait en poudre', 12000, 'sachet', 'Épicerie'),
  prod('p3', 'Riz', 2800, 'kg', 'Épicerie'),
  prod('p4', 'Huile végétale', 9000, 'litre', 'Épicerie'),
  prod('p5', 'Éponge', 500, 'unité', 'Ménage'),
  prod('p6', 'Savon épuisé', 1500, 'unité', 'Ménage'),
  prod('p7', 'Cadeau sans prix', 0, 'unité', ''),
];
const mv = (id: string, product_id: string, type: 'in' | 'out' | 'adjust', qty: number, date: string, note = ''): StockMove => ({ id, product_id, type, qty, date, note });
let MOVES: StockMove[] = [
  mv('m1', 'p1', 'in', 20, '2026-11-01'), mv('m2', 'p2', 'in', 5, '2026-11-01'), mv('m3', 'p3', 'in', 50, '2026-11-01'), mv('m4', 'p4', 'in', 10, '2026-11-01'),
  mv('m5', 'p5', 'in', 100, '2026-11-01'), mv('m6', 'p6', 'in', 2, '2026-11-01'), mv('m7', 'p6', 'out', 2, '2026-11-02'), mv('m8', 'p7', 'in', 4, '2026-11-01'),
];
let QTY = quantities(PRODUCTS, MOVES);
const cleanMove = (m: Parameters<typeof checkMoveDraft>[0]) => { const c = checkMoveDraft(m); if (!c.ok) throw new Error(`mouvement refusé : ${c.error}`); return c.clean; };
const byId = (id: string) => PRODUCTS.find(p => p.id === id)!;

// ---------- 1) Recherche ----------
const names = (q: string) => P.searchProducts(PRODUCTS, QTY, q).map(h => h.product.id).join();
ok(P.normalize('  Lait  CONCENTRÉ ') === 'lait concentre', 'normalize : majuscules, accents et espaces ignorés');
ok(names('lait') === 'p1,p2', 'recherche « lait » : les deux laits, par ordre alphabétique');
ok(names('CONCENTRE') === 'p1', 'recherche sans accent ni majuscule : « CONCENTRE » trouve « Lait concentré »');
ok(names('lait conc') === 'p1', 'recherche « lait conc » trouve « Lait concentré »');
ok(names('conc lait') === 'p1', 'l\'ordre des mots ne compte pas (« conc lait »)');
ok(names('on') === 'p3,p5' || names('on').split(',').includes('p5'), 'recherche au milieu d\'un mot : « on » trouve Éponge');
const rk = P.searchProducts(PRODUCTS, QTY, 'po');
ok(rk[0].product.id === 'p2' && rk[0].rank === 1 && rk.some(h => h.product.id === 'p5' && h.rank === 2), '« commence par » classé avant « contient » (Lait en poudre avant Éponge)');
ok(P.searchProducts(PRODUCTS, QTY, 'epicerie').every(h => h.rank === 3) && P.searchProducts(PRODUCTS, QTY, 'epicerie').length === 4, 'la catégorie aide en dernier recours (rang 3)');
ok(names('zzzz') === '', 'rien ne correspond : liste vide');
ok(P.searchProducts(PRODUCTS, QTY, '').length === PRODUCTS.length, 'recherche vide : tous les produits');
const sv = P.searchProducts(PRODUCTS, QTY, 'savon');
ok(sv.length === 1 && sv[0].empty && sv[0].qty === 0, 'un produit épuisé est gardé, marqué « épuisé »');
const eq = P.searchProducts([prod('a', 'Sel A', 100), prod('b', 'Sel B', 100)], new Map([['a', 0], ['b', 3]]), 'sel');
ok(eq[0].product.id === 'b', 'à rang égal, le produit en stock passe avant l\'épuisé');
ok(P.searchProducts(PRODUCTS, QTY, '', 3).length === 3, 'limite de résultats respectée');

// ---------- 2) Panier ----------
let cart: P.Cart = P.cartClear();
const add = (id: string, q: string | number = 1) => { const r = P.cartAdd(cart, byId(id), q); cart = r.cart; return r; };
ok(add('p1').ok && cart.length === 1 && cart[0].qty === 1, 'ajouter un produit : une ligne, quantité 1');
add('p1'); ok(cart.length === 1 && cart[0].qty === 2, 'le même produit s\'additionne (+1), jamais deux lignes');
ok(add('p5', 3).ok && cart.length === 2, 'ajouter avec une quantité (3 éponges)');
ok(!add('p1', 1.5).ok && cart.find(l => l.product_id === 'p1')!.qty === 2, 'quantité décimale refusée pour une boîte (rien ne change)');
ok(add('p3', '1,5').ok && cart.find(l => l.product_id === 'p3')!.qty === 1.5, 'quantité décimale permise pour le kg (« 1,5 » avec virgule)');
ok(add('p4', 0.25).ok && cart.find(l => l.product_id === 'p4')!.qty === 0.25, 'quantité décimale permise pour le litre');
ok(add('p3', 0.333).ok && cart.find(l => l.product_id === 'p3')!.qty === 1.83, 'quantité arrondie à 2 décimales (1,5 + 0,33)');
for (const bad of [0, -1, NaN, Infinity, '', 'abc', P.cleanQty(byId('p1'), 0) as any]) ok(P.cleanQty(byId('p1'), bad as any) === null, `quantité refusée : ${String(bad)}`);
ok(P.cleanQty(byId('p1'), 1_000_000_001) === null && P.cleanQty(byId('p1'), 1_000_000_000) === 1_000_000_000, 'jamais au-delà de MAX_QTY');
const before = JSON.stringify(cart);
ok(!P.cartAdd([{ product_id: 'p1', qty: 1_000_000_000 }], byId('p1'), 1).ok, 'la somme ne dépasse jamais MAX_QTY');
let r = P.cartSetQty(cart, byId('p5'), 10); cart = r.cart;
ok(r.ok && cart.find(l => l.product_id === 'p5')!.qty === 10, 'changer la quantité au clavier (10 éponges)');
r = P.cartSetQty(cart, byId('p5'), 0);
ok(!r.ok && JSON.stringify(r.cart) === JSON.stringify(cart), 'quantité 0 au clavier refusée, le panier ne change pas');
ok(!P.cartSetQty(cart, byId('p2'), 1).ok, 'changer la quantité d\'un produit absent du panier : refusé');
r = P.cartStep(cart, byId('p5'), -1); cart = r.cart;
ok(r.ok && cart.find(l => l.product_id === 'p5')!.qty === 9, 'bouton « − » : 10 → 9');
let one: P.Cart = [{ product_id: 'p5', qty: 1 }];
ok(P.cartStep(one, byId('p5'), -1).cart.length === 0, 'bouton « − » à 1 : la ligne disparaît');
ok(P.cartStep([], byId('p5'), 1).cart[0].qty === 1, 'bouton « + » sur un produit absent : l\'ajoute');
r = P.cartRemove(cart, 'p5'); cart = r.cart;
ok(r.ok && !cart.some(l => l.product_id === 'p5'), 'retirer une ligne (la croix)');
ok(!P.cartRemove(cart, 'zzz').ok, 'retirer une ligne inconnue : refusé sans casser');
ok(P.cartClear().length === 0 && before.length > 0, 'vider le panier');

// ---------- 3) Totaux ----------
cart = [{ product_id: 'p1', qty: 2 }, { product_id: 'p3', qty: 1.5 }, { product_id: 'p5', qty: 3 }];
ok(P.cartTotal(cart, PRODUCTS) === 7000 + 4200 + 1500, 'total = 12 700 Ar (2×3500 + 1,5×2800 + 3×500)');
ok(P.cartTotal([{ product_id: 'p3', qty: 0.33 }], PRODUCTS) === 924, 'total arrondi à l\'Ar entier (0,33 kg × 2800 = 924)');
ok(P.cartTotal([{ product_id: 'p3', qty: 0.17 }, { product_id: 'p3x', qty: 5 }], PRODUCTS) === 476, 'produit inconnu : compte 0, aucun NaN');
ok(P.cartTotal([], PRODUCTS) === 0 && P.cartCount(cart) === 6.5, 'panier vide = 0 ; nombre d\'articles = 6,5');
ok(P.lineTotal(0.5, 1001) === 501, 'ligne : arrondi comme Math.round (0,5 × 1001 = 500,5 → 501)');

// ---------- 4) Espèces ----------
ok(JSON.stringify(P.changeDue(12700, 20000)) === '{"ok":true,"change":7300}', 'monnaie à rendre : 20 000 − 12 700 = 7 300');
ok(JSON.stringify(P.changeDue(12700, '12 700')) === '{"ok":true,"change":0}', 'montant exact tapé avec espace : rien à rendre');
ok(JSON.stringify(P.changeDue(12700, 12000)) === '{"ok":false,"error":"short"}', 'reçu plus petit que le total : refusé (short)');
for (const bad of ['', 'abc', NaN, -5, Infinity]) ok(P.changeDue(100, bad as any).ok === false && (P.changeDue(100, bad as any) as any).error === 'received', `montant reçu invalide refusé : ${String(bad)}`);
ok(!('quickAmounts' in P), 'les anciens boutons « montants ronds » (39 000, 50 000…) n\'existent plus : remplacés par les vraies coupures (posCash.ts, check:pos-cash)');

// ---------- 5) Stock ----------
ok(P.stockProblems([{ product_id: 'p1', qty: 20 }], QTY).length === 0, 'vendre tout le stock (20 sur 20) : permis');
const pr = P.stockProblems([{ product_id: 'p1', qty: 21 }, { product_id: 'p2', qty: 1 }, { product_id: 'p6', qty: 1 }], QTY);
ok(pr.length === 2 && pr[0].product_id === 'p1' && pr[0].have === 20 && pr[0].want === 21 && pr[1].product_id === 'p6', 'vente sous zéro refusée : p1 (21 sur 20) et p6 (épuisé) signalés');
ok(P.stockProblems([{ product_id: 'p1', qty: 999 }], QTY, true).length === 0, 'réglage « vendre sous zéro » (plus tard) : plus de refus');

// ---------- 6) Numéros et notes ----------
ok(JSON.stringify(P.parseSaleNote('Vente V-20261129-004 · prix 1500')) === '{"kind":"sale","no":"V-20261129-004","price":1500}', 'note de vente lue (numéro + prix)');
ok(P.parseSaleNote('Retour V-20261129-004')?.kind === 'return' && P.parseSaleNote('Annulation V-20261129-004 · prix 12')?.kind === 'cancel', 'notes de retour et d\'annulation lues');
for (const note of ['Entrée du fournisseur', '', 'Vente sans numéro', 'vente V-20261129-004', 'Inventaire V-20261129-004', undefined, null]) ok(P.parseSaleNote(note) === null, `autre note ignorée : ${JSON.stringify(note)}`);
ok(P.nextSaleNumber('2026-11-29', []) === 'V-20261129-001', 'premier numéro du jour : 001');
const notes = [{ note: 'Vente V-20261129-001 · prix 5' }, { note: 'Vente V-20261129-007 · prix 5' }, { note: 'Vente V-20261128-099 · prix 5' }, { note: 'autre chose' }];
ok(P.nextSaleNumber('2026-11-29', notes) === 'V-20261129-008', 'numéro suivant = le plus grand du jour + 1 (008) ; un autre jour ne compte pas');
ok(P.nextSaleNumber('2026-11-29', [], [{ note: 'Vente V-20261129-012 · 2 articles' }]) === 'V-20261129-013', 'les numéros écrits dans l\'argent comptent aussi');
ok(P.nextSaleNumber('2026-11-30', notes) === 'V-20261130-001', 'nouveau jour : on repart de 001');
ok(P.nextSaleNumber('2026-11-29', [{ note: 'Vente V-20261129-999 · prix 1' }]) === 'V-20261129-1000', 'au-delà de 999 : 4 chiffres, sans doublon');

// ---------- 7) Fabrication d'une vente ----------
const NOW = '2026-11-29';
const sale = (c: P.Cart, extra: Partial<P.SaleInput> = {}) => P.buildSale({ cart: c, products: PRODUCTS, qty: QTY, date: NOW, no: 'V-20261129-001', received: 20000, ...extra });
const s1 = sale(cart);
ok(s1.ok === true, 'vente valide acceptée');
if (s1.ok) {
  ok(s1.total === 12700 && s1.received === 20000 && s1.change === 7300 && s1.count === 6.5, 'total 12 700, reçu 20 000, à rendre 7 300, 6,5 articles');
  ok(s1.moves.length === 3 && s1.moves.every(m => m.type === 'out' && m.date === NOW), 'un mouvement « sortie » par ligne');
  ok(s1.moves[0].note === 'Vente V-20261129-001 · prix 3500' && s1.moves[1].qty === 1.5, 'la note de chaque ligne porte le numéro et le prix du jour');
  ok(s1.cash.kind === 'in' && s1.cash.category === 'Ventes' && s1.cash.amount === 12700 && s1.cash.note === 'Vente V-20261129-001 · 6.5 articles', 'une seule entrée d\'argent « Ventes » du total');
  ok(s1.moves.every(m => checkMoveDraft(m).ok) && checkDraft(s1.cash).ok, 'les écritures passent les règles du site (checkMoveDraft, checkDraft)');
  // le VRAI serveur
  const src = fs.readFileSync(join(process.cwd(), 'supabase/functions/df-api/index.ts'), 'utf8');
  const mc = /\/\/ ===== BEGIN CASH[^\n]*\n([\s\S]*?)\/\/ ===== END CASH =====/.exec(src);
  const ms = /\/\/ ===== BEGIN STOCK[^\n]*\n([\s\S]*?)\/\/ ===== END STOCK =====/.exec(src);
  ok(!!mc && !!ms, 'blocs « CASH » et « STOCK » trouvés dans le serveur');
  const srv = new Function(`${transformSync(mc![1], { loader: 'ts' }).code}\n${transformSync(ms![1], { loader: 'ts' }).code}\nreturn { cleanCash, cleanStockMove };`)() as { cleanCash: (r: any, e: any, me: string, now: string) => any; cleanStockMove: (r: any, e: any, me: string, now: string) => any };
  const okMoves = s1.moves.every((m, i) => { const c = checkMoveDraft(m); if (!c.ok) return false; const x = srv.cleanStockMove({ id: `mv${i}`, ...c.clean }, undefined, 'admin-1', NOW); return x.ok && x.save.type === 'out' && x.save.qty === c.clean.qty && x.save.note === m.note && !!P.parseSaleNote(x.save.note); });
  ok(okMoves, 'le serveur garde chaque mouvement de vente tel quel (type, quantité, note avec numéro et prix)');
  const cc = checkDraft(s1.cash);
  const xc = cc.ok ? srv.cleanCash({ id: 'c1', ...cc.clean }, undefined, 'admin-1', NOW) : null;
  ok(!!xc && xc.ok && xc.save.kind === 'in' && xc.save.category === 'Ventes' && xc.save.amount_ar === 12700 && P.parseSaleNote(xc.save.note)?.no === 'V-20261129-001', 'le serveur garde l\'entrée d\'argent (catégorie « Ventes », montant, numéro)');
}
ok(!sale([]).ok && (sale([]) as any).error === 'empty', 'panier vide refusé');
ok((sale([{ product_id: 'p1', qty: 1 }, { product_id: 'zzz', qty: 1 }]) as any).error === 'product', 'produit inconnu refusé');
const fr = sale([{ product_id: 'p7', qty: 1 }]) as any;
ok(fr.ok === false && fr.error === 'price' && fr.ids[0] === 'p7', 'produit sans prix de vente refusé (error price, produit cité)');
const st = sale([{ product_id: 'p1', qty: 21 }]) as any;
ok(st.ok === false && st.error === 'stock' && st.ids[0] === 'p1', 'stock insuffisant refusé (error stock, produit cité)');
ok((sale([{ product_id: 'p1', qty: 21 }], { allowBelowZero: true, received: 100000 }) as any).ok === true, 'avec « vendre sous zéro » : accepté');
ok((sale(cart, { received: 100 }) as any).error === 'short' && (sale(cart, { received: 'x' }) as any).error === 'received', 'montant reçu trop petit : short ; illisible : received');
ok((sale(cart, { date: '2026-02-30' }) as any).error === 'date' && (sale(cart, { no: 'V-1' }) as any).error === 'date', 'date fausse ou numéro faux refusés');
ok((sale(cart) as any).ok && JSON.stringify(cart) === JSON.stringify([{ product_id: 'p1', qty: 2 }, { product_id: 'p3', qty: 1.5 }, { product_id: 'p5', qty: 3 }]), 'fabriquer une vente ne change pas le panier d\'origine');

// ---------- 8) Ventes reconstruites, retour, annulation ----------
const apply = (s: Extract<P.SaleResult, { ok: true }>, when = NOW): void => { s.moves.forEach((m, i) => MOVES.push({ id: `s${MOVES.length}${i}`, ...cleanMove(m), created_at: `${when}T08:00:0${i}Z` } as StockMove)); QTY = quantities(PRODUCTS, MOVES); };
const CASH: CashEntry[] = [];
const pushCash = (c: P.SaleResult & { ok: true }): void => { const cc = checkDraft(c.cash); if (cc.ok) CASH.push({ id: `c${CASH.length}`, ...cc.clean } as CashEntry); };
if (s1.ok) { apply(s1); pushCash(s1); }
ok(QTY.get('p1') === 18 && QTY.get('p3') === 48.5 && QTY.get('p5') === 97, 'après la vente : stock 18 (boîtes), 48,5 (kg), 97 (éponges)');
let list = P.listSales(MOVES);
ok(list.length === 1 && list[0].no === 'V-20261129-001' && list[0].total === 12700 && list[0].state === 'ok' && list[0].lines.length === 3, 'la vente se reconstruit : numéro, total 12 700, état « ok », 3 lignes');
ok(list[0].lines.every(l => l.remaining === l.qty && l.returned === 0), 'rien retourné : le reste retournable = tout');
ok(P.listSales(MOVES.filter(m => !P.parseSaleNote(m.note))).length === 0, 'sans mouvement numéroté : aucune vente (les entrées normales sont ignorées)');

const rt = P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }, { product_id: 'p3', qty: 0.5 }], date: NOW, kind: 'return' });
ok(rt.ok === true, 'retour partiel accepté');
if (rt.ok) {
  ok(rt.amount === 3500 + 1400 && rt.moves.length === 2 && rt.moves.every(m => m.type === 'in'), 'retour : 1 boîte + 0,5 kg = 4 900 Ar rendus ; mouvements « entrée »');
  ok(rt.cash.kind === 'out' && rt.cash.category === 'Retour client' && rt.cash.amount === 4900 && rt.cash.note === 'Retour V-20261129-001 · 2 lignes', 'sortie d\'argent « Retour client » du montant rendu');
  ok(rt.moves.every(m => checkMoveDraft(m).ok) && checkDraft(rt.cash).ok, 'les écritures du retour passent les règles du site');
  rt.moves.forEach((m, i) => MOVES.push({ id: `r${i}`, ...cleanMove(m), created_at: `${NOW}T09:00:0${i}Z` } as StockMove)); QTY = quantities(PRODUCTS, MOVES);
  const c = checkDraft(rt.cash); if (c.ok) CASH.push({ id: 'cr', ...c.clean } as CashEntry);
}
list = P.listSales(MOVES);
const l1 = list[0].lines.find(l => l.product_id === 'p1')!, l3 = list[0].lines.find(l => l.product_id === 'p3')!;
ok(list[0].state === 'partial' && l1.remaining === 1 && l3.remaining === 1 && list[0].returnedAmount === 4900 && QTY.get('p1') === 19, 'après le retour : état « partiel », reste 1 boîte et 1 kg, stock remonté à 19');
ok(P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 2 }], date: NOW, kind: 'return' }).ok === false, 'retourner plus que le reste retournable : refusé');
ok((P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }, { product_id: 'p1', qty: 1 }], date: NOW, kind: 'return' }) as any).error === 'sale', 'la même ligne deux fois dans un retour : refusé');
{ // raison du retour et produit abîmé (le stock ne remonte pas ; une sortie « Perte retour » compte comme perte)
  const dm = P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }], date: NOW, kind: 'return', reason: '  Produit   abîmé ', restock: false });
  ok(dm.ok === true && dm.moves.length === 2 && dm.moves[0].type === 'in' && dm.moves[1].type === 'out' && dm.moves[1].qty === 1 && dm.moves[1].product_id === 'p1', 'produit abîmé : une entrée (le retour) ET une sortie de même quantité (le stock net ne bouge pas)');
  ok(dm.ok === true && dm.moves[1].note === 'Perte retour V-20261129-001 · Produit abîmé' && P.parseSaleNote(dm.moves[1].note) === null, 'produit abîmé : la note « Perte retour… » n\'est pas une note de vente (elle compte comme perte, jamais comme vente ou retour)');
  ok(dm.ok === true && dm.amount === 3500 && dm.cash.note === 'Retour V-20261129-001 · 1 ligne · Produit abîmé' && P.parseSaleNote(dm.cash.note)?.kind === 'return', 'produit abîmé : le client est quand même remboursé ; la raison est gardée dans la note de l\'argent, qui reste lisible comme un retour');
  ok(dm.ok === true && dm.moves.every(m => checkMoveDraft(m).ok), 'produit abîmé : les écritures passent les règles du site');
  const dn = P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }], date: NOW, kind: 'return' });
  ok(dn.ok === true && dn.moves.length === 1 && dn.cash.note === 'Retour V-20261129-001 · 1 ligne', 'sans raison ni « produit abîmé » : comme avant (une entrée, même note)');
  const dl = P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }, { product_id: 'p3', qty: 0.5 }], date: NOW, kind: 'return', restock: false });
  ok(dl.ok === true && dl.moves.length === 4 && dl.cash.note === 'Retour V-20261129-001 · 2 lignes', 'plusieurs lignes abîmées : « 2 lignes » (on compte les lignes rendues, pas les mouvements)');
}
ok((P.buildReturn({ sale: list[0], picks: [{ product_id: 'p2', qty: 1 }], date: NOW, kind: 'return' }) as any).error === 'sale', 'retourner un produit qui n\'est pas dans la vente : refusé');
ok((P.buildReturn({ sale: list[0], picks: [], date: NOW, kind: 'return' }) as any).error === 'empty' && (P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 0 }], date: NOW, kind: 'return' }) as any).error === 'empty', 'retour sans ligne ou à 0 : refusé');
ok((P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }], date: 'x', kind: 'return' }) as any).error === 'date', 'retour avec une date fausse : refusé');
const price = P.listSales(MOVES)[0].lines[0].price;
PRODUCTS.find(p => p.id === 'p1')!.sell_price_ar = 9999; // le prix change APRÈS la vente
const rt2 = P.buildReturn({ sale: P.listSales(MOVES)[0], picks: [{ product_id: 'p1', qty: 1 }], date: NOW, kind: 'return' });
ok(price === 3500 && rt2.ok && rt2.amount === 3500, 'le retour rend le prix du jour de la vente (3 500), pas le prix actuel (9 999)');
PRODUCTS.find(p => p.id === 'p1')!.sell_price_ar = 3500;

const cx = P.buildReturn({ sale: P.listSales(MOVES)[0], picks: [], date: NOW, kind: 'cancel' });
ok(cx.ok === true, 'annulation de ce qui reste : acceptée');
if (cx.ok) {
  ok(cx.amount === 12700 - 4900 && cx.moves.length === 3 && cx.moves.every(m => (m.note || '').startsWith('Annulation V-20261129-001')) && (cx.cash.note || '').startsWith('Annulation V-20261129-001'), 'annulation : rend le reste (7 800 Ar), notes « Annulation V-… »');
  cx.moves.forEach((m, i) => MOVES.push({ id: `x${i}`, ...cleanMove(m), created_at: `${NOW}T10:00:0${i}Z` } as StockMove)); QTY = quantities(PRODUCTS, MOVES);
  const c = checkDraft(cx.cash); if (c.ok) CASH.push({ id: 'cx', ...c.clean } as CashEntry);
}
list = P.listSales(MOVES);
ok(list[0].state === 'cancelled' && list[0].lines.every(l => l.remaining === 0) && list[0].returnedAmount === 12700, 'après l\'annulation : état « cancelled », tout rendu (12 700)');
ok(QTY.get('p1') === 20 && QTY.get('p3') === 50 && QTY.get('p5') === 100, 'le stock est revenu exactement au départ (20, 50, 100)');
ok((P.buildReturn({ sale: list[0], picks: [], date: NOW, kind: 'cancel' }) as any).error === 'already' && (P.buildReturn({ sale: list[0], picks: [{ product_id: 'p1', qty: 1 }], date: NOW, kind: 'return' }) as any).error === 'already', 'une vente déjà annulée ne peut plus l\'être ni être retournée');
ok(P.listSales([mv('z', 'p1', 'in', 1, NOW, 'Retour V-20261129-777')]).length === 0, 'un retour dont la vente n\'existe pas est ignoré');
// Retour complet par les lignes (état « returned », pas « cancelled »)
const s2 = sale([{ product_id: 'p5', qty: 2 }], { no: 'V-20261129-002', received: 1000 });
if (s2.ok) apply(s2);
const full = P.buildReturn({ sale: P.listSales(MOVES).find(s => s.no === 'V-20261129-002')!, picks: [{ product_id: 'p5', qty: 2 }], date: NOW, kind: 'return' });
if (full.ok) full.moves.forEach((m, i) => MOVES.push({ id: `f${i}`, ...cleanMove(m), created_at: `${NOW}T11:00:00Z` } as StockMove));
ok(P.listSales(MOVES).find(s => s.no === 'V-20261129-002')!.state === 'returned', 'tout retourné par les lignes : état « returned »');
const ordered = [mv('a', 'p5', 'out', 1, '2026-11-20', 'Vente V-20261120-001 · prix 500'), mv('b', 'p5', 'out', 1, '2026-11-27', 'Vente V-20261127-001 · prix 500')];
ok(P.listSales(ordered).map(s => s.no).join() === 'V-20261127-001,V-20261120-001', 'liste des ventes : les plus récentes d\'abord');

// ---------- 9) Clôture du jour ----------
const cl = P.dayClosing(CASH, NOW);
ok(cl.sales === 1 && cl.total === 12700 && cl.returns === 12700 && cl.net === 0 && cl.expectedCash === 0, 'clôture du jour : 1 vente 12 700, retours 12 700 (retour + annulation), net 0');
const CASH2: CashEntry[] = [
  { id: '1', kind: 'in', category: 'Ventes', amount_ar: 5000, date: NOW, note: 'Vente V-20261129-010 · 2 articles' },
  { id: '2', kind: 'in', category: 'Ventes', amount_ar: 3000, date: NOW, note: 'Vente V-20261129-011 · 1 article' },
  { id: '3', kind: 'out', category: 'Retour client', amount_ar: 1000, date: NOW, note: 'Retour V-20261128-005 · 1 ligne' }, // vente d'hier, retour d'aujourd'hui
  { id: '4', kind: 'in', category: 'Paiement client', amount_ar: 99999, date: NOW, note: 'facture' },
  { id: '5', kind: 'in', category: 'Ventes', amount_ar: 777, date: '2026-11-28', note: 'Vente V-20261128-005 · 1 article' },
  { id: '6', kind: 'out', category: 'Achats', amount_ar: 4444, date: NOW, note: 'Stock : riz' },
] as CashEntry[];
const c2 = P.dayClosing(CASH2, NOW);
ok(c2.sales === 2 && c2.total === 8000 && c2.returns === 1000 && c2.net === 7000 && c2.expectedCash === 7000, 'clôture : 2 ventes (8 000), retour d\'une vente d\'hier compté aujourd\'hui (1 000), net 7 000 ; achats et factures ignorés');
ok(P.dayClosing([], NOW).sales === 0 && P.dayClosing(CASH2, '2026-11-28').total === 777, 'clôture : jour sans vente = zéro ; un autre jour ne se mélange pas');

// ---------- 10) Double toucher ----------
const lock = P.createSaleLock();
ok(lock.take() === true && lock.take() === false && lock.busy(), 'double toucher : la deuxième prise est refusée');
lock.release();
ok(lock.take() === true && !P.createSaleLock().busy(), 'après la fin de la vente, une nouvelle vente est possible ; chaque verrou est indépendant');


// ---------- 11) Calculatrice ----------
const run = (keys: string): P.CalcState => [...keys].reduce((st, k) => P.calcPress(st, k as P.CalcKey), P.calcInitial());
const shown = (keys: string): string => run(keys).display;
ok(shown('12+5=') === '17' && shown('9-4=') === '5' && shown('6×7=') === '42' && shown('20÷4=') === '5', 'calculatrice : + − × ÷ de base');
ok(shown('0,1+0,2=') === '0,3' && shown('1,1×3=') === '3,3', 'calculatrice : 0,1 + 0,2 = 0,3 (pas 0,30000000000000004)');
ok(shown('1÷3=') === '0,3333333333', 'calculatrice : 1 ÷ 3 arrondi sans bruit');
ok(shown('2+3×4=') === '20', 'calculatrice « de poche » : 2 + 3 × 4 = 20 (chaque opération part tout de suite)');
ok(shown('200+10%=') === '220' && shown('200-10%=') === '180' && shown('200×10%=') === '20' && shown('50%') === '0,5', 'calculatrice : pourcentage (200 + 10 % = 220 ; 200 × 10 % = 20 ; 50 % = 0,5)');
ok(shown('5+×3=') === '15', 'calculatrice : changer d\'opération (5 + × 3 = 15)');
ok(shown('3+=') === '6' && shown('7=') === '7', 'calculatrice : « 3 + = » donne 6 ; « = » seul ne change rien');
ok(shown('2+3=×2=') === '10', 'calculatrice : on continue avec le résultat (2 + 3 = × 2 = 10)');
ok(shown('2+3=4') === '4', 'calculatrice : un chiffre après « = » repart d\'un nouveau calcul');
ok(shown('3-5=') === '-2' && shown('3-5=+2=') === '0' && shown('0-0=') === '0', 'calculatrice : résultats négatifs et zéro propres (jamais « -0 »)');
const dz = run('5÷0=');
ok(dz.error && dz.display === 'Erreur' && !/NaN|Infinity/.test(dz.display), 'calculatrice : division par zéro = « Erreur », jamais NaN ni Infinity');
ok(shown('5÷0=7') === '7' && !run('5÷0=7').error, 'calculatrice : après une erreur, la touche suivante repart de zéro');
ok(run('999999999999×999999999999=').error, 'calculatrice : un résultat trop grand = « Erreur »');
ok(shown('007') === '7' && shown('0') === '0' && shown(',5') === '0,5' && shown('1,,5') === '1,5' && shown('1,5,5') === '1,55', 'calculatrice : zéros du début, virgule au début, virgule en double');
ok(shown('123⌫') === '12' && shown('5⌫') === '0' && shown('⌫') === '0' && shown('12+⌫') === '12' && shown('1,5⌫⌫') === '1', 'calculatrice : effacer un chiffre (⌫), sans casser le résultat affiché');
ok(shown('12+5C') === '0' && run('12+5C').op === null && run('12+5C').acc === null, 'calculatrice : C remet tout à zéro');
ok(shown('1'.repeat(25)).length === 15, 'calculatrice : au plus 15 chiffres');
const before2 = JSON.stringify(P.calcInitial());
P.calcPress(P.calcInitial(), '5');
ok(JSON.stringify(P.calcInitial()) === before2, 'calculatrice : l\'ancien état n\'est jamais modifié');
ok(P.calcToAmount(run('12,5=')) === '13' && P.calcToAmount(run('12,5+0=')) === '13' && P.calcToAmount(run('2500+500=')) === '3000', 'calculatrice : « Utiliser » donne un montant entier en Ar (12,5 → 13)');
ok(P.calcToAmount(run('5÷0=')) === null && P.calcToAmount(run('3-5=')) === null, 'calculatrice : erreur ou négatif : pas de montant à utiliser');
ok(P.calcFormat(NaN) === null && P.calcFormat(Infinity) === null && P.calcFormat(1e15) === null && P.calcFormat(-0) === '0' && P.calcFormat(1234.5) === '1234,5', 'calculatrice : formatage sûr (NaN, Infinity, trop grand, -0)');
for (const [keys, expect] of [['0,1+0,7=', '0,8'], ['19,99×3=', '59,97'], ['100-33,3=', '66,7'], ['7÷2=', '3,5']] as const) ok(shown(keys) === expect, `calculatrice : ${keys} = ${expect}`);

// ---------- C7 : recherche par code produit (scanner) ----------
const CODED: Product[] = [
  { ...prod('c1', 'Lait concentré', 3500, 'boîte'), code: '3760123456789' },
  { ...prod('c2', 'Riz', 2800, 'kg'), code: 'RIZ-01' },
  { ...prod('c3', 'Savon 3760123456789', 1500), code: '' },
  prod('c4', 'Stylo', 500),
];
const cq = new Map<string, number>([['c1', 5], ['c2', 0], ['c3', 3], ['c4', 9]]);
const byCode = (q: string) => P.searchProducts(CODED, cq, q);
ok(byCode('3760123456789')[0].product.id === 'c1' && byCode('3760123456789')[0].byCode === true, 'code exact : le produit du code passe en premier (byCode)');
ok(byCode('3760123456789')[1]?.product.id === 'c3' && !byCode('3760123456789')[1].byCode, 'code exact : un produit dont le NOM contient ce texte vient après');
ok(byCode('riz-01')[0].product.id === 'c2' && byCode('RIZ-01')[0].product.id === 'c2', 'code exact : majuscules ignorées');
ok(byCode('  RIZ-01  ')[0].product.id === 'c2', 'code exact : espaces autour ignorés (le scanner peut en ajouter)');
ok(byCode('RIZ-0').every(h => !h.byCode), 'code partiel : jamais pris pour un code (seul le code EXACT compte)');
ok(byCode('RIZ-01')[0].empty === true && byCode('RIZ-01')[0].byCode === true, 'code exact : un produit épuisé reste trouvé et marqué épuisé');
ok(byCode('riz').some(h => h.product.id === 'c2' && !h.byCode), 'le nom continue de marcher pour un produit qui a un code');
ok(P.searchProducts(CODED, cq, 'stylo')[0].product.id === 'c4', 'un produit sans code se cherche toujours par son nom');
ok(P.searchProducts([{ ...prod('z', 'Zèbre', 100) }], new Map(), '')[0].byCode === undefined, 'recherche vide : pas de byCode');

// ---- numéro du produit dans sa zone : l'ordre habituel de la grille (zones, phase C) ----
{
  const zp = (id: string, name: string, order?: number): Product => ({ ...prod(id, name, 100), ...(order ? { zone_order: order } : {}) });
  const zq = new Map<string, number>([['a', 5], ['b', 5], ['c', 0], ['d', 5], ['e', 5]]); // c est épuisé
  const ZL = [zp('a', 'Zèbre'), zp('b', 'Abricot', 2), zp('c', 'Mangue', 1), zp('d', 'Banane'), zp('e', 'Citron', 2)];
  ok(P.searchProducts(ZL, zq, '').map(h => h.product.id).join('') === 'cbeda', 'sans recherche : les produits numérotés d\'abord (1, 2, 2 par nom), même épuisés ; puis le reste par nom');
  ok(P.searchProducts(ZL.map(({ zone_order, ...x }) => x as Product), zq, '').map(h => h.product.id).join('') === 'bdeac', 'sans aucun numéro : l\'ordre habituel (épuisés en dernier, puis par nom) ne change pas');
  ok(P.searchProducts(ZL, zq, 'a').map(h => h.product.id).join('') === P.searchProducts(ZL.map(({ zone_order, ...x }) => x as Product), zq, 'a').map(h => h.product.id).join(''), 'avec une recherche : la pertinence garde la main, les numéros ne changent rien');
  ok(P.searchProducts(ZL, zq, '', 60, [{ key: 'name', desc: false }]).map(h => h.product.id).join('') === 'bdeca', 'un tri choisi par la personne (nom, prix…) passe avant les numéros');
  ok(P.searchProducts([zp('x', 'X', 10000), zp('y', 'Y', 3)], new Map([['x', 1], ['y', 1]]), '').map(h => h.product.id).join('') === 'yx', 'un faux numéro (10000) est ignoré : le produit passe après les numérotés');
}

console.log(`\n${n - fails}/${n} contrôles OK`);
if (fails) { console.log(`${fails} ÉCHEC(S)`); process.exit(1); }
