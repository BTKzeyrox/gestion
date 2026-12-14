// Contrôle du stock (S3), sans réseau : règles du serveur (extraites du vrai fichier df-api), calculs, store en démo, démo cohérente, rendu FR/EN.
// Lancer : npm run check:stock
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { join } from 'node:path';
import { transformSync } from 'esbuild';

const mem: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
g.window = g; g.document = { hidden: false, documentElement: {}, addEventListener() {}, removeEventListener() {} };
let calls = 0; g.fetch = async () => { calls++; throw new Error('RESEAU'); };

const { db } = await import('../src/db/store');
const S = await import('../src/utils/stock');
const { StockTab } = await import('../src/views/admin/StockTab');
const { StockAnalytics } = await import('../src/views/admin/StockAnalytics');
const { GraphsStock } = await import('../src/views/admin/graphs/GraphsStock');
const { todayMada } = await import('../src/utils/stats');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const read = (p: string) => fs.readFileSync(join(process.cwd(), p), 'utf8');
const src = read('supabase/functions/df-api/index.ts');
const NOW = '2026-10-20T08:00:00.000Z';

// ---------- 1) Serveur : vraies fonctions extraites du fichier ----------
const mc = /\/\/ ===== BEGIN CASH[^\n]*\n([\s\S]*?)\/\/ ===== END CASH =====/.exec(src);
const ms = /\/\/ ===== BEGIN STOCK[^\n]*\n([\s\S]*?)\/\/ ===== END STOCK =====/.exec(src);
ok(!!mc && !!ms, 'blocs « CASH » et « STOCK » trouvés dans le serveur');
const lists = new Function(`${transformSync(mc![1], { loader: 'ts' }).code}\nreturn { ADMIN_ONLY_READ, ADMIN_ONLY_WRITE };`)() as { ADMIN_ONLY_READ: string[]; ADMIN_ONLY_WRITE: string[] };
const srv = new Function(`${transformSync(ms![1], { loader: 'ts' }).code}\nreturn { cleanProduct, cleanStockMove };`)() as { cleanProduct: (r: any, e: any, me: string, now: string) => any; cleanStockMove: (r: any, e: any, me: string, now: string) => any };
ok(['products', 'stock', 'cash'].every(c => lists.ADMIN_ONLY_READ.includes(c) && lists.ADMIN_ONLY_WRITE.includes(c)), 'lecture ET écriture de products, stock et cash réservées à l\'admin');

