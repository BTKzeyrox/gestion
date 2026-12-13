// Contrôle de la Caisse du vendeur (C8, côté site), sans réseau : règles pures, comparaison avec le serveur (bloc POS de df-api), appels au serveur avec une fausse réponse,
// menu par rôle, écran (FR et EN) et branchement. Garantie testée : le vendeur ne lit JAMAIS la copie locale des produits, du stock ni de l'argent. Lancer : npm run check:pos-seller
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const mem: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
g.window = g; g.document = { hidden: false, documentElement: {}, addEventListener() {}, removeEventListener() {} };
let netCalls = 0; g.fetch = async () => { netCalls++; throw new Error('RESEAU'); };

const { db } = await import('../src/db/store');
const { AppProvider } = await import('../src/context/AppContext');
const { PosSellerPage } = await import('../src/views/PosSellerPage');
const S = await import('../src/utils/posSeller');
const { menuFor, locate, reachableViews } = await import('../src/utils/menuGroups');
const { viewAllowedFor } = await import('../src/utils/roles');
type Cart = import('../src/utils/pos').Cart;

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const bad = (html: string) => /NaN|Infinity|undefined|\[object|\bnull\b/.test(html);
const read = (p: string) => fs.readFileSync(p, 'utf8');
const tFr = (fr: string, _en: string) => fr, tEn = (_fr: string, en: string) => en;

// ---------- 1) Qui peut vendre (et le serveur dit pareil) ----------
const src = read('supabase/functions/df-api/index.ts');
const blockStart = src.indexOf('// ===== BEGIN POS'), blockEnd = src.indexOf('// ===== END POS =====');
const server = new Function(`${transformSync(src.slice(src.indexOf('// ===== BEGIN ROLES'), src.indexOf('// ===== END ROLES =====')) + src.slice(blockStart, blockEnd), { loader: 'ts' }).code}\nreturn { posCanSell, posCleanSale, posSoldAt };`)() as { posCanSell: (me: any) => boolean; posCleanSale: (b: any) => any; posSoldAt: (raw: unknown, now: number) => unknown };
const users: any[] = [
  null, undefined, {}, { role: 'admin' }, { role: 'admin', can_sell: false }, { role: 'accountant', can_sell: true }, { role: 'employee' }, { role: 'employee', can_sell: true }, { role: 'employee', can_sell: false },
  { role: 'team_lead', can_sell: true }, { role: 'team_lead' }, { role: 'employee', can_sell: true, entry_only: true }, { role: 'employee', can_sell: 'true' }, { role: 'employee', can_sell: 1 },
  { role: 'inconnu', can_sell: true }, { role: 'employee', can_sell: true, entry_only: false }, { role: 'team_lead', can_sell: true, entry_only: true },
];
ok(users.every(u => S.canSellUser(u) === server.posCanSell(u)), `canSellUser = posCanSell du serveur sur ${users.length} cas (rien d'écart)`);
{
  const NOW = Date.parse('2026-12-07T10:00:00Z'), H = 3600_000;
  const cases: unknown[] = [undefined, null, 5, '', 'hier', '2026-12-07', {}, 'x'.repeat(50), ...[-300, -49, -24, -1, 0, 0.1, 0.16, 0.17, 1, 5].map(h => new Date(NOW + h * H).toISOString()), new Date(NOW - 8 * 24 * H + 1000).toISOString(), new Date(NOW - 8 * 24 * H - 1000).toISOString(), '2026-12-06T22:30:00.000Z', '2026-12-07T10:09:00Z', '2026-12-07T10:11:00Z', '2026-12-07T08:30:00+03:00'];
  ok(cases.every(c => JSON.stringify(S.soldAtInfo(c, NOW)) === JSON.stringify(server.posSoldAt(c, NOW))), `soldAtInfo (site) = posSoldAt (serveur) sur ${cases.length} cas (heure d'une vente hors ligne : mêmes règles)`);
}
ok(S.isSeller({ role: 'employee', can_sell: true }) && S.isSeller({ role: 'team_lead', can_sell: true }) && !S.isSeller({ role: 'admin' }) && !S.isSeller({ role: 'employee' }) && !S.isSeller(null), 'vendeur = autorisé et pas le responsable');
ok(JSON.stringify(S.sellerViews({ role: 'employee', can_sell: true })) === '["pos"]' && S.sellerViews({ role: 'employee' }).length === 0 && S.sellerViews({ role: 'admin' }).length === 0 && S.sellerViews({ role: 'accountant', can_sell: true }).length === 0, 'pages en plus d\'un vendeur : « pos » seulement ; rien pour les autres');

// ---------- 2) Produits reçus ----------
const raw = [
  { id: 'p1', name: 'Lait', category: 'Épicerie', unit: 'boîte', sell_price_ar: 3500.4, photo_url: 'https://x/y.jpg', storage_id: 's1', alert_threshold: 3, qty: 18.004, buy_price_ar: 2000, supplier_id: 'sup' },
  { id: 'p2', name: 'Sans prix', sell_price_ar: 0, qty: 5 }, { id: 'p3', name: 'Prix texte', sell_price_ar: '2800', qty: 5 }, { id: '', name: 'Sans id', sell_price_ar: 10 }, null, 'x', 7, { name: 'Pas d\'id', sell_price_ar: 5 },
  { id: 'p4', name: 5, unit: '', sell_price_ar: 100, qty: NaN, alert_threshold: -4 },
];
const sp = S.cleanSellerProducts(raw);
ok(sp.length === 2 && sp[0].id === 'p1' && sp[1].id === 'p4', 'produits : seuls ceux qui ont un identifiant et un prix de vente > 0 sont gardés');
ok(Object.keys(sp[0]).sort().join() === 'alert_threshold,category,favorite,id,name,photo_url,qty,sell_price_ar,storage_id,unit,zone_id,zone_order' && sp[0].sell_price_ar === 3500 && sp[0].qty === 18, 'produit : seulement les champs de vente (jamais de prix d\'achat ni de fournisseur), prix arrondi, stock à 2 décimales');
// C13 / P5 : favori du vendeur
const fav = S.cleanSellerProducts([{ id: 'f1', sell_price_ar: 100, favorite: true }, { id: 'f2', sell_price_ar: 100, favorite: 'oui' }, { id: 'f3', sell_price_ar: 100 }, { id: 'f4', sell_price_ar: 100, favorite: 1 }]);
ok(fav[0].favorite === true && fav.slice(1).every(x => x.favorite === false), 'vendeur : seul le vrai booléen true fait un favori (« oui », 1, absent = pas favori)');
ok(S.sellerAsProducts(fav)[0].favorite === true && S.sellerAsProducts(fav)[1].favorite === false, 'vendeur : le favori suit jusqu\'à la carte produit');
const sellerPage = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/<PosTopBar[\s\S]{0,2400}onSort: setSort[\s\S]{0,120}hide: \['week', 'month'\]/.test(sellerPage), 'page vendeur : tri dans la barre du haut, SANS « Plus vendus » (il n\'a pas les chiffres de vente)');
ok(/cols, onCols: setCols/.test(sellerPage) && /gridClass\(cols\)/.test(sellerPage) && !/grid-cols-2 sm:grid-cols-3 xl:grid-cols-4/.test(sellerPage), 'page vendeur : colonnes réglables, plus de grille écrite en dur');
ok(/searchProducts\(zoneProducts, qty, query, 60, sort\)/.test(sellerPage) && /zoneBarOn \? productsInView\(grid, view, products, searching\) : products/.test(sellerPage) && /noSold\(loadPosSort\(\)\)/.test(sellerPage), 'page vendeur : le tri est donné à la recherche ; un tri « Plus vendus » gardé sur l\'appareil par le responsable est ignoré');
const dev = fs.readFileSync('src/utils/posDevice.ts', 'utf8');
ok(/loadPosSort/.test(sellerPage) && /savePosSort/.test(sellerPage) && /loadPosCols/.test(sellerPage) && /savePosCols/.test(sellerPage), 'page vendeur : les réglages d\'affichage passent par utils/posDevice.ts');
ok(!/sale|cart|panier|vente|amount|total/i.test(dev.replace(/\/\/.*$/gm, '')), 'posDevice.ts : aucun mot de vente, de panier ou de montant dans le code (seulement tri et colonnes)');
ok(/if \(!query\.trim\(\)\) return;/.test(sellerPage), 'page vendeur : « Entrée » dans une recherche vide n\'ajoute rien');
ok(!/onToggleFavorite/.test(sellerPage), 'page vendeur : aucune étoile cliquable (marquer un favori est réservé au responsable)');
ok(sp[1].name === '' && sp[1].unit === 'unité' && sp[1].qty === 0 && sp[1].alert_threshold === 0 && !bad(JSON.stringify(sp)), 'produit abîmé : valeurs sûres (nom vide, « unité », 0), jamais NaN');
ok(S.cleanSellerProducts(null).length === 0 && S.cleanSellerProducts('x').length === 0 && S.cleanSellerProducts({}).length === 0, 'réponse qui n\'est pas une liste : liste vide');
const asP = S.sellerAsProducts(sp);
ok(asP.every(p => p.buy_price_ar === 0) && asP[0].sell_price_ar === 3500 && S.sellerQty(sp).get('p1') === 18, 'forme « produit » pour les composants : prix d\'achat à 0 ; stock lu avec le produit');

