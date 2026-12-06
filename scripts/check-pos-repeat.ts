// Contrôle C11.2 : reconstruire une vente avec le catalogue et le stock actuels, sans encaisser.
import fs from 'node:fs';
import { rebuildCart, repeatChangeNames } from '../src/utils/posRepeat';
import type { Product } from '../src/types';

let n = 0, failures = 0;
const ok = (condition: boolean, message: string) => { n++; if (!condition) { failures++; console.log(`ECHEC ${message}`); } else console.log(`OK    ${message}`); };
const product = (id: string, name: string, unit: string, price: number): Product => ({ id, name, category: '', unit, buy_price_ar: 0, sell_price_ar: price, alert_threshold: 0, photo_url: '' });
const products = [product('p1', 'Lait', 'boîte', 3500), product('p2', 'Riz', 'kg', 2800), product('p3', 'Épuisé', 'unité', 1000), product('p4', 'Sans prix', 'unité', 0)];

let r = rebuildCart({ lines: [{ product_id: 'p1', qty: 2 }, { product_id: 'p2', qty: 1.5 }] }, products, new Map([['p1', 10], ['p2', 8]]));
ok(JSON.stringify(r.cart) === JSON.stringify([{ product_id: 'p1', qty: 2 }, { product_id: 'p2', qty: 1.5 }]) && r.changes.length === 0, 'reprend les mêmes produits et quantités avec le stock suffisant');

r = rebuildCart({ lines: [{ product_id: 'p1', qty: 7 }, { product_id: 'p2', qty: 3 }] }, products, new Map([['p1', 4], ['p2', 1.25]]));
ok(JSON.stringify(r.cart) === JSON.stringify([{ product_id: 'p1', qty: 4 }, { product_id: 'p2', qty: 1.25 }]) && r.changes.length === 2 && r.changes.every(c => c.reason === 'stock'), 'ajuste chaque ligne au stock actuel et signale les ajustements');

r = rebuildCart({ lines: [{ product_id: 'p1', qty: 1 }, { product_id: 'p3', qty: 2 }] }, products, new Map([['p1', 2], ['p3', 0]]));
ok(r.cart.length === 1 && r.cart[0].product_id === 'p1' && r.changes.some(c => c.product_id === 'p3' && c.qty === 0), 'retire un produit épuisé');

r = rebuildCart({ lines: [{ product_id: 'missing', qty: 1 }, { product_id: 'p4', qty: 1 }] }, products, new Map());
ok(r.cart.length === 0 && r.changes.length === 2 && r.changes.every(c => c.qty === 0), 'retire un produit supprimé et un produit sans prix');

r = rebuildCart({ lines: [{ product_id: 'p1', qty: 1 }, { product_id: 'p1', qty: 2 }] }, products, new Map([['p1', 2]]));
ok(r.cart.length === 1 && r.cart[0].qty === 2 && r.changes.length === 1 && r.changes[0].requested === 3, 'fusionne les lignes du même produit avant de limiter le stock');

r = rebuildCart({ lines: [{ product_id: 'p1', qty: 0 }, { product_id: 'p2', qty: NaN }, { product_id: 'p1', qty: -2 }] }, products, new Map([['p1', 5], ['p2', 5]]));
ok(r.cart.length === 0 && r.changes.length === 0, 'ignore les quantités invalides sans créer de ligne');

r = rebuildCart({ lines: [{ product_id: 'p1', qty: 20 }] }, products, new Map([['p1', 0]]), true);
ok(r.cart.length === 1 && r.cart[0].qty === 20 && r.changes.length === 0, 'respecte le réglage vendre sous zéro');

const original = JSON.stringify({ lines: [{ product_id: 'p1', qty: 2 }] });
rebuildCart(JSON.parse(original), products, new Map([['p1', 1]]));
ok(JSON.stringify({ lines: [{ product_id: 'p1', qty: 2 }] }) === original, 'ne modifie jamais la vente source');

const names = repeatChangeNames([{ product_id: 'p1', requested: 3, qty: 1, reason: 'stock' }, { product_id: 'missing', requested: 1, qty: 0, reason: 'missing' }], products);
ok(names.adjusted.includes('Lait') && names.removed.includes('missing'), 'prépare des messages lisibles pour les articles ajustés et retirés');

const admin = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
const sales = fs.readFileSync('src/components/pos/PosSales.tsx', 'utf8');
ok(/rebuildCart\(sale, products, qty, belowZero\)/.test(admin) && /data-pos-repeat/.test(admin), 'responsable : bannière et règle de reconstruction branchées');
ok(/rebuildCart\(sale, products, qty, false\)/.test(seller) && /data-pos-repeat/.test(seller), 'vendeur : dernière vente et historique branchés');
ok(/onRepeat\?/.test(sales) && /data-pos-repeat/.test(sales) && /Remplacer le ticket en cours/.test(admin + seller), 'détail responsable et confirmation de remplacement branchés');

console.log(`${n - failures}/${n} contrôles réussis`);
if (failures) process.exit(1);