const gp = { id: 'p1', name: 'Papier A4', category: 'Bureau', unit: 'ramette', buy_price_ar: 12000, sell_price_ar: 15000, alert_threshold: 10 };
const p1 = srv.cleanProduct(gp, undefined, 'admin-1', NOW);
ok(p1.ok && p1.save.created_by === 'admin-1' && p1.save.created_at === NOW && p1.save.buy_price_ar === 12000, 'produit valide accepté, créateur et date posés par le serveur');
const p2 = srv.cleanProduct({ ...gp, buy_price_ar: 99.6, name: 'Autre' }, { created_by: 'admin-0', created_at: '2026-01-01T00:00:00.000Z' }, 'admin-1', NOW);
ok(p2.ok && p2.save.created_by === 'admin-0' && p2.save.created_at === '2026-01-01T00:00:00.000Z' && p2.save.buy_price_ar === 100, 'modification : créateur conservé, prix arrondi');
ok(srv.cleanProduct({ id: 'p', name: 'X' }, undefined, 'a', NOW).save.unit === 'unité' && srv.cleanProduct({ id: 'p', name: 'X' }, undefined, 'a', NOW).save.buy_price_ar === 0, 'prix vides = 0, unité par défaut');
// ---- zone du plan de zones (phase 2) ----
const zp = (patch: any, existing?: any) => srv.cleanProduct({ ...gp, ...patch }, existing, 'a', NOW).save;
ok(zp({ zone_id: 'zcave' }).zone_id === 'zcave' && zp({ zone_id: 'Z_a-9' }).zone_id === 'Z_a-9', 'zone : un identifiant valide est gardé sur le produit');
ok(!('zone_id' in zp({})) && !('zone_id' in zp({ zone_id: '' })) && !('zone_id' in zp({ zone_id: 'home' })) && ['a b', 'x'.repeat(41), '../a', 5, {}, []].every(v => !('zone_id' in zp({ zone_id: v }))), 'zone : vide, « home » ou fausse = aucune zone écrite (= « Accueil »)');
ok(zp({}, { zone_id: 'zcave' }).zone_id === 'zcave' && zp({ zone_id: null }, { zone_id: 'zcave' }).zone_id === 'zcave', 'zone : un envoi qui n\'en parle pas (ancienne version du site) garde la zone déjà enregistrée');
ok(!('zone_id' in zp({ zone_id: '' }, { zone_id: 'zcave' })) && zp({ zone_id: 'zb' }, { zone_id: 'zcave' }).zone_id === 'zb', 'zone : vide = retour dans « Accueil » ; une autre zone remplace l\'ancienne');
const badP = (patch: any, reason: string, name: string) => { const r = srv.cleanProduct({ ...gp, ...patch }, undefined, 'a', NOW); ok(!r.ok && r.reason === reason, name); };
badP({ name: '   ' }, 'name', 'produit sans nom refusé');
badP({ buy_price_ar: -1 }, 'buy', 'prix d\'achat négatif refusé');
badP({ buy_price_ar: 'abc' }, 'buy', 'prix d\'achat texte refusé');
badP({ sell_price_ar: 1e13 }, 'sell', 'prix de vente démesuré refusé');
badP({ alert_threshold: -2 }, 'threshold', 'seuil négatif refusé');
ok(!srv.cleanProduct(null, undefined, 'a', NOW).ok, 'produit vide (null) refusé sans erreur');
const lp = srv.cleanProduct({ ...gp, name: 'n'.repeat(200), category: 'c'.repeat(90), unit: 'u'.repeat(50) }, undefined, 'a', NOW).save;
ok(lp.name.length === 80 && lp.category.length === 40 && lp.unit.length === 16, 'textes trop longs coupés (nom 80, catégorie 40, unité 16)');
// C7 : code produit (le serveur le gardait pas avant : cleanProduct le jetait)
ok(p1.ok && p1.save.code === '', 'code produit : absent = chaîne vide gardée');
const pcode = srv.cleanProduct({ ...gp, code: '  3760123456789 ' }, undefined, 'a', NOW);
ok(pcode.ok && pcode.save.code === '3760123456789', 'code produit : espaces autour retirés, code GARDÉ par le serveur');
ok(srv.cleanProduct({ ...gp, code: 'x'.repeat(32) }, undefined, 'a', NOW).ok, 'code produit : 32 caractères acceptés');
badP({ code: 'x'.repeat(33) }, 'code', 'code produit : 33 caractères refusés');
badP({ code: 'ab cd' }, 'code', 'code produit : espace à l\'intérieur refusé');
badP({ code: 'ab\tcd' }, 'code', 'code produit : caractère de contrôle refusé');
badP({ code: 123 }, 'code', 'code produit : nombre (pas du texte) refusé');
badP({ code: ['a'] }, 'code', 'code produit : tableau refusé');
ok(srv.cleanProduct({ ...gp, code: null }, undefined, 'a', NOW).save.code === '', 'code produit : null = pas de code');
// C13 / P4 : favori de la Caisse (partagé) — le serveur le garde, et ne l'efface jamais par oubli
ok(srv.cleanProduct({ ...gp }, undefined, 'a', NOW).save.favorite === false, 'favori : absent à la création = pas favori');
ok(srv.cleanProduct({ ...gp, favorite: true }, undefined, 'a', NOW).save.favorite === true, 'favori : true est gardé par le serveur');
ok(srv.cleanProduct({ ...gp, favorite: false }, { created_by: 'x', created_at: 'y', favorite: true }, 'a', NOW).save.favorite === false, 'favori : false retire le favori d\'un produit déjà favori');
ok(srv.cleanProduct({ ...gp }, { created_by: 'x', created_at: 'y', favorite: true }, 'a', NOW).save.favorite === true, 'favori : un envoi qui n\'en parle pas (ancienne version du site) GARDE le favori déjà enregistré');
ok(srv.cleanProduct({ ...gp, favorite: null }, { created_by: 'x', created_at: 'y', favorite: true }, 'a', NOW).save.favorite === true, 'favori : null = « ne dit rien » : le favori est gardé');
ok(['oui', 1, 'true', {}, []].every(v => srv.cleanProduct({ ...gp, favorite: v }, undefined, 'a', NOW).save.favorite === false), 'favori : seul le vrai booléen true compte (« oui », 1, « true » = pas favori)');
ok(!('password_hash' in srv.cleanProduct({ ...gp, password_hash: 'x' }, undefined, 'a', NOW).save), 'produit : champs inconnus non copiés');