// ---------- 3) Identifiant de vente ----------
const ID_RE = /^[A-Za-z0-9_.-]{1,80}$/;
const ids = new Set<string>();
for (let i = 0; i < 2000; i++) ids.add(S.newSaleId());
ok([...ids].every(x => ID_RE.test(x)) && ids.size === 2000, 'identifiants : 2 000 identifiants valides pour le serveur, tous différents');
ok(ID_RE.test(S.newSaleId(() => 0, () => 0)) && ID_RE.test(S.newSaleId(() => 0.9999999999, () => 9_999_999_999_999)) && ID_RE.test(S.newSaleId(() => 0.5, () => 1_700_000_000_000)), 'identifiants : valides aussi aux valeurs extrêmes');
let k = 0; const keeper = S.createSaleIdKeeper(() => `id-${++k}`);
const c1: Cart = [{ product_id: 'p1', qty: 2 }, { product_id: 'p2', qty: 1 }];
const a = keeper.idFor(c1, '20000'), b = keeper.idFor(c1, '20000'), c = keeper.idFor([...c1].reverse(), ' 20000 ');
ok(a === b && a === c, 'même ticket et même montant (même ordre ou non, avec espaces) : MÊME identifiant (retour après une coupure)');
ok(keeper.idFor([{ product_id: 'p1', qty: 3 }, c1[1]], '20000') !== a && keeper.idFor(c1, '25000') !== keeper.idFor(c1, '20000'), 'ticket ou montant différent : nouvel identifiant');
const before = keeper.idFor(c1, '1'); keeper.clear();
ok(keeper.idFor(c1, '1') !== before, 'après une vente réussie (clear) : nouvel identifiant');

// ---------- 4) Corps de la demande ----------
const pr = S.sellerAsProducts([{ id: 'p1', name: 'Lait', category: '', unit: 'boîte', sell_price_ar: 3500, photo_url: '', storage_id: '', alert_threshold: 0, qty: 20, favorite: false }, { id: 'p2', name: 'Riz', category: '', unit: 'kg', sell_price_ar: 2800, photo_url: '', storage_id: '', alert_threshold: 0, qty: 50, favorite: true }]);
const cart2: Cart = [{ product_id: 'p1', qty: 2 }, { product_id: 'p2', qty: 1.5 }];
const body = S.sellerSaleBody('sale-1', cart2, pr, '20 000');
ok(body.ok && body.total === 11200 && body.change === 8800 && body.body.received === 20000, 'corps : total 11 200, monnaie 8 800, reçu 20 000 (« 20 000 » avec espace lu)');
ok(body.ok && Object.keys(body.body).sort().join() === 'lines,received,sale_id' && body.body.lines.every(l => Object.keys(l).sort().join() === 'product_id,qty'), 'corps : seulement identifiant, lignes (produit + quantité) et montant reçu');
ok(body.ok && !/price|total|date|by|sell|amount/.test(JSON.stringify(body.body).replace('sale_id', '')), 'corps : jamais de prix, de total, de date ni d\'auteur');
ok(body.ok && server.posCleanSale(body.body).ok === true, 'le serveur accepte ce que le site envoie (même règles)');
ok(!S.sellerSaleBody('s', [], pr, 100).ok && (S.sellerSaleBody('s', [], pr, 100) as any).error === 'empty', 'ticket vide : refusé avant le réseau');
ok((S.sellerSaleBody('s', cart2, pr, 100) as any).error === 'short' && (S.sellerSaleBody('s', cart2, pr, 'abc') as any).error === 'received' && (S.sellerSaleBody('s', cart2, pr, '') as any).error === 'received', 'reçu trop petit : short ; illisible ou vide : received');
const rnd = S.sellerSaleBody('s', cart2, pr, '11200,4');
ok(rnd.ok && Number.isInteger(rnd.body.received) && rnd.body.received === 11200, 'montant reçu toujours entier (11 200,4 → 11 200)');

