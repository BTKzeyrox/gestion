// Contrôle du « plus vendu » de la Caisse (C13 / P3) : règles pures (src/utils/posBest.ts), tri « Plus vendus », badge sur la carte, branchement dans PosPage.
// Sans réseau ni écran. Lancer : npm run check:pos-best
import fs from 'node:fs';
import { bestSellers, bestKind, MIN_SOLD_PRODUCTS, type BestInfo } from '../src/utils/posBest';
import { searchProducts, type SaleView } from '../src/utils/pos';
import { toggleSortKey, sortHits, type PosSort } from '../src/utils/posSort';
import type { Product } from '../src/types';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const J = (x: unknown) => JSON.stringify(x);

const prod = (id: string, name: string, sell: number): Product => ({ id, name, category: '', unit: 'unité', buy_price_ar: 0, sell_price_ar: sell, alert_threshold: 0 });
const A = prod('a', 'Riz', 1000), B = prod('b', 'Lait', 2000), C = prod('c', 'Sel', 500);
const PRODUCTS = [A, B, C];
const TODAY = '2026-12-02'; // semaine : 26/11 → 02/12 ; mois : 03/11 → 02/12

let seq = 0;
/** Une vente sans remise : lignes [produit, quantité, rendu]. Annulée = tout rendu. */
function sale(date: string, lines: [string, number, number?][], price: Record<string, number> = { a: 1000, b: 2000, c: 500, z: 100 }): SaleView {
  const ls = lines.map(([id, q, r = 0]) => ({ product_id: id, qty: q, returned: r, remaining: q - r, price: price[id] ?? 0 }));
  const gross = ls.reduce((t, l) => t + l.qty * l.price, 0), back = ls.reduce((t, l) => t + l.returned * l.price, 0);
  return { no: `V${++seq}`, date, lines: ls, total: gross, gross, discount: 0, returnedAmount: back, state: back === 0 ? 'ok' : back >= gross ? 'returned' : 'partial' };
}
const best = (s: SaleView[], today = TODAY) => bestSellers(s, PRODUCTS, today);

// ---------- aucun cas ----------
ok(MIN_SOLD_PRODUCTS === 2, 'il faut au moins 2 produits vendus pour qu\'un « plus vendu » ait un sens');
let b = best([]);
ok(b.week === null && b.month === null && b.weekAmount.size === 0 && b.monthAmount.size === 0, 'aucune vente : pas de plus vendu');
b = best([sale('2026-12-01', [['a', 5]])]);
ok(b.week === null && b.month === null, 'un seul produit vendu : pas de badge (rien à comparer)');
ok(b.weekAmount.get('a') === 5000 && b.monthAmount.get('a') === 5000, '…mais son argent est quand même compté pour le tri');

// ---------- qui gagne : l'argent net, puis la quantité, puis le nom ----------
b = best([sale('2026-12-01', [['a', 3], ['b', 2]])]);
ok(b.week === 'b' && b.month === 'b', 'l\'argent décide : Lait 4 000 Ar bat Riz 3 000 Ar (même s\'il y a moins de pièces)');
b = best([sale('2026-12-01', [['a', 2], ['b', 1]])]);
ok(b.week === 'a', 'même argent (2 000) : la plus grande quantité gagne');
b = best([sale('2026-12-01', [['c', 4], ['a', 2]])]);
ok(b.week === 'c' && b.weekAmount.get('c') === 2000 && b.weekAmount.get('a') === 2000, 'même argent (2 000 chacun) : Sel (4 pièces) bat Riz (2 pièces) — l\'argent d\'abord, puis la quantité');
b = best([sale('2026-12-01', [['a', 1], ['b', 1]]), sale('2026-12-02', [['a', 1]])]);
ok(b.week === 'a' && b.weekAmount.get('a') === 2000 && b.weekAmount.get('b') === 2000, 'deux ventes du même produit s\'additionnent : Riz 2 000 (2 pièces) bat Lait 2 000 (1 pièce)');
b = best([sale('2026-12-01', [['a', 1], ['b', 1]])].map(x => ({ ...x })));
ok(b.week === 'b', 'argent différent : Lait (2 000) bat Riz (1 000)');