const gm = { id: 'm1', product_id: 'p1', type: 'in', qty: 10, date: '2026-10-19', note: 'Achat', unit_cost_ar: 11000 };
const m1 = srv.cleanStockMove(gm, undefined, 'admin-1', NOW);
ok(m1.ok && m1.save.qty === 10 && m1.save.unit_cost_ar === 11000 && m1.save.created_by === 'admin-1', 'entrée valide acceptée');
ok(srv.cleanStockMove({ ...gm, type: 'out', unit_cost_ar: 5, cash_id: 'cash-9' }, undefined, 'a', NOW).save.unit_cost_ar === undefined, 'le prix payé n\'est gardé que pour une entrée');
ok(srv.cleanStockMove({ ...gm, cash_id: 'cash-9' }, undefined, 'a', NOW).save.cash_id === 'cash-9', 'lien avec la dépense gardé');
ok(srv.cleanStockMove({ ...gm, type: 'adjust', qty: -3 }, undefined, 'a', NOW).ok, 'ajustement négatif accepté');
const badM = (patch: any, reason: string, name: string) => { const r = srv.cleanStockMove({ ...gm, ...patch }, undefined, 'a', NOW); ok(!r.ok && r.reason === reason, name); };
badM({ type: 'transfer' }, 'type', 'type inconnu refusé');
badM({ product_id: '' }, 'product', 'mouvement sans produit refusé');
badM({ qty: 0 }, 'qty', 'quantité 0 refusée');
badM({ type: 'adjust', qty: 0 }, 'qty', 'ajustement de 0 refusé');
badM({ qty: -4 }, 'qty', 'entrée négative refusée');
badM({ type: 'out', qty: -4 }, 'qty', 'sortie négative refusée');
badM({ qty: 'abc' }, 'qty', 'quantité texte refusée');
badM({ qty: 1e10 }, 'qty', 'quantité démesurée refusée');
badM({ date: '2026-02-31' }, 'date', 'date inexistante refusée');
badM({ unit_cost_ar: -5 }, 'cost', 'prix payé négatif refusé');
ok(srv.cleanStockMove({ ...gm, qty: 1.256 }, undefined, 'a', NOW).save.qty === 1.26, 'quantité arrondie à 2 décimales');
ok(!srv.cleanStockMove(null, undefined, 'a', NOW).ok, 'mouvement vide (null) refusé sans erreur');
// E8 : un mouvement créé par une ligne de travail validée garde l'identifiant de la ligne (entrée ou sortie seulement) ; site et serveur pareils
ok(srv.cleanStockMove({ ...gm, work_post_id: 'w1' }, undefined, 'a', NOW).save.work_post_id === 'w1' && srv.cleanStockMove({ ...gm, type: 'out', work_post_id: 'w1' }, undefined, 'a', NOW).save.work_post_id === 'w1', 'E8 : entrée ou sortie : l\'identifiant de la ligne de travail est gardé');
ok(srv.cleanStockMove({ ...gm, type: 'adjust', qty: 2, work_post_id: 'w1' }, undefined, 'a', NOW).save.work_post_id === undefined && srv.cleanStockMove({ ...gm, work_post_id: 5 }, undefined, 'a', NOW).save.work_post_id === undefined && srv.cleanStockMove({ ...gm }, undefined, 'a', NOW).save.work_post_id === undefined, 'E8 : pas de lien pour un ajustement, ni si l\'identifiant est faux ou absent');
ok(srv.cleanStockMove({ ...gm, work_post_id: 'x'.repeat(200) }, undefined, 'a', NOW).save.work_post_id.length === 80, 'E8 : l\'identifiant est limité à 80 caractères');
ok((S.checkMoveDraft({ product_id: 'p', type: 'out', qty: 2, date: '2026-10-20', work_post_id: 'w1' }) as any).clean.work_post_id === 'w1' && (S.checkMoveDraft({ product_id: 'p', type: 'adjust', qty: 2, date: '2026-10-20', work_post_id: 'w1' }) as any).clean.work_post_id === undefined && (S.checkMoveDraft({ product_id: 'p', type: 'in', qty: 2, date: '2026-10-20' }) as any).clean.work_post_id === undefined, 'E8 écran : même règle que le serveur pour l\'identifiant de la ligne');

// ---------- 2) Serveur : les protections sont branchées (lecture du code) ----------
const syncFn = /async function sync\([\s\S]*?\n}\n/.exec(src)?.[0] || '';
ok(/products: "df_products"/.test(src) && /stock: "df_stock_moves"/.test(src), 'collections products et stock déclarées');
ok(syncFn.indexOf("col === 'products'") > 0 && syncFn.includes('cleanProduct(') && syncFn.includes("col === 'stock'") && syncFn.includes('cleanStockMove('), 'sync : chaque produit et mouvement de l\'admin passe par son nettoyage');
ok(/from\(T\.products\)\.select\('id, data'\)\.eq\('id', v\.save\.product_id\)/.test(syncFn) && /archived === true\) \{ rejected\.push\(\{ col, id: rec\.id, reason: 'product' \}\)/.test(syncFn), 'sync : un mouvement d\'un produit qui n\'existe pas (ou archivé) est refusé');
ok(/if \(col === 'products'\) await sb\.from\(T\.stock\)\.delete\(\)\.eq\('data->>product_id', id\)/.test(syncFn), 'sync : supprimer un produit supprime ses mouvements');
const gate = syncFn.indexOf('!admin && ADMIN_ONLY_WRITE.includes(col)');
ok(gate > 0 && gate < syncFn.indexOf('for (const rec of upserts)'), 'sync : refus d\'un employé AVANT toute autre règle');
ok((src.match(/df_products/g) || []).length === 1 && (src.match(/df_stock_moves/g) || []).length === 1, 'aucune autre route du serveur ne lit les tables de stock');
const mig = read('supabase/migrations/20261020_create_df_stock.sql');
ok(/df_products/.test(mig) && /df_stock_moves/.test(mig) && (mig.match(/enable row level security/g) || []).length === 2 && (mig.match(/revoke all on public\.df_\w+ from anon, authenticated/g) || []).length === 2, 'migration : 2 tables, RLS, aucun accès public');
ok(!/df_products|df_stock_moves/.test(read('supabase/functions/df-restore/index.ts')), 'df-restore : ne touche pas au stock (la remise à zéro le garde)');