// ---------- 5) Messages d'erreur ----------
const codes = ['stock', 'short', 'price_missing', 'product_missing', 'qty_decimal', 'forbidden', 'bad_received', 'received', 'empty', 'too_many', 'inconnu', undefined];
ok(codes.every(code => { const f = S.sellerErrorText(code, 409, ['Lait'], tFr), e = S.sellerErrorText(code, 409, ['Milk'], tEn); return f.length > 12 && e.length > 12 && f !== e && !/df_|sql|exception|undefined|null|\bNaN\b/i.test(f + e); }), 'messages FR et EN pour chaque refus, sans mot technique');
ok(/Lait/.test(S.sellerErrorText('stock', 409, ['Lait'], tFr)) && /Milk/.test(S.sellerErrorText('price_missing', 409, ['Milk'], tEn)), 'le produit en cause est nommé');
const off = S.sellerErrorText('whatever', 0, [], tFr);
ok(/PAS enregistrée/.test(off) && /qu'une fois/.test(off) && /NOT saved/.test(S.sellerErrorText(undefined, 0, [], tEn)), 'sans réseau : « PAS enregistrée », et on peut renvoyer (elle ne sera écrite qu\'une fois)');
ok(/PAS enregistrée/.test(S.sellerErrorText('x', 500, [], tFr)) && !/PAS enregistrée/.test(S.sellerErrorText('x', 422, [], tFr)), 'erreur du serveur (500) : « PAS enregistrée » ; autre refus : message général');

// ---------- 6) Ventes du jour ----------
const rawSales = [
  { id: 's1', no: 'V-20261130-001', date: '2026-11-30', time: '08:10', total: 7000, received: 10000, change: 3000, count: 2, by: 'u1', state: 'ok', returns: [], lines: [{ product_id: 'p1', name: 'Lait', qty: 2, price: 3500 }] },
  { id: 's2', no: 'V-20261130-002', date: '2026-11-30', time: '09:30', total: 5000, received: 5000, change: 0, count: 1, by: 'u1', state: 'partial', returns: [{ amount: 1500 }, { amount: 'x' }], lines: [{ product_id: 'p3', name: 'Savon', qty: 1, price: 5000 }, null] },
  { id: '', no: 'sans id' }, null, 'x', { id: 's3' },
];
const ss = S.cleanSellerSales(rawSales);
ok(ss.length === 2 && ss[0].no === 'V-20261130-002' && ss[1].no === 'V-20261130-001', 'ventes : les plus récentes d\'abord ; les lignes abîmées sont ignorées');
ok(ss[0].returned === 1500 && ss[0].state === 'partial' && ss[0].lines.length === 1 && !bad(JSON.stringify(ss)), 'ventes : montant rendu additionné (le texte ignoré), lignes saines, jamais NaN');
const dt = S.sellerDayTotal(ss);
ok(dt.count === 2 && dt.total === 12000 && dt.returned === 1500 && dt.net === 10500 && S.sellerDayTotal([]).net === 0, 'total du jour : 12 000 − 1 500 rendus = 10 500');
ok(S.cleanSellerSales(null).length === 0 && S.cleanSellerSales({}).length === 0, 'réponse qui n\'est pas une liste : liste vide');

// ---------- 7) Menu par rôle ----------
const ids2 = (role: string, hidden = '', extra: string[] = []) => menuFor(role, hidden, extra).map(x => x.id).join();
ok(ids2('employee') === menuFor('employee').map(x => x.id).join() && !ids2('employee').split(',').includes('pos'), 'opérateur sans autorisation : menu inchangé, pas de Caisse');
ok(ids2('employee', '', ['pos']).endsWith('pos') && menuFor('employee', '', ['pos']).find(x => x.id === 'pos')!.tabs[0].view === 'pos', 'opérateur vendeur : une entrée « Caisse » en plus');
ok(JSON.stringify(menuFor('team_lead')) === JSON.stringify(menuFor('team_lead', '', [])) && !reachableViews('team_lead').includes('pos'), 'chef d\'équipe sans autorisation : menu inchangé, pas de Caisse');
const tl = menuFor('team_lead', '', ['pos']);
ok(tl.some(x => x.id === 'stock' && x.tabs.length === 1 && x.tabs[0].view === 'pos') && reachableViews('team_lead', '', ['pos']).includes('pos') && !reachableViews('team_lead', '', ['pos']).includes('storage'), 'chef d\'équipe vendeur : « Stock » ne contient que la Caisse (jamais Stockage ni Achats)');
ok(!reachableViews('accountant', '', []).includes('pos') && JSON.stringify(menuFor('admin')) === JSON.stringify(menuFor('admin', '', [])), 'Comptable : pas de Caisse ; responsable : menu inchangé');
ok(!menuFor('employee', 'pos', ['pos']).some(x => x.id === 'pos') && !reachableViews('team_lead', 'pos', ['pos']).includes('pos'), 'le responsable peut cacher la Caisse (module « Caisse ») : elle disparaît aussi pour les vendeurs');
ok(locate('employee', 'pos', '', undefined, ['pos'])?.tab === 'pos' && locate('employee', 'pos') === null && locate('team_lead', 'pos') === null, '« où est la Caisse ? » : trouvée pour un vendeur, introuvable sinon');
ok(viewAllowedFor('team_lead', 'pos') === false && viewAllowedFor('accountant', 'pos') === false, 'roles.ts inchangé : le chef d\'équipe et le Comptable n\'ouvrent toujours pas « pos » par défaut');

// ---------- 8) Appels au serveur (fausse réponse) ----------
db.enterDemo('employee');
const calls: { path: string; init?: any }[] = [];
let reply: { ok: boolean; status: number; data: any } = { ok: true, status: 200, data: {} };
(db as any).api = async (path: string, init?: any) => { calls.push({ path, init }); return reply; };
reply = { ok: true, status: 200, data: { products: raw } };
let pp = await db.posSellerProducts();
ok(pp.ok && pp.products.length === 2 && calls[0].path === 'pos-products' && !calls[0].init, 'produits : appelle pos-products (lecture), liste nettoyée');
reply = { ok: false, status: 403, data: { error: 'x', code: 'forbidden' } }; pp = await db.posSellerProducts();
ok(!pp.ok && pp.status === 403 && pp.products.length === 0, 'produits : 403 → refusé, liste vide');
reply = { ok: false, status: 0, data: { error: 'Réseau indisponible.' } }; pp = await db.posSellerProducts();
ok(!pp.ok && pp.status === 0, 'produits : sans réseau → status 0');
calls.length = 0;
reply = { ok: true, status: 200, data: { ok: true, duplicate: false, sale: rawSales[0] } };
let sr = await db.posSellerSale('sale-1', cart2, pr, 20000);
const sent = JSON.parse(calls[0].init.body);
ok(sr.ok && sr.sale?.no === 'V-20261130-001' && sr.change === 3000 && calls[0].path === 'pos-sale' && calls[0].init.method === 'POST', 'vente : POST pos-sale, vente et monnaie lues dans la réponse du serveur');
ok(Object.keys(sent).sort().join() === 'lines,received,sale_id' && sent.sale_id === 'sale-1' && sent.received === 20000, 'vente : le corps envoyé ne contient que identifiant, lignes et reçu');
calls.length = 0; reply = { ok: true, status: 200, data: { ok: true, duplicate: true, sale: rawSales[0] } };
sr = await db.posSellerSale('sale-1', cart2, pr, 20000);
ok(sr.ok && sr.duplicate === true, 'même vente renvoyée : réponse « duplicate », traitée comme réussie');
reply = { ok: false, status: 409, data: { error: 'Stock insuffisant.', code: 'stock', id: 'p1', have: 1 } };
sr = await db.posSellerSale('sale-2', cart2, pr, 20000);
ok(!sr.ok && sr.code === 'stock' && sr.ids?.[0] === 'p1' && sr.status === 409, 'stock insuffisant : code et produit transmis à l\'écran');
reply = { ok: false, status: 0, data: { error: 'Réseau indisponible.' } };
sr = await db.posSellerSale('sale-3', cart2, pr, 20000);
ok(!sr.ok && sr.status === 0, 'sans réseau : échec status 0 (l\'écran dira « pas enregistrée »)');
reply = { ok: true, status: 200, data: { ok: true, sale: { id: '', no: '' } } };
sr = await db.posSellerSale('sale-4', cart2, pr, 20000);
ok(!sr.ok && sr.code === 'bad_answer', 'réponse du serveur illisible : échec, jamais de faux succès');
{
  const { sellerErrorText: errText, sellerReceiptText: rcpt } = await import('../src/utils/posSeller');
  const tr = (fr: string, _en: string) => fr;
  ok(/peut-être enregistrée/.test(errText('bad_answer', 502, [], tr)), 'réponse illisible : le message dit « peut-être enregistrée » (pas « pas enregistrée »)');
  const txt = rcpt({ no: 'V-12', total: 3000, change: 500, lines: [{ name: 'Riz', qty: 2, price: 1500 }] }, 'Rina', tr, n => `${n} Ar`);
  ok(txt.includes('Reçu V-12') && txt.includes('2 × Riz : 3000 Ar') && txt.includes('Total : 3000 Ar') && txt.includes('Monnaie rendue : 500 Ar') && txt.includes('Rina'), 'reçu texte : numéro, vendeur, ligne, total et monnaie');
  ok(!/achat|buy/i.test(txt), 'reçu texte : aucun prix d\'achat');
}
{
  const tk = fs.readFileSync('src/components/pos/PosTicket.tsx', 'utf8');
  ok(/data-pos-line-img/.test(tk) && /<SafeImage src=\{p\.photo_url\}/.test(tk) && /tileOf\(p\.name\)\.letter/.test(tk), 'ticket : petite image du produit à côté du nom, ou pastille avec la première lettre sans photo');
  ok(/alt=""/.test(tk.slice(tk.indexOf('data-pos-line-img'), tk.indexOf('data-pos-line-img') + 400)), 'ticket : image décorative (le nom reste lu à part)');
}
{
  const hq = fs.readFileSync('src/components/pos/PosHoldQuantity.tsx', 'utf8');
  ok(/data-pos-hold-photo/.test(hq) && /<SafeImage src=\{product\.photo_url\}/.test(hq) && /object-contain/.test(hq), 'appui long : grande photo du produit entière (sans coupure) en haut de la fenêtre Quantité');
  ok(/data-pos-hold-tile/.test(hq) && /tile\.letter/.test(hq), 'appui long : sans photo, grande pastille avec la première lettre');
  ok(/data-pos-hold-fullscreen/.test(hq) && /e\.key === 'Escape'/.test(hq) && /e\.stopPropagation\(\); setBig\(false\)/.test(hq), 'appui long : toucher la photo = plein écran ; un toucher ou Échap ferme la photo seulement (pas la fenêtre Quantité)');
  const css = fs.readFileSync('src/index.css', 'utf8');
  ok(hq.indexOf('data-pos-hold-photo') < hq.indexOf('data-pos-hold-keypad') && hq.indexOf('className="hq-photo') < hq.indexOf('className="hq-side"'), 'appui long : la photo est à GAUCHE (avant) et les chiffres à DROITE (après)');
  ok(/\.hq-sheet \{ display: flex;/.test(css) && /flex: 0 0 40%/.test(css), 'appui long : téléphone en hauteur : photo à gauche (40 %) sur tablette ; sur téléphone en hauteur : photo en grand au-dessus, entière');
  ok(/min-width: 640px\) and \(orientation: portrait\)[\s\S]*?max-width: 680px/.test(css), 'appui long : tablette en hauteur : fenêtre centrée de 680 px, photo 50 %');
  ok(/min-width: 640px\) and \(orientation: landscape\) and \(min-height: 541px\)[\s\S]*?max-width: 980px[\s\S]*?flex-basis: 55%/.test(css), 'appui long : tablette couchée et grand écran : fenêtre de 980 px, photo 55 %');
  ok(/orientation: landscape\) and \(max-height: 540px\)[\s\S]*?height: 100dvh[\s\S]*?repeat\(4/.test(css) && /\.hq-key \{ min-height: 44px; \}/.test(css), 'appui long : téléphone couché : tout l\'écran, photo 50 %, clavier sur 4 colonnes, touches d\'au moins 44 px');
}
{
  const R = await import('../src/utils/posSellerReturn');
  const S = await import('../src/utils/posSeller');
  const mkSale = (over: any = {}) => ({ id: 's1', no: 'V-20261208-001', date: '2026-12-08', time: '10:00', total: 5000, received: 5000, change: 0, count: 2, by: 'u1', state: 'ok', returned: 0, discount: 0, at: new Date().toISOString(), lines: [{ product_id: 'a', name: 'Riz', qty: 2, price: 1000, returned: 0 }, { product_id: 'b', name: 'Huile', qty: 1, price: 3000, returned: 0 }], ...over });
  const rule = { on: true, max_ar: 20000, hours: 24 };
  ok(R.refundValue(mkSale(), [{ product_id: 'a', qty: 1 }]) === 1000 && R.refundValue(mkSale(), [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }]) === 5000, 'retour : montant rendu = quantité × prix payé');
  ok(R.refundValue(mkSale({ total: 4500, discount: 500 }), [{ product_id: 'b', qty: 1 }]) === 2700, 'retour d\'une vente avec remise : rendu au prorata de ce qui a été payé (3000 × 4500 / 5000 = 2700, comme la base)');
  ok(R.refundValue(mkSale({ lines: [{ product_id: 'a', name: 'Riz', qty: 2, price: 1000, returned: 1 }] }), [{ product_id: 'a', qty: 5 }]) === 1000, 'retour : jamais plus que le reste retournable (déjà rendu 1 sur 2)');
  ok(R.exchangeBalance(1000, 3000).pay === 2000 && R.exchangeBalance(1000, 3000).back === 0 && R.exchangeBalance(3000, 1000).back === 2000 && R.exchangeBalance(3000, 1000).pay === 0 && R.exchangeBalance(2000, 2000).pay === 0, 'échange : « le client paie » ou « à rendre au client » (la valeur rendue est déduite du nouveau prix)');
  ok(R.returnBlock(mkSale(), rule, Date.now()) === null && R.returnBlock(mkSale(), { ...rule, on: false }, Date.now()) === 'off', 'boutons Retour/Échanger : cachés si le réglage est éteint');
  ok(R.returnBlock(mkSale({ state: 'pending' }), rule, Date.now()) === 'done', 'boutons cachés sur une vente pas encore envoyée au serveur (sans réseau)');
  ok(R.returnBlock(mkSale({ state: 'cancelled' }), rule, Date.now()) === 'done' && R.returnBlock(mkSale({ lines: [{ product_id: 'a', name: 'Riz', qty: 1, price: 1000, returned: 1 }] }), rule, Date.now()) === 'done', 'boutons cachés si tout est déjà rendu ou annulé');
  ok(R.returnBlock(mkSale({ at: new Date(Date.now() - 25 * 3600_000).toISOString() }), rule, Date.now()) === 'old' && R.returnBlock(mkSale({ at: new Date(Date.now() - 23 * 3600_000).toISOString() }), rule, Date.now()) === null, 'boutons cachés après la durée maximale (24 h)');
  ok(R.cleanReturnRule({ on: true, max_ar: 5000, hours: 6 }).max_ar === 5000 && R.cleanReturnRule({ on: 'true', max_ar: -1, hours: 0 }).on === false && R.cleanReturnRule(undefined).max_ar === 20000 && R.cleanReturnRule(null).hours === 24, 'réglage lu du serveur : mauvais texte = éteint, 20 000 Ar et 24 h par défaut');
  ok(R.reasonText('', '') === '' && R.reasonText('defect', '') === 'Produit abîmé ou défaut' && R.reasonText('other', '  mon   texte ') === 'mon texte' && R.RETURN_REASONS.find(x => x.id === 'defect')!.restock === false && R.RETURN_REASONS.find(x => x.id === 'change')!.restock === true, 'raisons : le texte français est envoyé ; « produit abîmé » ne remet pas en stock au départ');
  let k = 0; const keeper = R.createOpIdKeeper(() => 'id' + (++k));
  ok(keeper.idFor('x') === 'id1' && keeper.idFor('x') === 'id1' && keeper.idFor('y') === 'id2', 'identifiant d\'opération : le même tant que la demande ne change pas (renvoi après coupure = une seule écriture)');
  const rb = R.returnBody('r1', 's1', [{ product_id: 'a', qty: 1 }, { product_id: 'b', qty: 0 }], 'Défaut', false);
  ok(JSON.stringify(Object.keys(rb).sort()) === JSON.stringify(['kind', 'picks', 'reason', 'restock', 'return_id', 'sale_id']) && rb.picks.length === 1 && rb.restock === false, 'corps du retour : seulement produit + quantité, raison, remise en stock (jamais de prix ni de montant)');
  const eb = R.exchangeBody('e1', 's1', [{ product_id: 'a', qty: 1 }], 'n1', [{ product_id: 'b', qty: 1 }], 2000.4, 'Change', true);
  ok(JSON.stringify(Object.keys(eb).sort()) === JSON.stringify(['exchange_id', 'lines', 'new_sale_id', 'paid', 'picks', 'reason', 'restock', 'sale_id']) && eb.paid === 2000, 'corps de l\'échange : seulement produits + quantités, payé entier, raison (jamais de prix)');
  const cs = S.cleanSellerSales([{ id: 's1', no: 'V-1', total: 5000, discount: 500, created_at: '2026-12-08T10:00:00Z', lines: [{ product_id: 'a', name: 'Riz', qty: 3, price: 1000 }], returns: [{ amount: 1000, lines: [{ product_id: 'a', qty: 1 }] }, { amount: 1000, lines: [{ product_id: 'a', qty: 1 }] }] }])[0];
  ok(cs.lines[0].returned === 2 && cs.discount === 500 && cs.at === '2026-12-08T10:00:00Z' && cs.returned === 2000, 'ventes du vendeur : quantité déjà rendue par ligne, remise et heure lues');
  for (const code of ['seller_off', 'not_yours', 'reason', 'too_old', 'over_limit', 'already', 'qty']) ok(!/La vente n'a pas pu|The sale could not/.test(S.sellerErrorText(code, 422, [], (fr: string) => fr)) && S.sellerErrorText(code, 422, [], (fr: string) => fr).length > 10, `erreur « ${code} » : message clair pour le vendeur`);
  const sh = fs.readFileSync('src/components/pos/PosSellerReturnSheet.tsx', 'utf8'), ss = fs.readFileSync('src/components/pos/PosSellerSales.tsx', 'utf8'), pg2 = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
  ok(/data-pos-return-confirm/.test(sh) && /db\.posSellerReturn\(/.test(sh) && /db\.posSellerExchange\(/.test(sh) && /createOpIdKeeper/.test(sh), 'fenêtre Retour/Échange : appelle le serveur (jamais la copie locale) avec un identifiant gardé');
  ok(/reason\.length >= 3/.test(sh) && /refund > rule\.max_ar/.test(sh) && /navigator\.onLine/.test(sh) && /!busy/.test(sh), 'fenêtre : raison obligatoire, plafond, réseau et double clic vérifiés avant d\'envoyer');
  ok(/returnBlock\(s, rule, Date\.now\(\)\) === null/.test(ss) && /data-pos-exchange/.test(ss) && /data-pos-return\b/.test(ss), '« Mes ventes » : Retour et Échanger seulement si permis');
  ok(/<PosSellerReturnSheet/.test(pg2) && /setReturnRule\(r\.returns\)/.test(pg2), 'page vendeur : la fenêtre s\'ouvre, le réglage vient du serveur avec la liste des produits');
  const st = fs.readFileSync('src/db/parts/stock.ts', 'utf8');
  ok(/this\.api\('pos-return'/.test(st) && /this\.api\('pos-exchange'/.test(st) && !/addStockMove\([^)]*posSeller/.test(st), 'site : retour et échange du vendeur passent par le serveur, rien n\'est écrit sur l\'appareil');
}
calls.length = 0;
const bad1 = await db.posSellerSale('s', [], pr, 100), bad2 = await db.posSellerSale('s', cart2, pr, 5);
ok(!bad1.ok && !bad2.ok && bad2.code === 'short' && calls.length === 0, 'ticket vide ou reçu trop petit : refusé SANS appeler le serveur');
reply = { ok: true, status: 200, data: { date: '2026-11-30', sales: rawSales } };
const sl = await db.posSellerSales();
ok(sl.ok && sl.sales.length === 2 && sl.date === '2026-11-30' && calls[0].path === 'pos-sales', 'ventes du jour : appelle pos-sales, liste nettoyée');
reply = { ok: false, status: 500, data: {} }; ok(!(await db.posSellerSales()).ok, 'ventes du jour : erreur 500 → échec propre');

// ---------- 9) Écran ----------
mem.delta_lang = 'fr';
const html = renderToString(<AppProvider><PosSellerPage /></AppProvider>).replace(/<!-- -->/g, '');
mem.delta_lang = 'en';
const htmlEn = renderToString(<AppProvider><PosSellerPage /></AppProvider>).replace(/<!-- -->/g, '');
ok(!bad(html) && !bad(htmlEn) && html.length > 800, 'écran vendeur : s\'affiche en FR et EN sans NaN ni undefined');
ok(html.includes('Caisse') && html.includes('Mes ventes') && html.includes('Nom du produit') && html.includes('Chargement des produits') && html.includes('data-pos-seller-page'), 'FR : titre, onglets, recherche, chargement');
ok(htmlEn.includes('Cash register') && htmlEn.includes('My sales') && htmlEn.includes('Product name') && htmlEn.includes('Loading products') && !/Mes ventes|Nom du produit|Chargement/.test(htmlEn), 'EN : mêmes éléments en anglais, aucun libellé français');
ok(read('src/views/PosSellerPage.tsx').includes('Sans réseau, vous pouvez continuer') && read('src/views/PosSellerPage.tsx').includes('Without a network you can keep going') && /help=\{helpText\}/.test(read('src/views/PosSellerPage.tsx')) && !html.includes('Il faut du réseau'), 'la page Réglages dit que la Caisse marche sans réseau (C14)');
ok(html.includes('data-pos-calc-toggle') && !html.includes('data-pos-calc-panel'), 'calculatrice : bouton présent, masquée au départ');
// Garantie : jamais la copie locale
const page = read('src/views/PosSellerPage.tsx');
ok(!/db\.(getProducts|getStockMoves|getCash|getStockSpaces|sellCart|getPosSettings|getUsers|getInvoices|getClients|getSuppliers)\b/.test(page) && !/buy_price|supplier/.test(page.replace(/\/\/.*$/gm, '')), 'le vendeur ne lit JAMAIS la copie locale (produits, stock, argent, clients, fournisseurs) et ne touche à aucun prix d\'achat');
ok(/db\.posSellerProducts\(\)/.test(page) && /db\.posSellerSale\(/.test(page) && /db\.posSellerSales\(\)/.test(page) && /db\.posSellerSendBody\(pendingBody\(/.test(page), 'tout passe par les appels au serveur (produits, vente, ventes du jour, renvoi d\'une vente gardée)');
ok(/createSaleIdKeeper/.test(page) && /keeper\.idFor\(cart, received, dr\.discount, dIn\?\.paid\)/.test(page) && /keeper\.clear\(\)/.test(page) && /createSaleLock\(\)/.test(page) && /lock\.take\(\)/.test(page), 'identifiant de vente gardé après une coupure, double toucher bloqué');
ok(!/localStorage|sessionStorage|indexedDB/.test(page), 'la page ne touche JAMAIS le stockage local elle-même (la file des ventes sans réseau passe par utils/useSellerOffline.ts puis utils/posSellerDevice.ts)');
ok(/useSellerOffline\(/.test(page) && /PosSellerOfflineBar/.test(page) && /off\.queueSale\(mk\.sale\)/.test(page) && /\} else if \(r\.status === 0 \|\| r\.status >= 500 \|\| r\.status === 401\) \{/.test(page), 'C14 : sans réseau, panne du serveur ou session expirée → la vente est gardée dans la file ; un refus clair du serveur (stock, prix…) ne l\'est JAMAIS');
ok(/stockAfterPending\(serverList, off\.box\.pending\)/.test(page) && /pendingAsSales\(off\.box\.pending/.test(page) && /makePending\(id, cart, products, received/.test(page), 'C14 : stock affiché = dernier stock − ventes en attente ; « Mes ventes » montre celles en attente ; même identifiant que l\'envoi en ligne');
{
  const hook = read('src/utils/useSellerOffline.ts');
  ok(!/setInterval/.test(hook) && /\.stopped && alive\.current\) timer\.current = setTimeout/.test(hook) && /if \(busy\.current \|\| !ownerId\) return;/.test(hook), 'C14 : jamais de minuteur à répétition ; un seul envoi à la fois ; un nouvel essai seulement après un échec ET s\'il reste des ventes');
  ok(/addEventListener\('online'/.test(hook) && /visibilitychange/.test(hook) && /if \(!saved && must\) return false;/.test(hook), 'C14 : envoi au retour du réseau et de l\'écran ; une vente n\'est jamais annoncée « gardée » si l\'appareil refuse de l\'écrire');
}
{
  const bar = read('src/components/pos/PosSellerOfflineBar.tsx');
  ok(/data-pos-offline-send/.test(bar) && /data-pos-review-retry/.test(bar) && /data-pos-review-drop/.test(bar) && /return null;/.test(bar) && !/localStorage|fetch\(/.test(bar), 'C14 : le bandeau a « Envoyer maintenant », « Renvoyer », « Supprimer », ne montre rien quand tout va bien et ne touche ni au stockage ni au réseau');
}

// ---------- 10) Branchement ----------
const app = read('src/App.tsx'), side = read('src/components/Sidebar.tsx'), emp = read('src/views/admin/EmployeesManagement.tsx'), types = read('src/types/index.ts');
const guarded = (app.match(/activeView === 'pos' && isSeller\(viewUser\) && !isViewHidden\(readCompany\(db\.getSettings\(\)\.company\)\.modules\.hidden, 'pos'\)/g) || []).length;
ok(guarded === 2 && /const PosSellerPage = lazy(Retry)?\(\(\) => import\('\.\/views\/PosSellerPage'\)/.test(app), 'App : la page vendeur n\'est montrée que pour un vendeur et si la Caisse n\'est pas cachée (opérateur ET chef d\'équipe)');
ok(app.indexOf("<PosSellerPage />") > app.indexOf("viewUser.role === 'team_lead' ? (") && !/viewUser\.role === 'admin' \? \([\s\S]{0,40}PosSellerPage/.test(app), 'App : jamais dans la partie du responsable (qui garde sa Caisse complète)');
ok(/sellerViews\(viewUser\)/.test(app) && /locate\(viewUser\.role, activeView, hiddenCsv, getStatsTab\(\), sellerExtra\)/.test(app), 'App : le menu fusionné connaît les pages du vendeur');
ok(/isAdmin \|\| isSeller\(currentUser\)/.test(side) && /it\.id === 'pos' && isSeller\(currentUser\)/.test(side) && (side.match(/sellerExtra/g) || []).length >= 5, 'menu latéral : entrée « Caisse » pour le vendeur (mode liste et mode fusionné)');
ok(/data-employee-can-sell/.test(emp) && /Peut vendre \(Caisse\)/.test(emp) && /\(editingUser\.role === 'employee' \|\| editingUser\.role === 'team_lead'\) && !\(editingUser as any\)\.entry_only/.test(emp), 'fiche employé : interrupteur « Peut vendre (Caisse) » seulement pour opérateur / chef d\'équipe avec compte');
ok(/\.\.\.\(\(editingUser\.role === 'employee' \|\| editingUser\.role === 'team_lead'\) && !\(editingUser as any\)\.entry_only \? \{ can_sell: editCanSell \} : \{\}\)/.test(emp) && /can_sell\?: boolean/.test(types), 'fiche employé : la valeur est enregistrée avec l\'employé ; type User.can_sell');
// ---------- 11) « Voir comme » Vendeur (aperçu depuis le compte du responsable) ----------
const modal = read('src/components/CVViewerModal.tsx');
ok(/const \[sellerPreview, setSellerPreview\] = useState\(false\)/.test(app) && /\.\.\.\(sellerPreview && viewAs === 'employee' \? \{ can_sell: true \} : \{\}\)/.test(app), 'aperçu : « can_sell » n\'est ajouté à la vue QUE pour « Voir comme » Opérateur en mode Vendeur (jamais pour le Comptable, le Chef d\'équipe ni le Responsable)');
ok(/const asSeller = seller && r === 'employee';/.test(app) && /setActiveView\(asSeller \? 'pos' : 'feed'\)/.test(app) && /setSellerPreview\(asSeller\)/.test(app), 'aperçu : choisir « Vendeur » arrive directement sur la Caisse du vendeur ; tout autre choix remet l\'aperçu à zéro');
ok(/setSellerPreview\(false\);\n\s*try \{ await Promise\.race/.test(app), 'aperçu : la déconnexion remet l\'aperçu à zéro');
ok(/data-view-as-seller/.test(modal) && /onViewAs\('employee', true\)/.test(modal) && /une vente faite est une vraie vente/.test(modal), 'fiche du responsable : bouton « Vendeur » dans « Voir comme », avec l\'avertissement que la vente est réelle');
ok(/aria-pressed=\{viewAs === r && !\(r === 'employee' && sellerPreview\)\}/.test(modal) && /sellerPreview=\{sellerPreview\}/.test(app), 'fiche du responsable : « Opérateur » et « Vendeur » ne sont jamais allumés ensemble');
const asView = (admin: any, preview: boolean, viewAs: string) => (admin.role === 'admin' && viewAs !== 'admin' ? { ...admin, role: viewAs, ...(preview && viewAs === 'employee' ? { can_sell: true } : {}) } : admin);
ok(S.isSeller(asView({ id: 'a', role: 'admin' }, true, 'employee')) && !S.isSeller(asView({ id: 'a', role: 'admin' }, false, 'employee')) && !S.isSeller(asView({ id: 'a', role: 'admin' }, true, 'accountant')) && !S.isSeller(asView({ id: 'a', role: 'admin' }, true, 'team_lead')) && !S.isSeller(asView({ id: 'a', role: 'admin' }, true, 'admin')), 'aperçu : avec la règle de l\'écran, seul « Opérateur + Vendeur » donne la Caisse du vendeur');
ok(JSON.stringify(menuFor('employee', '', S.sellerViews(asView({ id: 'a', role: 'admin' }, true, 'employee')))).includes('"pos"') && !JSON.stringify(menuFor('employee', '', S.sellerViews(asView({ id: 'a', role: 'admin' }, false, 'employee')))).includes('"id":"pos"'), 'aperçu : le menu de l\'aperçu Vendeur contient la Caisse, celui de l\'aperçu Opérateur non');

// Stockages séparés (demande de BTK) : un seul stockage vend à la fois, rien ne se mélange
{
  const mk = (id: string, storage: string, q: number): any => ({ id, name: id, category: '', unit: 'u', sell_price_ar: 1000, photo_url: '', storage_id: storage, alert_threshold: 0, qty: q, favorite: false });
  const L = [mk('a', '', 5), mk('b', 'depot', 3), mk('c', 'main', 2), mk('d', 'depot', 0)];
  const sp = S.sellerSpaces(L);
  ok(sp.length === 2 && sp[0].id === 'main' && sp[0].name === 'Stockage 1' && sp[1].id === 'depot' && sp[1].name === 'Stockage 2', 'vendeur : deux stockages, « main » en premier, nommés Stockage 1 et 2');
  const A = await import('../src/utils/posSellerAdd');
  ok(JSON.stringify(A.checkAddDraft({ name: '  Savon   neuf ', price: '2 500', qty: '12' })) === JSON.stringify({ ok: true, clean: { name: 'Savon neuf', sell_price_ar: 2500, qty: 12 } }), 'nouveau produit : nom propre, prix avec espaces, quantité');
  ok(A.checkAddDraft({ name: 'A', price: '1000', qty: '' }).ok === true && (A.checkAddDraft({ name: 'A', price: '1000', qty: '' }) as any).clean.qty === 0, 'nouveau produit : quantité vide = 0');
  ok([['', '100', '1', 'name'], ['A', '', '1', 'price'], ['A', '0', '1', 'price'], ['A', '10,5', '1', 'price'], ['A', '1e3', '1', 'price'], ['A', '5000000000', '1', 'price'], ['A', '100', '-1', 'qty'], ['A', '100', '1,5', 'qty'], ['A', '100', '2000000', 'qty']].every(([n, p, q, e]) => (A.checkAddDraft({ name: n, price: p, qty: q }) as any).error === e), 'nouveau produit : nom vide, prix 0 ou décimal ou énorme, quantité négative ou décimale refusés');
  ok(A.newProductId() !== A.newProductId() && /^pv-[a-z0-9]+$/.test(A.newProductId()), 'nouveau produit : identifiants uniques');
  const addSrc = fs.readFileSync('src/components/pos/PosSellerAddProduct.tsx', 'utf8'), pageSrc = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
  ok(/onKeyDown=\{next\(priceRef\)\}/.test(addSrc) && /onKeyDown=\{next\(qtyRef\)\}/.test(addSrc) && /if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); void save\(true\)/.test(addSrc), 'nouveau produit : Entrée passe au champ suivant, Entrée dans la quantité = ajouter un autre');
  ok(/idRef\.current = newProductId\(\);/.test(addSrc) && !/idRef\.current = newProductId\(\);[\s\S]{0,40}if \(!r\.ok\)/.test(addSrc) && /nameRef\.current\?\.focus\(\)/.test(addSrc), 'nouveau produit : l\'identifiant ne change qu\'après un succès, le curseur revient sur le nom');
  ok(/\{canAdd && <PosSettingsAction[\s\S]{0,400}data-pos-add-open|\{canAdd && <PosSettingsAction data="data-pos-add-open"/.test(pageSrc) && /setCanAdd\(r\.canAdd === true\)/.test(pageSrc) && /\{addOpen && canAdd && <PosSellerAddProduct/.test(pageSrc), 'caisse vendeur : le bouton « Nouveau produit » n\'apparaît que si le serveur dit que c\'est autorisé');
  // ---- Nouveau produit sur téléphone : la fenêtre reste dans la zone que le clavier n'atteint pas ----
  const VV = await import('../src/utils/useVisualViewport');
  ok(JSON.stringify(VV.viewportBox({ height: 800, offsetTop: 0 }, 800)) === '{"top":0,"height":800}' && JSON.stringify(VV.viewportBox({ height: 410.4, offsetTop: 0 }, 800)) === '{"top":0,"height":410}' && JSON.stringify(VV.viewportBox({ height: 410, offsetTop: 96.6 }, 800)) === '{"top":97,"height":410}', 'zone visible : tout l\'écran sans clavier ; avec clavier, sa hauteur et son décalage du haut');
  ok([null, undefined, { height: NaN, offsetTop: 0 }, { height: 30, offsetTop: 0 }, { height: 0, offsetTop: 0 }].every(v => JSON.stringify(VV.viewportBox(v as any, 700)) === '{"top":0,"height":700}') && VV.viewportBox({ height: 500, offsetTop: -20 }, 700).top === 0 && VV.viewportBox({ height: 500, offsetTop: NaN }, 700).top === 0, 'zone visible : navigateur sans visualViewport ou valeurs fausses = tout l\'écran ; jamais de décalage négatif');
  ok(/useVisualViewportBox\(\)/.test(addSrc) && /style=\{\{ top: box\.top, height: box\.height,/.test(addSrc) && /items-start sm:items-center/.test(addSrc) && !/items-end/.test(addSrc) && !/94dvh/.test(addSrc), 'nouveau produit : la fenêtre s\'affiche EN HAUT, à la hauteur de la zone visible (plus collée en bas derrière le clavier)');
  ok(/data-pos-add-scroll/.test(addSrc) && /overflow-y-auto/.test(addSrc) && addSrc.indexOf('data-pos-add-footer') > addSrc.indexOf('data-pos-add-scroll') && /data-pos-add-footer/.test(addSrc) && /data-pos-add-save/.test(addSrc.slice(addSrc.indexOf('data-pos-add-footer'))) && /data-pos-add-another/.test(addSrc.slice(addSrc.indexOf('data-pos-add-footer'))), 'nouveau produit : le contenu défile, les boutons « Enregistrer » restent en bas de la zone visible');
  ok(/onFocusCapture=\{e => \{[^}]*scrollIntoView/.test(addSrc), 'nouveau produit : le champ touché est ramené dans la zone visible');
  ok(/if \(finePointer\(\)\) bad\?\.focus\(\);\s*\/\/[^\n]*\n\s*else bad\?\.scrollIntoView/.test(addSrc) && !/\.current\?\.focus\(\);\s*\n\s*return;/.test(addSrc) && (addSrc.match(/autoFocus=/g) || []).length === 1 && /autoFocus=\{finePointer\(\)\}/.test(addSrc), 'nouveau produit : le clavier ne s\'ouvre JAMAIS tout seul sur téléphone (ni à l\'ouverture, ni après une erreur) ; curseur automatique seulement avec une souris');
  const paySrc = fs.readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8');
  ok(/useEffect\(\(\) => \{ if \(finePointer\(\)\) ref\.current\?\.focus\(\); \}, \[\]\);/.test(paySrc) && !/useEffect\(\(\) => \{ ref\.current\?\.focus\(\); \}, \[\]\);/.test(paySrc), 'paiement : le clavier ne s\'ouvre pas tout seul sur tablette (curseur automatique seulement avec une souris)');
  ok(/autoFocus=\{finePointer\(\)\}/.test(addSrc) && /if \(finePointer\(\)\) setTimeout\(\(\) => nameRef\.current\?\.focus\(\), 0\)/.test(addSrc) && !/ autoFocus value=/.test(addSrc), 'nouveau produit : pas de clavier tout seul sur tablette, ni après « ajouter un autre »');
  const named = S.sellerSpaces(L, { main: 'Boutique', depot: 'Réserve' });
  ok(named[0].name === 'Boutique' && named[1].name === 'Réserve' && S.sellerSpaces(L, { depot: 'Réserve' })[0].name === 'Stockage 1', 'vendeur : les vrais noms des stockages ; « Stockage N » seulement s\'ils manquent');
  ok(JSON.stringify(S.cleanSpaceNames([{ id: 'main', name: '  Ma   boutique ' }, { id: 'BAD id', name: 'x' }, { id: 'a', name: '' }, { id: 'b', name: 5 }, null, 'z'])) === JSON.stringify({ main: 'Ma boutique' }) && JSON.stringify(S.cleanSpaceNames('nope')) === '{}', 'noms reçus : on ne garde que id valide + nom texte court');
  ok(S.sellerInSpace(L, 'main').map(p => p.id).join() === 'a,c' && S.sellerInSpace(L, 'depot').map(p => p.id).join() === 'b,d', 'vendeur : chaque stockage ne montre que ses produits');
  ok(S.sellerSpaces([mk('x', '', 1), mk('y', 'main', 1)]).length === 1 && S.sellerSpaces([]).length === 0, 'vendeur : un seul stockage ou aucun produit = pas de choix');
  const page = read('src/views/PosSellerPage.tsx');
  ok(/<PosSettingsButton[^]*?tabs=\{settingsTabs\}/.test(page) && /settingsTabs[^]*?data-pos-settings-space/.test(page) && !/chips=\{spaces/.test(page), 'vendeur : le choix du stockage est dans la page Réglages (engrenage), plus sur la page de vente');
  ok(/data-pos-add-top/.test(page) && /canAdd && <button[^]*?data-pos-add-top/.test(page) && /id: 'products'/.test(page) && /id: 'storage'/.test(page), 'vendeur : bouton « + Produit » en haut (si autorisé) ; Réglages en onglets Stockage / Produits / Compte');
  ok(/data-pos-space-chip/.test(page) && /disabled=\{cart\.length > 0 && current\?\.id !== s\.id\}/.test(page) && /sellerInSpace\(list, current\.id\)/.test(page), 'vendeur : sélecteur de stockage, bloqué tant que le ticket n\'est pas vide, liste filtrée');
  ok(!/localStorage/.test(page) && /loadPosSpace/.test(page), 'vendeur : le choix passe par posDevice (la page ne touche jamais le stockage local)');
}

ok(netCalls === 0, `aucun appel réseau réel (${netCalls})`);

// ---- Remise du vendeur : vers le bas seulement, plafond du serveur, jamais de prix envoyé ----
{
  const { sellerSaleBody: body, createSaleIdKeeper: mkKeeper } = await import('../src/utils/posSeller');
  const prods = [{ id: 'p1', name: 'A', sell_price_ar: 1000 }] as any;
  const cart1 = [{ product_id: 'p1', qty: 2 }] as any;
  const b0 = body('s1', cart1, prods, 2000);
  ok(b0.ok && b0.total === 2000 && !('discount' in b0.body), 'sans remise : corps comme avant (pas de champ remise)');
  const b1 = body('s1', cart1, prods, 1800, undefined, 200);
  ok(b1.ok && b1.total === 1800 && b1.body.discount === 200 && b1.body.received === 1800, 'remise 200 : à payer 1800, la remise part au serveur');
  ok(!body('s1', cart1, prods, 2000, undefined, 2000).ok && !body('s1', cart1, prods, 2000, undefined, -5).ok && !body('s1', cart1, prods, 2000, undefined, 1.5).ok, 'remise refusée : toute la vente, négative (hausse de prix) ou décimale');
  ok(!body('s1', cart1, prods, 1500, undefined, 200).ok, 'reçu plus petit que le total après remise : refusé');
  const kp = mkKeeper(() => 'X' + Math.random());
  ok(kp.idFor(cart1, '2000', 0) === kp.idFor(cart1, '2000', 0) && kp.idFor(cart1, '2000', 0) !== kp.idFor(cart1, '2000', 100), 'autre remise = autre identifiant de vente');
  const pg = read('src/views/PosSellerPage.tsx'), pay = read('src/components/pos/PosPaySheet.tsx');
  ok(/discountOn=\{discountCfg\.on\}/.test(pg) && /maxPct=\{discountCfg\.max_pct\}/.test(pg) && /round50: false/.test(pg), 'page vendeur : remise seulement si le serveur la permet, plafond du serveur, pas d\'arrondi');
  ok(/data-pos-discount/.test(pay), 'fenêtre de paiement : champ remise présent');
}

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
