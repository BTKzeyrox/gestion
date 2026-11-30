// Contrôle du fichier supabase/seed_products.sql (produits d'exemple pour la Caisse) : chaque produit passe les VRAIES règles du site (stock.ts) et de la caisse (pos.ts), le stock de départ se calcule, les alertes sont voulues, et le SQL ne fait que des insertions sûres à relancer.
// Lancer : npm run check:seed-products
import { readFileSync } from 'node:fs';
import { checkMoveDraft, checkProductDraft, DEFAULT_STOCK_CATEGORIES, quantities, stockRows } from '../src/utils/stock';
import { allowsDecimal, buildSale, searchProducts } from '../src/utils/pos';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };

const sql = readFileSync('supabase/seed_products.sql', 'utf8');
const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
// Lignes de la liste : ('slug', 'Nom', 'Catégorie', 'unité', achat, vente, seuil, quantité)
const rows = [...code.matchAll(/\(\s*'([a-z0-9-]+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\s*\)/g)].map(m => ({ slug: m[1], name: m[2], category: m[3], unit: m[4], buy: Number(m[5]), sell: Number(m[6]), thr: Number(m[7]), qty: Number(m[8]) }));

ok(rows.length === 30, `30 produits dans la liste (${rows.length})`);
ok(new Set(rows.map(r => r.slug)).size === rows.length && new Set(rows.map(r => r.name.toLowerCase())).size === rows.length, 'aucun doublon (identifiant ni nom)');
ok(rows.every(r => /^[a-z0-9-]{1,40}$/.test(r.slug)), 'identifiants propres (minuscules, chiffres, tirets)');
const products = rows.map(r => ({ id: `seed-p-${r.slug}`, name: r.name, category: r.category, unit: r.unit, buy_price_ar: r.buy, sell_price_ar: r.sell, alert_threshold: r.thr, storage_id: '' }) as any);
const moves = rows.map(r => ({ id: `seed-m-${r.slug}`, product_id: `seed-p-${r.slug}`, type: 'in', qty: r.qty, date: '2026-11-29', note: 'Stock de départ (exemple)', unit_cost_ar: r.buy }) as any);

// --- les règles du site ---
const bad = rows.filter(r => !checkProductDraft({ name: r.name, category: r.category, unit: r.unit, buy_price: r.buy, sell_price: r.sell, alert_threshold: r.thr }).ok);
ok(bad.length === 0, `chaque produit passe checkProductDraft (refusés : ${bad.map(b => b.slug).join(', ') || 'aucun'})`);
const badMv = moves.filter(m => !checkMoveDraft({ product_id: m.product_id, type: 'in', qty: m.qty, date: m.date, note: m.note, unit_cost: m.unit_cost_ar } as any).ok);
ok(badMv.length === 0, `chaque stock de départ passe checkMoveDraft (refusés : ${badMv.map(b => b.id).join(', ') || 'aucun'})`);
ok(rows.every(r => r.name.length <= 80 && r.category.length <= 40 && r.unit.length <= 16), 'longueurs : nom ≤ 80, catégorie ≤ 40, unité ≤ 16 (comme le serveur)');
ok(rows.every(r => DEFAULT_STOCK_CATEGORIES.includes(r.category)), 'toutes les catégories sont des catégories du site (Alimentation, Boissons, Entretien, Papeterie, Emballage…)');
ok(rows.every(r => r.sell > 0 && r.sell > r.buy && r.buy > 0), 'chaque produit est vendable (prix de vente > 0) avec une marge positive (vente > achat)');
ok(rows.every(r => r.qty > 0 && r.thr >= 0), 'stock de départ > 0, seuil ≥ 0');
ok(rows.filter(r => allowsDecimal(r.unit)).map(r => r.unit).every(u => ['kg', 'litre'].includes(u)), 'seuls kg et litre se vendent en décimales ; boîte, paquet, bouteille, pièce : entiers');

// --- le stock se calcule, les alertes sont voulues ---
const q = quantities(products, moves);
ok(rows.every(r => q.get(`seed-p-${r.slug}`) === r.qty), 'le stock calculé avec les mouvements = le stock de départ voulu');
const low = stockRows(products, moves).filter(r => r.low).map(r => r.product.id.replace('seed-p-', '')).sort();
ok(JSON.stringify(low) === JSON.stringify(['huile', 'papier-a4', 'sucre']), `alertes de stock voulues : sucre, huile, papier A4 (obtenu : ${low.join(', ')})`);

// --- dans la caisse ---
ok(searchProducts(products, q, 'lait').map(h => h.product.name).join() === 'Lait concentré', '« lait » trouve « Lait concentré » dans la caisse');
ok(searchProducts(products, q, 'EAU').map(h => h.product.name).sort().join('|') === 'Eau 0,5 L|Eau 1,5 L|Eau de Javel', '« EAU » (majuscules) trouve les deux eaux et l\'eau de Javel, rien d\'autre');
ok(searchProducts(products, q, '').length === 30 && searchProducts(products, q, '').every(h => !h.empty), 'recherche vide : les 30 produits, aucun épuisé (tous proposés à la vente)');
const riz = products.find((p: any) => p.id === 'seed-p-riz-local'), huile = products.find((p: any) => p.id === 'seed-p-huile');
const sale = buildSale({ cart: [{ product_id: riz.id, qty: 1.5 }, { product_id: huile.id, qty: 2 }], products, qty: q, date: '2026-11-29', no: 'V-20261129-001', received: 20000 } as any);
ok(sale.ok && sale.total === Math.round(1.5 * 2900) + 2 * 7500 && sale.change === 20000 - sale.total, 'une vente d\'essai (1,5 kg de riz + 2 litres d\'huile) se calcule : 4350 + 15000 = 19350, rendu 650');
ok(!buildSale({ cart: [{ product_id: huile.id, qty: 7 }], products, qty: q, date: '2026-11-29', no: 'V-20261129-002', received: 99999 } as any).ok, 'huile : il n\'en reste que 6, vendre 7 est refusé');

// --- le SQL lui-même ---
ok((code.match(/on conflict \(id\) do nothing/g) || []).length === 2, 'les deux insertions sont sûres à relancer (on conflict do nothing)');
ok(/insert into public\.df_products/.test(code) && /insert into public\.df_stock_moves/.test(code), 'écrit dans df_products et df_stock_moves');
ok(!/\b(delete|drop|truncate|update|alter)\b/i.test(code), 'aucune suppression ni modification dans le code (seulement des insertions)');
ok(/delete from public\.df_stock_moves where id like 'seed-m-%'/.test(sql) && /delete from public\.df_products\s+where id like 'seed-p-%'/.test(sql), 'le retour en arrière (en commentaire) n\'efface que les identifiants seed-');
ok(/'seed-p-' \|\| p\.slug/.test(code) && /'seed-m-' \|\| p\.slug/.test(code) && !/ids?\s+like\s+'%'/.test(code), 'tous les identifiants écrits commencent par seed-p- ou seed-m-');
ok(/Indian\/Antananarivo/.test(code), 'la date du stock de départ est celle de Madagascar');
ok(!/ghp_|service_role|password|secret/i.test(sql), 'aucun secret dans le fichier');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