// ---------- 3) Règles de calcul ----------
ok(S.checkProductDraft({ name: ' ' }).ok === false && (S.checkProductDraft({ name: ' ' }) as any).error === 'name', 'écran : nom vide refusé');
const cp = S.checkProductDraft({ name: 'Souris', buy_price: '12 000', sell_price: '18 000', alert_threshold: '3,5' });
ok(cp.ok && cp.clean.buy_price_ar === 12000 && cp.clean.alert_threshold === 3.5 && cp.clean.unit === 'unité', 'écran : prix avec espaces et seuil avec virgule compris');
ok((S.checkMoveDraft({ product_id: 'p', type: 'out', qty: -1, date: '2026-10-20' }) as any).error === 'qty' && (S.checkMoveDraft({ product_id: 'p', type: 'adjust', qty: '-2,5', date: '2026-10-20' }) as any).ok === true, 'écran : sortie négative refusée, ajustement négatif accepté');
ok((S.checkMoveDraft({ product_id: '', type: 'in', qty: 1, date: '2026-10-20' }) as any).error === 'product', 'écran : produit obligatoire');
const prods = [{ ...gp, id: 'a', name: 'A', alert_threshold: 5, buy_price_ar: 1000 }, { ...gp, id: 'b', name: 'B', alert_threshold: 0, buy_price_ar: 500 }] as any[];
const mv = (id: string, product_id: string, type: any, qty: number, date: string) => ({ id, product_id, type, qty, date, note: '' }) as any;
const moves = [mv('1', 'a', 'in', 20, '2026-08-05'), mv('2', 'a', 'out', 8, '2026-09-10'), mv('3', 'a', 'adjust', -2, '2026-09-15'), mv('4', 'a', 'out', 4, '2026-10-18'), mv('5', 'b', 'in', 3, '2026-10-01'), mv('x', 'zzz', 'in', 99, '2026-10-01')];
const q = S.quantities(prods, moves);
ok(q.get('a') === 6 && q.get('b') === 3 && !q.has('zzz'), 'quantité = entrées − sorties ± ajustements (mouvement d\'un produit inconnu ignoré)');
ok(S.quantities(prods, moves, '2026-09-30').get('a') === 10, 'quantité à une date passée (fin septembre = 10)');
const rows = S.stockRows(prods, moves);
ok(rows[0].product.id === 'a' && rows[0].value === 6000 && !rows[0].low && rows[1].value === 1500 && !rows[1].low, 'valeur = quantité × prix d\'achat ; seuil 0 = pas d\'alerte');
ok(S.stockRows(prods, [...moves, mv('6', 'a', 'out', 1, '2026-10-19')])[0].low, 'voyant rouge quand la quantité atteint le seuil (5 ≤ 5)');
ok(S.stockValue(rows) === 7500, 'valeur totale du stock = 7 500');
const vm = S.valueByMonth(prods, moves, '2026-10-20', 4);
ok(vm.keys.join() === '2026-07,2026-08,2026-09,2026-10' && vm.values.join() === '0,20000,10000,7500', 'courbe : fin juillet 0, fin août 20 000, fin septembre 10 000, aujourd\'hui 7 500')
const top = S.topUsed(prods, moves, '2026-09-01', '2026-10-31');
ok(top.length === 1 && top[0].product.id === 'a' && top[0].used === 12, 'produit le plus utilisé : A, 12 sorties (les ajustements ne comptent pas comme usage)');
const soon = S.runOutSoon(S.stockRows(prods, moves), moves, '2026-10-20');
ok(soon.length === 0 || soon.every(x => (x.daysLeft as number) <= 14), 'bientôt en rupture : jamais plus de 14 jours');
const soon2 = S.runOutSoon(S.stockRows(prods, [...moves, mv('7', 'a', 'out', 5, '2026-10-19')]), [...moves, mv('7', 'a', 'out', 5, '2026-10-19')], '2026-10-20');
ok(soon2.length === 1 && soon2[0].product.id === 'a' && soon2[0].daysLeft! <= 14, 'bientôt en rupture : un produit qui part vite est signalé');
ok(S.purchaseAmount(10, 11000) === 110000 && S.purchaseAmount(2.5, 1001) === 2503 && S.purchaseAmount(5, undefined) === 0, 'montant d\'achat = quantité × prix payé (arrondi)');

// ---------- 4) Store en démo ----------
db.enterDemo('admin');
const today = todayMada();
const tomorrow = new Date(Date.now() + 86400000 + 3 * 3600000).toISOString().slice(0, 10);
const dp = db.getProducts(), dm = db.getStockMoves();
ok(dp.length >= 5 && dm.length >= 300, `démo : ${dp.length} produits et ${dm.length} mouvements inventés`);
ok(dm.every(m => m.date <= tomorrow && S.checkMoveDraft({ product_id: m.product_id, type: m.type, qty: m.qty, date: m.date, note: m.note, unit_cost: m.unit_cost_ar }).ok), 'démo : aucun mouvement dans le futur, tous valides');
ok(dp.every(p => S.checkProductDraft({ name: p.name, category: p.category, unit: p.unit, buy_price: p.buy_price_ar, sell_price: p.sell_price_ar, alert_threshold: p.alert_threshold }).ok), 'démo : tous les produits valides');
let neverNegative = true;
for (const p of dp) { let run = 0; for (const m of dm.filter(x => x.product_id === p.id).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) { run += S.moveDelta(m); if (run < -1e-9) neverNegative = false; } }
ok(neverNegative, 'démo : aucun produit ne passe jamais sous zéro');
const drows = S.stockRows(dp, dm);
ok(drows.some(r => r.low) && drows.some(r => !r.low), 'démo : certains produits sous le seuil (rouge), d\'autres non');
ok(S.stockValue(drows) > 0 && S.valueByMonth(dp, dm, today, 12).values.filter(v => v > 0).length >= 6, 'démo : valeur du stock sur plusieurs mois (courbe pleine)');
ok(S.runOutSoon(drows, dm, today).length >= 1, 'démo : au moins un produit bientôt en rupture');