// ---------- bornes de la semaine et du mois ----------
const two = (date: string) => [sale(date, [['a', 1], ['b', 1]])];
ok(best(two('2026-12-02')).week !== null && best(two('2026-11-26')).week !== null, 'semaine : aujourd\'hui et il y a 6 jours comptent (7 jours)');
ok(best(two('2026-11-25')).week === null && best(two('2026-11-25')).month !== null, 'il y a 7 jours : plus dans la semaine, encore dans le mois');
ok(best(two('2026-11-03')).month !== null, 'mois : il y a 29 jours compte (30 jours)');
ok(best(two('2026-11-02')).month === null, 'il y a 30 jours : plus dans le mois');
ok(best(two('2026-12-03')).week === null, 'une vente datée de demain ne compte pas');
b = best([sale('2026-11-10', [['a', 10], ['c', 1]]), sale('2026-12-01', [['b', 1], ['c', 1]])]);
ok(b.week === 'b' && b.month === 'a', 'semaine et mois peuvent avoir deux gagnants différents');

// ---------- retours et annulations déduits ----------
b = best([sale('2026-12-01', [['a', 3, 0], ['b', 2, 2]])]);
ok(b.week === null && b.weekAmount.get('b') === undefined, 'un produit entièrement rendu ne compte plus (et un seul produit reste : pas de badge)');
b = best([sale('2026-12-01', [['a', 3, 0], ['b', 2, 1], ['c', 1, 0]])]);
ok(b.weekAmount.get('b') === 2000 && b.week === 'a', 'retour partiel : Lait 1 pièce rendue sur 2, argent net 2 000 ; Riz 3 000 gagne');
b = best([sale('2026-12-01', [['a', 5, 5], ['b', 5, 5]]), sale('2026-12-02', [['c', 1], ['a', 1]])]);
ok(b.week === 'a' && b.weekAmount.size === 2, 'une vente annulée (tout rendu) ne compte pour personne');

// ---------- produit supprimé ----------
b = best([sale('2026-12-01', [['z', 99], ['a', 1], ['b', 1]])]);
ok(b.week === 'b' && !b.weekAmount.has('z'), 'un produit supprimé n\'est jamais le plus vendu et n\'a pas de montant');

// ---------- date fausse ----------
ok(best([sale('2026-12-01', [['a', 1], ['b', 1]])], 'demain').week === null && best([], '').month === null, 'date du jour fausse : aucun badge, aucune erreur');

// ---------- le badge d'un produit ----------
const info: BestInfo = { week: 'a', month: 'a', weekAmount: new Map(), monthAmount: new Map() };
ok(bestKind(info, 'a') === 'both' && bestKind(info, 'b') === null, 'badge « les deux » pour le gagnant des deux périodes, rien pour les autres');
ok(bestKind({ ...info, month: 'b' }, 'a') === 'week' && bestKind({ ...info, month: 'b' }, 'b') === 'month', 'badge « semaine » ou « mois » quand les gagnants diffèrent');
ok(bestKind(null, 'a') === null && bestKind(undefined, 'a') === null, 'pas d\'information : pas de badge');

// ---------- le tri « Plus vendus » ----------
const asc = (s: PosSort) => J(s);
ok(asc(toggleSortKey([], 'week')) === '[{"key":"week","desc":true}]' && asc(toggleSortKey([], 'month')) === '[{"key":"month","desc":true}]', '« Plus vendus » : le 1er appui met les plus vendus EN PREMIER (décroissant)');
let s = toggleSortKey([], 'week'); s = toggleSortKey(s, 'week'); ok(asc(s) === '[{"key":"week","desc":false}]', '2e appui : les moins vendus d\'abord');
s = toggleSortKey(s, 'week'); ok(asc(s) === '[]', '3e appui : retiré');
ok(asc(toggleSortKey([], 'name')) === '[{"key":"name","desc":false}]', 'les autres critères commencent toujours croissants');
s = toggleSortKey(toggleSortKey([], 'week'), 'month'); s = toggleSortKey(s, 'name'); ok(J(s.map(x => x.key)) === '["month","name"]', '« Plus vendus » compte dans la limite de 2 critères');

