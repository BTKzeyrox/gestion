// Contrôle : routine des produits (rythme propre à chaque produit). Lancer : npm run check:routine
import { productRoutine } from '../src/utils/productRoutine';
import type { Product, StockMove } from '../src/types';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) fails++; console.log(`${c ? 'OK  ' : 'ECHEC'} ${m}`); };
const P = (id: string, name: string): Product => ({ id, name, category: 'C', unit: 'pièce', buy_price_ar: 100, sell_price_ar: 200, alert_threshold: 1, created_at: '2025-01-01T00:00:00Z' } as Product);
let n = 0;
const inn = (pid: string, date: string, qty: number): StockMove => ({ id: 'i' + n++, product_id: pid, type: 'in', qty, date, note: '' } as StockMove);
const sale = (pid: string, date: string, qty = 1): StockMove => ({ id: 's' + n++, product_id: pid, type: 'out', qty, date, note: `Vente V-${date.replace(/-/g, '')}-${String(n).padStart(3, '0')}` } as StockMove);
const today = '2026-12-14';
const d = (back: number) => new Date(Date.parse(`${today}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
const prods = [P('star', 'Star'), P('rare', 'Rare'), P('late', 'Late'), P('new', 'New'), P('cold', 'Cold'), P('rest', 'Restock')];
const moves: StockMove[] = [
  inn('star', d(300), 500), ...[1, 2, 3, 5, 6, 8, 9, 11].map(x => sale('star', d(x))),
  inn('rare', d(300), 20), sale('rare', d(240)), sale('rare', d(180)), sale('rare', d(120)), sale('rare', d(60)), // tous les 60 jours ; dernière vente il y a 60 j : PAS en retard
  inn('late', d(300), 20), sale('late', d(290)), sale('late', d(280)), sale('late', d(270)), // rythme 10 j, rien depuis 270 j : en retard
  inn('new', d(3), 5),
  inn('cold', d(300), 5), // jamais vendu, 300 jours, du stock : en retard (aucune alerte avant 4 mois)
  inn('rest', d(100), 6), ...[1, 2, 3, 4, 5, 6].map(x => sale('rest', d(x))), // reste 0, se vend tous les jours : à racheter
];
const rows = new Map(productRoutine(prods, moves, today).map(r => [r.product.id, r]));
ok(rows.get('star')!.cls === 'star', 'produit vendu tous les 1 à 3 jours = star');
ok(rows.get('rare')!.cls === 'rare' && rows.get('rare')!.rhythm === 60, 'produit vendu tous les 60 jours, dernière vente il y a 60 j = « vend rarement », pas en retard');
ok(rows.get('late')!.cls === 'late', 'rythme 10 j et rien depuis 270 j = en retard');
ok(rows.get('new')!.cls === 'new', 'produit de 3 jours = nouveau (pas jugé)');
ok(rows.get('cold')!.cls === 'late', 'jamais vendu depuis plus de 4 mois avec du stock = en retard');
ok(rows.get('rest')!.restock === true && rows.get('rest')!.qty === 0, 'se vend bien et épuisé = à racheter');
ok(rows.get('rare')!.restock === false, 'un produit rare n\'est jamais « à racheter »');
// un produit rare qui dépasse 2 fois son rythme devient en retard
const m2 = [inn('rare', d(400), 20), sale('rare', d(340)), sale('rare', d(280)), sale('rare', d(220))]; // rythme 60 j, rien depuis 220 j > 120
ok(productRoutine([P('rare', 'Rare')], m2, today)[0].cls === 'late', 'rythme 60 j, 220 j sans vente (> 2 × 60) = en retard');
console.log(fails ? `${fails} ECHEC` : 'Tous les contrôles passent.');
process.exit(fails ? 1 : 0);