(db as any).purchases = []; // un produit cité par un bon en cours ne se supprime pas (module 4) : on retire les bons de la démo avant
for (const x of db.getProducts()) db.deleteProduct(x.id);
ok(db.getProducts().length === 0 && db.getStockMoves().length === 0, 'supprimer les produits supprime aussi leurs mouvements');
const cashBefore = db.getCash().length;
const np = db.addProduct({ name: 'Essai', unit: 'kg', buy_price: '1 000', sell_price: 1500, alert_threshold: 2 });
ok(np.success && db.getProducts().length === 1, 'ajout d\'un produit');
const pid = np.id as string;
ok(db.addProduct({ name: '' }).error === 'name', 'produit sans nom : code « name »');
ok(db.updateProduct(pid, { name: 'Essai 2', unit: 'kg', buy_price: 1200 }).success && db.getProducts()[0].name === 'Essai 2' && db.getProducts()[0].buy_price_ar === 1200, 'modification d\'un produit');
// C7 : code produit côté site (même règle que le serveur, unique, majuscules ignorées)
ok(S.cleanProductCode(' ab12 ') === 'ab12' && S.cleanProductCode('') === '' && S.cleanProductCode(undefined) === '' && S.cleanProductCode('a b') === null && S.cleanProductCode('x'.repeat(33)) === null && S.cleanProductCode(5) === null, 'site : cleanProductCode = même règle que le serveur');
ok((S.checkProductDraft({ name: 'X', code: 'a b' }) as any).error === 'code', 'site : code invalide refusé avec l\'erreur « code »');
// ---- numéro du produit dans sa zone (phase A) ----
ok(zp({ zone_order: 3 }).zone_order === 3 && zp({ zone_order: 9999 }).zone_order === 9999 && !('zone_order' in zp({})), 'numéro dans la zone : un entier de 1 à 9999 est gardé ; rien envoyé et rien d\'enregistré = aucun numéro');
ok(['x', 0, -2, 10000, 2.5, '3', {}, NaN].every(v => !('zone_order' in zp({ zone_order: v }))) && !('zone_order' in zp({ zone_order: 0 }, { zone_order: 4 })), 'numéro dans la zone : faux, 0 ou hors limites = aucun numéro (enlève aussi l\'ancien)');
ok(zp({}, { zone_order: 4 }).zone_order === 4 && zp({ zone_order: null }, { zone_order: 4 }).zone_order === 4 && zp({ zone_order: 6 }, { zone_order: 4 }).zone_order === 6 && !('zone_order' in zp({}, { zone_order: 99999 })), 'numéro dans la zone : un envoi qui n\'en parle pas (ancienne version du site) garde le numéro enregistré (s\'il est valide)');
// ---- zone du plan de zones (phase 2) : site ----
const zA = db.addProduct({ name: 'Zone A', zone_id: 'zcave' }), zB = db.addProduct({ name: 'Zone B' }), zC = db.addProduct({ name: 'Zone C', zone_id: 'home' }), zD = db.addProduct({ name: 'Zone D', zone_id: '../x' });
const zOf = (id?: string) => db.getProducts().find(x => x.id === id)?.zone_id;
ok(zOf(zA.id) === 'zcave' && zOf(zB.id) === undefined && zOf(zC.id) === undefined && zOf(zD.id) === undefined && !('zone_id' in db.getProducts().find(x => x.id === zB.id)!), 'zone : à l\'ajout, la zone valide est gardée ; sans zone, « home » ou fausse = aucune zone (« Accueil »)');
ok(db.updateProduct(zA.id!, { name: 'Zone A2' }).success && zOf(zA.id) === 'zcave', 'zone : une modification qui n\'en parle pas garde la zone du produit');
ok(db.updateProduct(zA.id!, { name: 'Zone A2', zone_id: 'zb' }).success && zOf(zA.id) === 'zb', 'zone : une autre zone remplace l\'ancienne');
const zN = db.addProduct({ name: 'Zone N', zone_id: 'zcave', zone_order: 4 }), zN2 = db.addProduct({ name: 'Zone N2', zone_order: 0 });
const nOf = (id?: string) => db.getProducts().find(x => x.id === id)?.zone_order;
ok(nOf(zN.id) === 4 && nOf(zN2.id) === undefined && !('zone_order' in db.getProducts().find(x => x.id === zN2.id)!), 'numéro dans la zone : à l\'ajout, un numéro valide est gardé ; 0 ou rien = aucune clé');
ok(db.updateProduct(zN.id!, { name: 'Zone N' }).success && nOf(zN.id) === 4 && db.updateProduct(zN.id!, { name: 'Zone N', zone_order: 9 }).success && nOf(zN.id) === 9 && db.updateProduct(zN.id!, { name: 'Zone N', zone_order: 0 }).success && !nOf(zN.id), 'numéro dans la zone : une modification qui n\'en parle pas le garde ; un autre numéro le remplace ; 0 l\'enlève');
ok(db.updateProduct(zA.id!, { name: 'Zone A2', zone_id: '' }).success && !zOf(zA.id) && (db.getProducts().find(x => x.id === zA.id)!.zone_id ?? '') === '', 'zone : vide = retour dans « Accueil » (la zone est vide ; un marqueur vide part au serveur pour qu\'il efface aussi)');
const c1 = db.addProduct({ name: 'Avec code', code: ' ZX-9 ' });
ok(c1.success && db.getProducts().find(p => p.id === c1.id)?.code === 'ZX-9', 'site : produit créé avec son code (espaces retirés)');
ok(db.addProduct({ name: 'Doublon', code: 'zx-9' }).error === 'code_exists', 'site : même code (majuscules ignorées) refusé : code_exists');
ok(db.updateProduct(pid, { name: 'Essai 2', code: 'ZX-9' }).error === 'code_exists', 'site : modifier un produit vers un code déjà pris refusé');
ok(db.updateProduct(c1.id as string, { name: 'Avec code', code: 'ZX-9' }).success, 'site : un produit peut garder son propre code');
ok(db.updateProduct(c1.id as string, { name: 'Avec code', code: '' }).success && !db.getProducts().find(p => p.id === c1.id)?.code, 'site : retirer le code d\'un produit le vide');
ok(db.addProduct({ name: 'Sans code 1' }).success && db.addProduct({ name: 'Sans code 2' }).success, 'site : plusieurs produits SANS code sont permis');
// C13 / P4 : favori côté site
const fv = db.addProduct({ name: 'Favori test', favorite: true });
ok(fv.success && db.getProducts().find(p => p.id === fv.id)?.favorite === true, 'site : produit créé favori');
ok(db.updateProduct(fv.id as string, { name: 'Favori test' }).success && db.getProducts().find(p => p.id === fv.id)?.favorite === true, 'site : une modification qui ne parle pas du favori (ancien écran, import) le GARDE');
ok(db.updateProduct(fv.id as string, { name: 'Favori test', favorite: false }).success && db.getProducts().find(p => p.id === fv.id)?.favorite === false, 'site : modification avec favori faux le retire');
ok(db.setProductFavorite(fv.id as string, true).success && db.getProducts().find(p => p.id === fv.id)?.favorite === true, 'site : setProductFavorite(true) marque le produit');
ok(db.setProductFavorite(fv.id as string, false).success && db.getProducts().find(p => p.id === fv.id)?.favorite === false, 'site : setProductFavorite(false) le retire');
ok(db.setProductFavorite('inconnu', true).error === 'missing', 'site : produit inconnu = « missing »');
ok(db.setProductFavorite(fv.id as string, 'oui' as any).success && db.getProducts().find(p => p.id === fv.id)?.favorite === false, 'site : seul le vrai booléen true marque un favori');
for (const x of db.getProducts().filter(p => p.id !== pid)) db.deleteProduct(x.id);
ok(db.addStockMove({ product_id: pid, type: 'out', qty: 1, date: today }).error === 'stock', 'sortie sur un stock vide refusée (code « stock »)');
ok(db.addStockMove({ product_id: pid, type: 'in', qty: '10', date: today, unit_cost: 1000 }).success, 'entrée de 10');
ok(db.addStockMove({ product_id: pid, type: 'out', qty: 4, date: today }).success && S.stockRows(db.getProducts(), db.getStockMoves())[0].qty === 6, 'sortie de 4 : il reste 6');
{ // prix d'achat = moyenne pondérée à chaque entrée avec prix (avgPrice) ; sans avgPrice, le prix du produit ne bouge pas
  const before = db.getProducts().find(x => x.id === pid)!.buy_price_ar;
  ok(db.addStockMove({ product_id: pid, type: 'in', qty: 1, date: today, unit_cost: 9999 }).success && db.getProducts().find(x => x.id === pid)!.buy_price_ar === before, 'entrée sans avgPrice : le prix d\'achat ne change pas');
  const have = S.stockRows(db.getProducts(), db.getStockMoves())[0].qty;
  const r = db.addStockMove({ product_id: pid, type: 'in', qty: 6, date: today, unit_cost: 2000 }, { avgPrice: true });
  ok(r.success && db.getProducts().find(x => x.id === pid)!.buy_price_ar === S.weightedBuyPrice(have, before, 6, 2000), 'entrée avec avgPrice : le prix d\'achat devient la moyenne pondérée');
  db.addStockMove({ product_id: pid, type: 'out', qty: 7, date: today }); // retour à 6 en stock pour la suite
}
ok(db.addStockMove({ product_id: pid, type: 'out', qty: 7, date: today }).error === 'stock' && S.stockRows(db.getProducts(), db.getStockMoves())[0].qty === 6, 'sortie de 7 refusée, rien n\'est changé');
ok(db.addStockMove({ product_id: pid, type: 'adjust', qty: -7, date: today }).error === 'stock', 'ajustement qui rendrait le stock négatif refusé');
const adj = db.addStockMove({ product_id: pid, type: 'adjust', qty: -1, date: today, note: 'Comptage' });
ok(adj.success && S.stockRows(db.getProducts(), db.getStockMoves())[0].qty === 5 && S.stockRows(db.getProducts(), db.getStockMoves())[0].low === false, 'ajustement de −1 : il reste 5 (seuil 2)');
ok(db.addStockMove({ product_id: 'inconnu', type: 'in', qty: 1, date: today }).error === 'product', 'produit inconnu : code « product »');
ok(db.addStockMove({ product_id: pid, type: 'in', qty: 0, date: today }).error === 'qty' && db.addStockMove({ product_id: pid, type: 'in', qty: 1, date: '2026-99-99' }).error === 'date', 'quantité 0 et date fausse refusées');
const big = db.getStockMoves().find(m => m.type === 'in')!;
ok(db.deleteStockMove(big.id).error === 'stock' && db.getStockMoves().some(m => m.id === big.id), 'supprimer l\'entrée qui a servi aux sorties : refusé (stock négatif)');
ok(db.deleteStockMove(adj.id as string).success && S.stockRows(db.getProducts(), db.getStockMoves())[0].qty === 6, 'supprimer l\'ajustement : la quantité se recalcule (6)');
ok(db.deleteStockMove('nope').error === 'missing', 'supprimer un mouvement inconnu : code « missing »');