const SOLD = { week: new Map([['a', 3000], ['b', 4000]]), month: new Map([['a', 9000], ['b', 4000], ['c', 100]]) };
const Q = new Map<string, number>([['a', 5], ['b', 5], ['c', 5]]);
const order = (sort: PosSort, q = '') => searchProducts(PRODUCTS, Q, q, 60, sort, SOLD).map(h => h.product.id).join(',');
ok(order([{ key: 'week', desc: true }]) === 'b,a,c', 'tri semaine ↓ : Lait (4 000), Riz (3 000), puis Sel (jamais vendu = 0)');
ok(order([{ key: 'month', desc: true }]) === 'a,b,c', 'tri mois ↓ : Riz (9 000), Lait (4 000), Sel (100)');
ok(order([{ key: 'week', desc: false }]) === 'c,a,b', 'tri semaine ↑ : le jamais vendu d\'abord');
ok(order([{ key: 'week', desc: true }, { key: 'month', desc: true }]) === 'b,a,c', '2 critères : semaine ↓ puis mois ↓');
ok(order([{ key: 'week', desc: true }], 'riz') === order([], 'riz'), 'recherche tapée : le tri « Plus vendus » ne change rien (pertinence)');
ok(order([{ key: 'week', desc: true }]) !== '' && searchProducts(PRODUCTS, Q, '', 60, [{ key: 'week', desc: true }])[0].soldWeek === 0, 'sans montants donnés : tout vaut 0, aucune erreur');
ok(searchProducts(PRODUCTS, Q, '', 60, [], SOLD).find(h => h.product.id === 'b')?.soldWeek === 4000, 'les montants sont portés par chaque résultat de recherche');
ok(J(sortHits([{ product: A, qty: 1 }, { product: B, qty: 1 }], [{ key: 'week', desc: true }]).map(h => (h.product as Product).id)) === '["a","b"]', 'montants absents : l\'ordre d\'avant est gardé');

// ---------- branchement dans l'écran ----------
const page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const card = fs.readFileSync('src/components/pos/PosProductCard.tsx', 'utf8');
const bar = fs.readFileSync('src/components/pos/PosSortBar.tsx', 'utf8');
ok(/bestSellers\(listSales\(moves\), products, todayMada\(\)\)/.test(page), 'PosPage : plus vendu calculé avec les ventes du stockage qui vend et la date du jour (Madagascar)');
ok(/searchProducts\((?:products|zoneProducts), qty, query, 60, sort, \{ week: best\.weekAmount, month: best\.monthAmount \}\)/.test(page), 'PosPage : les montants vont à la recherche (tri « Plus vendus »)');
ok(/best=\{bestKind\(best, h\.product\.id\)\}/.test(page), 'PosPage : le badge est donné à chaque carte');
ok(/data-pos-best=\{best\}/.test(card) && /Trophy/.test(card) && /truncate/.test(card) && /title=\{t\(BEST\[best\]\.frLong/.test(card), 'carte : badge avec trophée, texte coupé proprement si la carte est étroite, explication complète au survol');
ok(/Le plus vendu de la semaine/.test(card) && /Best seller of the week/.test(card) && /Le plus vendu du mois/.test(card) && /Best seller of the month/.test(card), 'carte : textes FR et EN');
ok(/\$\{best \? `, \$\{t\(BEST\[best\]\.frLong\.toLowerCase\(\)/.test(card), 'carte : lecteurs d\'écran : « plus vendu » ajouté au nom du produit');
ok(/key: 'week'/.test(bar) && /key: 'month'/.test(bar) && /Plus vendus 7 j/.test(bar) && /Best sellers 30 d/.test(bar), 'puces : « Plus vendus 7 j » et « Plus vendus 30 j » (FR et EN)');
ok(/key: 'favorite'/.test(bar), 'puces : « Favoris » (P4) est bien là à côté des « Plus vendus »');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