// Lien avec les finances (S3.3)
const withCash = db.addStockMove({ product_id: pid, type: 'in', qty: 5, date: today, unit_cost: 1200, note: 'Réappro' }, { withExpense: true });
const lineCash = db.getCash().find(c => c.id === withCash.cashId);
ok(withCash.success && db.getCash().length === cashBefore + 1 && !!lineCash && lineCash.kind === 'out' && lineCash.category === 'Achats' && lineCash.amount_ar === 6000 && lineCash.date === today, 'entrée avec dépense : une sortie « Achats » de 6 000 Ar est créée aux Finances');
ok(db.getStockMoves().find(m => m.id === withCash.id)?.cash_id === withCash.cashId, 'l\'entrée garde le lien avec sa dépense');
const movesBefore = db.getStockMoves().length;
const noCost = db.addStockMove({ product_id: pid, type: 'in', qty: 5, date: today }, { withExpense: true });
ok(!noCost.success && noCost.error === 'cost' && db.getCash().length === cashBefore + 1 && db.getStockMoves().length === movesBefore, 'dépense demandée sans prix payé : refusée, ni dépense ni mouvement ajoutés');
ok(db.addStockMove({ product_id: pid, type: 'in', qty: 1, date: today, unit_cost: 1200 }).success && db.getCash().length === cashBefore + 1, 'sans la case cochée : aucune dépense créée');
ok(db.deleteProduct(pid).success && db.getStockMoves().length === 0 && db.getCash().length === cashBefore + 1, 'supprimer le produit : mouvements partis, la dépense reste dans les Finances');

// Opérateur : rien
db.enterDemo('employee');
ok(db.getProducts().length === 0 && db.getStockMoves().length === 0, 'démo opérateur : aucun produit ni mouvement visible');
ok(db.setProductFavorite('x', true).error === 'admin', 'opérateur : marquer un favori refusé (responsable seulement)');
ok(db.addProduct({ name: 'Pirate' }).error === 'admin' && db.addStockMove({ product_id: 'x', type: 'in', qty: 1, date: today }).error === 'admin' && db.deleteProduct('x').error === 'admin', 'opérateur : ajout, mouvement et suppression refusés');

// ---------- 4b) Catégories : liste par défaut, ajout, renommage, suppression ----------
{
  db.enterDemo('admin');
  const names = () => db.getStockCategories();
  ok(names().length === 8 && names().includes('Papeterie'), 'catégories : liste par défaut au départ');
  const p1 = db.addProduct({ name: 'Cat test A', category: 'Papeterie' }); const p2 = db.addProduct({ name: 'Cat test B', category: 'papeterie' }); const p3 = db.addProduct({ name: 'Cat test C' });
  ok(p1.success && p2.success && p3.success, 'catégories : seul le nom est obligatoire');
  ok(db.setStockCategories([...names(), 'Électricité']).success && names().includes('Électricité'), 'catégories : ajout enregistré dans les réglages');
  ok(db.renameStockCategory('Électricité', 'Papeterie').error === 'category_exists', 'catégories : renommer vers un nom déjà pris est refusé');
  ok(db.renameStockCategory('Papeterie', '  ').error === 'category', 'catégories : nom vide refusé');
  ok(db.renameStockCategory('Papeterie', 'Fournitures Zéta').success && names().includes('Fournitures Zéta') && !names().includes('Papeterie'), 'catégories : renommée dans la liste');
  ok(db.getProducts().filter(p => p.category === 'Fournitures Zéta').length >= 2 && !db.getProducts().some(p => p.category.toLowerCase() === 'papeterie'), 'catégories : tous ses produits suivent le renommage (même avec une autre casse)');
  ok(db.deleteStockCategory('Fournitures Zéta').success && !names().includes('Fournitures Zéta') && !db.getProducts().some(p => p.category === 'Fournitures Zéta'), 'catégories : supprimée de la liste, ses produits restent sans catégorie');
  ok(db.getProducts().some(p => p.name === 'Cat test A' && p.category === ''), 'catégories : le produit existe toujours');
  ok(db.setStockCategories([]).success && names().length === 0, 'catégories : liste vide gardée (pas remplacée par la liste par défaut)');
}
// ---------- 4c) Stockages : séparés, jamais mélangés ----------
{
  db.enterDemo('admin');
  ok(db.getStockSpaces().length === 1 && db.getStockSpaces()[0].name === 'Stockage 1', 'stockages : un seul « Stockage 1 » au départ');
  ok(db.getProducts().every(p => (p.storage_id || 'main') === 'main'), 'stockages : les produits existants sont dans le premier');
  const s2 = db.addStockSpace('Dépôt');
  ok(s2.success && s2.id === 's2' && db.getStockSpaces().length === 2, 'stockages : création (s2)');
  ok(db.addStockSpace('depot').error === 'space_exists' && db.addStockSpace('  ').error === 'space_name', 'stockages : nom déjà pris ou vide refusé');
  const a = db.addProduct({ name: 'Même produit', storage_id: 's2' }), b = db.addProduct({ name: 'Même produit' });
  ok(a.success && b.success && db.getProducts().find(p => p.id === a.id)!.storage_id === 's2' && db.getProducts().find(p => p.id === b.id)!.storage_id === 'main', 'stockages : un produit va dans le stockage demandé, sinon le premier');
  ok(db.addProduct({ name: 'Stockage inconnu', storage_id: 'zz9' }).success && db.getProducts().find(p => p.name === 'Stockage inconnu')!.storage_id === 'main', 'stockages : un stockage inconnu = le premier');
  ok(db.addStockMove({ product_id: a.id!, type: 'in', qty: 5, date: todayMada() }).success, 'stockages : entrée dans le produit du stockage 2');
  const sp2 = S.inSpace(db.getProducts(), db.getStockMoves(), 's2');
  ok(sp2.products.length === 1 && sp2.moves.length === 1 && sp2.products[0].id === a.id, 'stockages : le stockage 2 ne voit que son produit et son mouvement');
  ok(!S.inSpace(db.getProducts(), db.getStockMoves(), 'main').products.some(p => p.id === a.id) && !S.inSpace(db.getProducts(), db.getStockMoves(), 'main').moves.some(m => m.product_id === a.id), 'stockages : le premier ne voit rien du stockage 2');
  ok(db.updateProduct(a.id!, { name: 'Même produit (modifié)', storage_id: 'main' }).success && db.getProducts().find(p => p.id === a.id)!.storage_id === 's2', 'stockages : modifier un produit ne le change jamais de stockage');
  ok(db.deleteStockSpace('s2').error === 'space_not_empty', 'stockages : un stockage qui contient des produits ne se supprime pas');
  ok(db.renameStockSpace('s2', 'Boutique').success && db.getStockSpaces()[1].name === 'Boutique' && db.renameStockSpace('s2', 'Stockage 1').error === 'space_exists', 'stockages : renommer (jamais un nom déjà pris)');
  ok(db.deleteProduct(a.id!).success && db.deleteStockSpace('s2').success && db.getStockSpaces().length === 1, 'stockages : vide, il se supprime');
  ok(db.deleteStockSpace('main').error === 'space_last', 'stockages : le dernier stockage ne se supprime pas');
}
// ---------- 5) Rendu FR et EN ----------
db.enterDemo('admin');
const range = { start: `${today.slice(0, 7)}-01`, end: `${today.slice(0, 7)}-31` };
const bad = (html: string) => /NaN|Infinity|undefined|\[object/.test(html);
for (const lang of ['fr', 'en'] as const) {
  const html = renderToString(<StockTab lang={lang} />);
  ok(!bad(html), `${lang} : aucun NaN ni « undefined »`);
  ok(html.includes(lang === 'en' ? 'Stock value' : 'Valeur du stock') && html.includes(lang === 'en' ? 'New product' : 'Nouveau produit') && html.includes(lang === 'en' ? 'Running out soon' : 'Bientôt en rupture'), `${lang} : cartes et boutons dans la bonne langue`);
  ok(html.includes('Papier A4') && (html.includes(lang === 'en' ? 'low stock' : 'stock bas') || html.includes(lang === 'en' ? 'out of stock' : 'en rupture')), `${lang} : produits de la démo et alerte affichés`);
  const anHtml = renderToString(<StockAnalytics lang={lang} />);
  ok(!bad(anHtml) && anHtml.includes('data-open-graphs="stock"') && anHtml.includes(lang === 'en' ? 'See the charts' : 'Voir les graphiques'), `${lang} : onglet Analyses : bouton « Voir les graphiques »`);
  const gsHtml = renderToString(<GraphsStock range={range} today={today} lang={lang} spaceId="main" show={() => true} />);
  ok(!bad(gsHtml) && gsHtml.includes(lang === 'en' ? 'Stock value over time' : 'Valeur du stock dans le temps') && gsHtml.includes(lang === 'en' ? 'Most used products' : 'Produits les plus sortis'), `${lang} : page Graphiques : cartes du stock présentes`);
  if (lang === 'fr') ok(!/Stock value|New product|Running out/.test(html), 'fr : pas de texte anglais');
  else ok(!/Nouveau produit|Valeur du stock|Bientôt en rupture|Entrée</.test(html), 'en : pas de texte français dans les cartes');
}
(db as any).purchases = [];
for (const x of db.getProducts()) db.deleteProduct(x.id);
const emptyHtml = renderToString(<StockTab lang="fr" />);
ok(!bad(emptyHtml) && emptyHtml.includes('Aucun produit pour l&#x27;instant') , 'liste vide : message clair, sans erreur');
ok(calls === 0, `aucun appel réseau (${calls})`);
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
