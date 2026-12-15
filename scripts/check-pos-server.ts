// Contrôle du serveur de la Caisse (C8) : le VRAI code du bloc POS et des routes pos-* de df-api est extrait et joué avec une fausse base (aucun réseau).
// Il compare aussi les règles du serveur à celles du site (utils/pos.ts) et aux erreurs de la migration SQL. Lancer : npm run check:pos-server
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { cleanQty, parseSaleNote } from '../src/utils/pos';
import { moveDelta } from '../src/utils/stock';
import type { Product } from '../src/types';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const src = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const sql = fs.readFileSync('supabase/migrations/20261129_create_df_sales.sql', 'utf8').replace(/^--.*$/gm, '');
const grab = (a: string, b: string): string => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`bloc introuvable : ${a}`); return src.slice(i, j); };
const block = grab('// ===== BEGIN ROLES', '// ===== END ROLES =====') + grab('// ===== BEGIN POS', '// ===== END POS =====');
const routes = grab('// ---------- Caisse (C8) : vendre, rendre, lister ----------', "// ---------- Journal d'audit : écriture");
const js = transformSync(`${block}\n${routes}\nreturn { posCleanSale, posCleanReturn, posCleanExchange, posExchangeRoute, posErrorOf, posSellerProduct, posCanSell, posCanReturn, posSalesScope, posDelta, POS_ERRORS, posSaleRoute, posReturnRoute, posProductsRoute, posSalesRoute, posSoldAt, posSpaceRequestRoute, posSpaceDecisionRoute, posProductAddRoute, posZoneAssignRoute, posAssignClean, posUploadRoute };`.replace(/^return /m, 'export const __r = '), { loader: 'ts' }).code.replace('export const __r = ', 'return ');

// ---- fausse base ----
interface Call { fn: string; args: any }
let calls: Call[] = [];
let levelsResult: { data?: any; error?: { message: string } | null } = { data: null, error: { message: 'missing' } }; // df_stock_levels absente : repli sur l'ancien calcul
let rpcResult: { data?: any; error?: { message: string } | null } = { data: null, error: null };
let tables: Record<string, any[]> = {};
let salesEq: [string, string][] = [];
let salesUpdates: { table: string; value: any; id?: string }[] = [];
const audit: any[] = [];
let upserts: { table: string; value: any }[] = [];
const getUserRow = async (id: string) => (tables.df_users || []).find((u: any) => u.id === id) ?? null; // copie simple de celle du serveur
const sb = {
  rpc: async (fn: string, args: any) => { if (fn === 'df_stock_levels') return levelsResult; calls.push({ fn, args }); return rpcResult; },
  from: (table: string) => {
    const rows = tables[table] || [];
    const chain: any = {
      select: () => chain, in: async (_k: string, ids: string[]) => ({ data: rows.filter((d: any) => ids.includes(d.id)).map((d: any) => ({ id: d.id, data: d })), error: null }), eq: (k: string, v: string) => { if (table === 'df_sales') salesEq.push([k, v]); if (salesUpdates.length && salesUpdates[salesUpdates.length - 1].id === undefined) salesUpdates[salesUpdates.length - 1].id = v; return chain; }, order: () => chain,
      update: (value: any) => { salesUpdates.push({ table, value }); return chain; },
      upsert: async (v0: any) => { for (const v of Array.isArray(v0) ? v0 : [v0]) { upserts.push({ table, value: v }); const arr = (tables[table] = tables[table] || []); const i = arr.findIndex((x: any) => x.id === v.id); if (i >= 0) arr[i] = v.data; else arr.push(v.data); } return { error: null }; },
      range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1).map((d: any) => ({ id: d.id, data: d })), error: null }),
      limit: async () => ({ data: rows.map((d: any) => ({ data: d })), error: null }),
      maybeSingle: async () => ({ data: table === 'df_settings' && rows[0] ? { data: rows[0] } : null, error: null }),
    };
    return chain;
  },
};
const cleanPosSettings = (v: any) => ({ ...(v && v.discounts === true ? { discounts: true } : {}), ...(v && Number.isInteger(v.discount_max_pct) ? { discount_max_pct: v.discount_max_pct } : {}), ...(v && v.seller_returns === true ? { seller_returns: true } : {}), ...(v && Number.isInteger(v.seller_return_max_ar) ? { seller_return_max_ar: v.seller_return_max_ar } : {}), ...(v && Number.isInteger(v.seller_return_hours) ? { seller_return_hours: v.seller_return_hours } : {}) });
// le VRAI `cleanStockSpaces` du serveur (bloc STOCK_SPACES), pas une copie : photos de boutique comprises
const cleanStockSpaces = new Function(`${transformSync(/\/\/ ===== BEGIN STOCK_SPACES[^\n]*\n([\s\S]*?)\/\/ ===== END STOCK_SPACES =====/.exec(src)![1], { loader: 'ts' }).code}\nreturn cleanStockSpaces;`)() as (raw: any) => any;
// copie simple de `cleanProduct` du serveur (nom, prix, photo de chez nous seulement)
const cleanProduct = (rec: any, existing: any, meId: string, now: string) => { const name = String(rec?.name || '').trim().slice(0, 80); if (!name) return { ok: false, reason: 'name' }; const photo = typeof rec.photo_url === 'string' ? rec.photo_url.trim() : ''; if (photo && !photo.startsWith('https://res.cloudinary.com/ok/')) return { ok: false, reason: 'photo' }; return { ok: true, save: { id: rec.id, name, photo_url: photo, sell_price_ar: Math.round(Number(rec.sell_price_ar)), buy_price_ar: 0, storage_id: rec.storage_id, ...(typeof rec.zone_id === 'string' && rec.zone_id ? { zone_id: rec.zone_id } : {}), ...(typeof rec.zone_order === 'number' && rec.zone_order ? { zone_order: rec.zone_order } : {}), created_by: meId, created_at: now, updated_at: now } }; };
const mk = new Function('sb', 'invTodayMada', 'auditLog', 'auditLabelOf', 'T', 'cleanPosSettings', 'cleanStockSpaces', 'getUserRow', 'cleanProduct', js);
const R = mk(sb, () => '2026-11-29', async (_me: any, action: string, target: any, detail: any) => { audit.push({ action, target, detail }); }, (d: any) => String(d?.id || ''), { products: 'df_products', stock: 'df_stock_moves', settings: 'df_settings', users: 'df_users' }, cleanPosSettings, cleanStockSpaces, getUserRow, cleanProduct);
const res = () => { const r: any = { code: 200, body: null }; r.status = (c: number) => { r.code = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; return r; };
const admin = { id: 'a1', role: 'admin' }, seller = { id: 's1', role: 'employee', can_sell: true }, plain = { id: 'e1', role: 'employee' };

// ---------- 1) Lecture de la demande de vente ----------
const good = { sale_id: 'sale-abc_1.2', lines: [{ product_id: 'p1', qty: 2 }, { product_id: 'p2', qty: 1.5 }], received: 20000 };
const g = R.posCleanSale(good);
ok(g.ok && g.sale_id === 'sale-abc_1.2' && g.lines.length === 2 && g.received === 20000, 'vente valide acceptée');
ok(R.posCleanSale({ ...good, received: 12.5 }).received === 13 && R.posCleanSale({ ...good, received: 0 }).ok, 'montant reçu arrondi à l\'Ar entier (12,5 → 13), 0 permis ici (la base refuse « short »)');
for (const [label, body, code] of [
  ['identifiant avec espace', { ...good, sale_id: 'a b' }, 'bad_id'], ['identifiant trop long', { ...good, sale_id: 'x'.repeat(81) }, 'bad_id'], ['identifiant nombre', { ...good, sale_id: 5 }, 'bad_id'],
  ['sans lignes', { ...good, lines: [] }, 'empty'], ['lignes pas un tableau', { ...good, lines: 'x' }, 'empty'], ['201 lignes', { ...good, lines: Array.from({ length: 201 }, (_, i) => ({ product_id: `p${i}`, qty: 1 })) }, 'too_many'],
  ['quantité 0', { ...good, lines: [{ product_id: 'p1', qty: 0 }] }, 'bad_qty'], ['quantité négative', { ...good, lines: [{ product_id: 'p1', qty: -1 }] }, 'bad_qty'], ['quantité au-delà du maximum', { ...good, lines: [{ product_id: 'p1', qty: 1_000_000_001 }] }, 'bad_qty'],
  ['quantité en texte', { ...good, lines: [{ product_id: 'p1', qty: '2' }] }, 'bad_line'], ['quantité infinie', { ...good, lines: [{ product_id: 'p1', qty: Infinity }] }, 'bad_line'], ['ligne sans produit', { ...good, lines: [{ qty: 1 }] }, 'bad_line'], ['ligne nulle', { ...good, lines: [null] }, 'bad_line'],
  ['reçu négatif', { ...good, received: -1 }, 'bad_received'], ['reçu en texte', { ...good, received: '20000' }, 'bad_received'], ['reçu infini', { ...good, received: Infinity }, 'bad_received'], ['reçu énorme', { ...good, received: 1e12 + 1 }, 'bad_received'],
  ['corps vide', null, 'bad_line'], ['corps texte', 'x', 'bad_line'],
] as const) { const r = R.posCleanSale(body); ok(!r.ok && r.code === code, `refusé : ${label} (${code})`); }
const sent = R.posCleanSale({ ...good, total: 1, price: 1, date: '2020-01-01', by: 'x', sell_price_ar: 1 });
ok(sent.ok && !('total' in sent) && !('price' in sent) && !('date' in sent) && !('by' in sent), 'prix, total, date et auteur envoyés par le navigateur sont ignorés');
// mêmes règles de quantité que le site (utils/pos.ts) : acceptée ici ⇔ acceptée là
const kg = { unit: 'kg' } as Pick<Product, 'unit'>;
let same = true;
for (const q of [0, -1, 0.001, 0.005, 0.333, 1, 1.5, 2.675, 99.999, 1e9, 1e9 + 1, 1e9 + 0.4, 5e-324]) { const a = R.posCleanSale({ ...good, lines: [{ product_id: 'p', qty: q }] }); const b = cleanQty(kg, q); if (a.ok !== (b !== null) || (a.ok && a.lines[0].qty !== b)) { same = false; console.log('  écart', q, a, b); } }
ok(same, 'quantités : le serveur et le site acceptent et arrondissent pareil (13 cas)');

// ---------- 2) Lecture d'un retour ----------
const rt = R.posCleanReturn({ return_id: 'ret-1', sale_id: 'sale-1', kind: 'return', picks: [{ product_id: 'p1', qty: 1 }] });
ok(rt.ok && rt.kind === 'return' && rt.picks.length === 1, 'retour valide accepté');
const cx = R.posCleanReturn({ return_id: 'ret-2', sale_id: 'sale-1', kind: 'cancel', picks: [{ product_id: 'zzz', qty: 99 }] });
ok(cx.ok && cx.kind === 'cancel' && cx.picks.length === 0, 'annulation : les lignes envoyées sont ignorées (tout ce qui reste est rendu)');
for (const [label, body, code] of [
  ['sorte inconnue', { return_id: 'r', sale_id: 's', kind: 'delete', picks: [] }, 'bad_kind'], ['sans identifiant de retour', { sale_id: 's', kind: 'cancel' }, 'bad_id'], ['vente avec caractère interdit', { return_id: 'r', sale_id: 's/../x', kind: 'cancel' }, 'bad_id'],
  ['retour sans lignes', { return_id: 'r', sale_id: 's', kind: 'return', picks: [] }, 'empty'], ['quantité 0', { return_id: 'r', sale_id: 's', kind: 'return', picks: [{ product_id: 'p', qty: 0 }] }, 'qty'], ['ligne en texte', { return_id: 'r', sale_id: 's', kind: 'return', picks: [{ product_id: 'p', qty: 'x' }] }, 'bad_line'],
] as const) { const r = R.posCleanReturn(body); ok(!r.ok && r.code === code, `retour refusé : ${label} (${code})`); }

// ---------- 3) Erreurs de la base traduites ----------
const e1 = R.posErrorOf('stock:p-1:18.00'), e2 = R.posErrorOf('short:11200'), e3 = R.posErrorOf('price_missing:p-3'), e4 = R.posErrorOf('stock:a:b:5');
ok(e1.status === 409 && e1.code === 'stock' && e1.id === 'p-1' && e1.have === 18, 'stock:<produit>:<reste> → 409 avec le produit et le reste');
ok(e2.status === 409 && e2.code === 'short' && e2.total === 11200, 'short:<total> → 409 avec le total à payer');
ok(e3.status === 409 && e3.id === 'p-3' && /prix de vente/.test(e3.error), 'price_missing:<produit> → 409, message clair');
ok(e4.id === 'a:b' && e4.have === 5, 'un identifiant qui contient « : » est lu en entier');
const unknown = ['relation "df_sales" does not exist', 'permission denied for table df_cash', '', 'toString', '__proto__', 'constructor', 'hasOwnProperty'];
ok(unknown.every(m => { const r = R.posErrorOf(m); return r.status === 500 && r.code === 'error' && !/df_|permission|relation/.test(r.error); }), 'erreur inconnue ou piège (toString, __proto__) : 500 sans montrer le texte technique');
const sqlCodes = [...sql.matchAll(/raise exception '([a-z_]+)/g)].map(m => m[1]);
const missing = [...new Set(sqlCodes)].filter(c => !(c in R.POS_ERRORS));
ok(sqlCodes.length >= 20 && missing.length === 0, `chaque erreur de la migration SQL est traduite par le serveur (${new Set(sqlCodes).size} codes${missing.length ? ', manquent : ' + missing.join(',') : ''})`);
ok(Object.values(R.POS_ERRORS as Record<string, [number, string]>).every(([s, t]) => [400, 403, 404, 409, 422].includes(s) && t.length > 8 && !/sql|df_|exception/i.test(t)), 'tous les messages sont en clair (aucun mot technique)');

// ---------- 4) Qui peut quoi ----------
ok(R.posCanSell(admin) && R.posCanSell(seller) && R.posCanSell({ id: 't', role: 'team_lead', can_sell: true }), 'vendent : le responsable, un opérateur et un chef d\'équipe autorisés');
ok(!R.posCanSell(plain) && !R.posCanSell({ id: 'c', role: 'accountant', can_sell: true }) && !R.posCanSell({ ...seller, entry_only: true }) && !R.posCanSell({ ...seller, can_sell: 'true' }) && !R.posCanSell({ ...seller, can_sell: 1 }) && !R.posCanSell(null) && !R.posCanSell(undefined), 'ne vendent pas : sans autorisation, Comptable, suivi par saisie, « true » en texte, 1, personne');
ok(R.posCanReturn(admin) && !R.posCanReturn(seller) && !R.posCanReturn({ id: 'c', role: 'accountant' }) && !R.posCanReturn(null), 'retour et annulation : le responsable seulement');
const sc = R.posSalesScope;
ok(JSON.stringify(sc(admin, '2026-11-20', '2026-11-29')) === '{"date":"2026-11-20","onlyMine":false}' && sc(admin, 'pas-une-date', '2026-11-29').date === '2026-11-29' && sc(admin, undefined, '2026-11-29').date === '2026-11-29', 'liste des ventes : le responsable choisit le jour (date fausse = aujourd\'hui)');
ok(JSON.stringify(sc(seller, '2026-11-20', '2026-11-29')) === '{"date":"2026-11-29","onlyMine":true}' && sc(plain, undefined, '2026-11-29') === null, 'liste des ventes : le vendeur ne voit que SES ventes d\'AUJOURD\'HUI ; un autre employé rien');

// ---------- 5) Ce que le vendeur reçoit d'un produit ----------
const full = { id: 'p1', name: 'Lait', category: 'Épicerie', unit: 'boîte', sell_price_ar: 3500.4, buy_price_ar: 2000, supplier_id: 'sup-1', photo_url: 'https://x/y.jpg', storage_id: 'st1', alert_threshold: 3, notes: 'marge 40 %', created_by: 'a1', secret: 'x' };
const sp = R.posSellerProduct(full, 18.004);
ok(Object.keys(sp).sort().join() === 'alert_threshold,category,favorite,id,name,photo_url,qty,sell_price_ar,storage_id,unit,zone_id,zone_order', 'le vendeur reçoit seulement : nom, catégorie, unité, prix de vente, photo, stockage, seuil, stock, favori, zone (liste blanche)');
ok(sp.zone_id === '' && R.posSellerProduct({ ...full, zone_id: 'zabc' }, 1).zone_id === 'zabc' && [5, null, {}, []].every(v => R.posSellerProduct({ ...full, zone_id: v }, 1).zone_id === ''), 'zone : le vendeur reçoit la zone du produit (texte), vide = « Accueil » ; tout autre type = vide');
ok(sp.favorite === false && R.posSellerProduct({ ...full, favorite: true }, 1).favorite === true && ['oui', 1, 'true', null, {}, []].every(v => R.posSellerProduct({ ...full, favorite: v }, 1).favorite === false), 'favori (C13 / P5) : le vendeur reçoit un vrai booléen ; seul true compte, tout le reste = pas favori');
ok(!JSON.stringify(sp).includes('2000') && !JSON.stringify(sp).includes('sup-1') && !JSON.stringify(sp).includes('marge') && sp.sell_price_ar === 3500 && sp.qty === 18, 'jamais de prix d\'achat, de fournisseur ni de notes ; prix arrondi, stock à 2 décimales');
ok(R.posSellerProduct({ id: 7 }, 0).name === '' && R.posSellerProduct({ id: 7 }, 0).unit === 'unité' && R.posSellerProduct({ id: 'x', sell_price_ar: 'abc' }, 1).sell_price_ar === 0, 'produit abîmé : valeurs sûres, jamais NaN');
let delta = true;
for (const m of [{ type: 'in', qty: 5 }, { type: 'in', qty: -5 }, { type: 'out', qty: 3 }, { type: 'out', qty: -3 }, { type: 'adjust', qty: 2 }, { type: 'adjust', qty: -2 }]) if (R.posDelta(m) !== moveDelta({ id: 'm', product_id: 'p', date: 'd', ...m } as any)) delta = false;
ok(delta, 'calcul du stock du serveur = celui du site (entrée +, sortie −, ajustement ±)');

// ---------- 6) Les routes, avec une fausse base ----------
const saleRow = { id: 'sale-1', no: 'V-20261129-001', by: 's1', date: '2026-11-29', total: 7000, lines: [] };
const reset = () => { upserts = []; calls = []; audit.length = 0; salesEq = []; salesUpdates = []; tables = {}; rpcResult = { data: { sale: saleRow, moves: [{ id: 'm' }], cash: { id: 'c' }, duplicate: false }, error: null }; };
const body = { sale_id: 'sale-1', lines: [{ product_id: 'p1', qty: 2 }], received: 8000, date: '2001-01-01', total: 1, price: 1 };
reset(); let r = res(); await R.posSaleRoute({ body }, r, plain);
ok(r.code === 403 && r.body.code === 'forbidden' && calls.length === 0, 'vente par un employé non autorisé : 403, la base n\'est même pas appelée');
reset(); r = res(); await R.posSaleRoute({ body }, r, seller);
const c0 = calls[0];
ok(r.code === 200 && r.body.ok && c0.fn === 'df_make_sale' && c0.args.p_by === 's1' && c0.args.p_date === '2026-11-29' && c0.args.p_allow_below_zero === false && c0.args.p_received === 8000 && c0.args.p_sale_id === 'sale-1', 'vente d\'un vendeur : la base reçoit la date du SERVEUR, l\'auteur est le vendeur, jamais de vente sous zéro');
ok(JSON.stringify(c0.args.p_lines) === '[{"product_id":"p1","qty":2}]' && !JSON.stringify(c0.args).includes('2001') && !('total' in c0.args) && !('p_price' in c0.args), 'la base ne reçoit ni le prix, ni le total, ni la date du navigateur');
ok(r.body.sale.no === 'V-20261129-001' && !('moves' in r.body) && !('cash' in r.body) && r.body.duplicate === false, 'le vendeur reçoit sa vente, sans les écritures d\'argent');
reset(); r = res(); await R.posSaleRoute({ body }, r, admin);
ok(r.body.moves.length === 1 && r.body.cash.id === 'c', 'le responsable reçoit aussi les écritures (pour sa copie locale)');

// ---------- 6 bis) Vente faite SANS réseau (C14) : l'heure de l'appareil, seulement si elle est plausible ----------
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const madaOf = (iso: string) => new Date(Date.parse(iso) + 3 * 3600_000).toISOString();
const t5 = hoursAgo(5);
reset(); r = res(); await R.posSaleRoute({ body: { ...body, sold_at: t5 } }, r, seller);
ok(r.code === 200 && calls[0].args.p_date === madaOf(t5).slice(0, 10) && calls[0].args.p_date !== '2026-11-29' || madaOf(t5).slice(0, 10) === '2026-11-29', 'vente hors ligne : la base reçoit le JOUR de l\'appareil (Madagascar), pas celui de la réception');
ok(salesUpdates.length === 1 && salesUpdates[0].table === 'df_sales' && salesUpdates[0].id === 'sale-1' && salesUpdates[0].value.data.time === madaOf(t5).slice(11, 16) && salesUpdates[0].value.data.offline === true && salesUpdates[0].value.data.sold_at === t5 && r.body.sale.time === madaOf(t5).slice(11, 16) && r.body.sale.offline === true, 'vente hors ligne : l\'heure et la marque « hors ligne » sont écrites sur la vente (le responsable la voit) et renvoyées');
ok(!JSON.stringify(calls[0].args).includes('sold_at') && JSON.stringify(calls[0].args.p_lines) === '[{"product_id":"p1","qty":2}]' && calls[0].args.p_by === 's1', 'la base ne reçoit toujours ni prix, ni total, ni auteur du navigateur (seulement le jour)');
for (const [label, v] of [['dans le futur (+1 h)', hoursAgo(-1)], ['trop vieille (9 jours)', hoursAgo(9 * 24)], ['illisible', 'hier'], ['un nombre', 12345], ['vide', ''], ['un objet', {}]] as const) {
  reset(); r = res(); await R.posSaleRoute({ body: { ...body, sold_at: v } }, r, seller);
  ok(r.code === 200 && calls[0].args.p_date === '2026-11-29' && salesUpdates.length === 0 && r.body.sale.offline === undefined, `heure refusée (${label}) : la vente prend la date et l'heure du SERVEUR, rien n'est réécrit`);
}
// P4 : horloge du téléphone reculée = plus ancienne que la dernière vente déjà écrite du vendeur
reset(); tables = { df_sales: [{ id: 'last', by: 's1', created_at: new Date(Date.now() - 3600_000).toISOString() }] }; r = res(); await R.posSaleRoute({ body: { ...body, sold_at: t5 } }, r, seller);
ok(r.code === 200 && calls[0].args.p_date === '2026-11-29' && salesUpdates.length === 1 && salesUpdates[0].value.data.late_clock === true && salesUpdates[0].value.data.offline === true && salesUpdates[0].value.data.sold_at === undefined, 'heure du téléphone avant la dernière vente : refusée, la vente garde l\'heure du serveur et la marque « late_clock »');
reset(); tables = { df_sales: [{ id: 'last', by: 's1', created_at: new Date(Date.now() - 8 * 3600_000).toISOString() }] }; r = res(); await R.posSaleRoute({ body: { ...body, sold_at: t5 } }, r, seller);
ok(r.code === 200 && salesUpdates.length === 1 && salesUpdates[0].value.data.sold_at === t5 && salesUpdates[0].value.data.late_clock === undefined, 'heure du téléphone après la dernière vente : acceptée comme avant');
reset(); rpcResult = { data: { sale: saleRow, duplicate: true }, error: null }; r = res(); await R.posSaleRoute({ body: { ...body, sold_at: t5 } }, r, seller);
ok(r.code === 200 && r.body.duplicate === true && salesUpdates.length === 0, 'vente déjà enregistrée (renvoyée) : elle n\'est pas réécrite');
reset(); r = res(); await R.posSaleRoute({ body }, r, seller);
ok(r.code === 200 && salesUpdates.length === 0 && calls[0].args.p_date === '2026-11-29', 'vente en ligne (sans heure) : comme avant, date du serveur, aucune réécriture');
reset(); rpcResult = { data: null, error: { message: 'stock:p1:0' } }; r = res(); await R.posSaleRoute({ body: { ...body, sold_at: t5 } }, r, seller);
ok(r.code === 409 && r.body.code === 'stock' && salesUpdates.length === 0, 'vente hors ligne refusée par le stock : 409 « stock », rien n\'est écrit');
reset(); rpcResult = { data: { sale: { ...saleRow, by: 'autre' }, duplicate: true }, error: null }; r = res(); await R.posSaleRoute({ body }, r, seller);
ok(r.code === 409 && !r.body.sale, 'un vendeur ne peut pas relire la vente d\'un autre en réutilisant son identifiant');
reset(); rpcResult = { data: { sale: saleRow, duplicate: true }, error: null }; r = res(); await R.posSaleRoute({ body }, r, seller);
ok(r.code === 200 && r.body.duplicate === true && r.body.sale.id === 'sale-1', 'même vente renvoyée après une coupure : même réponse, marquée « duplicate »');
reset(); rpcResult = { data: null, error: { message: 'stock:p1:1.00' } }; r = res(); await R.posSaleRoute({ body }, r, seller);
ok(r.code === 409 && r.body.code === 'stock' && r.body.id === 'p1' && r.body.have === 1, 'stock insuffisant : 409 avec le produit et le reste');
reset(); rpcResult = { data: null, error: { message: 'deadlock detected' } }; r = res(); await R.posSaleRoute({ body }, r, seller);
ok(r.code === 500 && !/deadlock/.test(JSON.stringify(r.body)), 'erreur inattendue de la base : 500 sans le texte technique');
reset(); r = res(); await R.posSaleRoute({ body: { ...body, lines: [] } }, r, seller);
ok(r.code === 422 && r.body.code === 'empty' && calls.length === 0, 'ticket vide : refusé avant la base');

reset(); r = res(); await R.posReturnRoute({ body: { return_id: 'r1', sale_id: 'sale-1', kind: 'return', picks: [{ product_id: 'p1', qty: 1 }] } }, r, seller);
ok(r.code === 403 && r.body.code === 'seller_off' && calls.length === 0, 'retour par un vendeur, réglage éteint (au départ) : 403, la base n\'est pas appelée');
reset(); r = res(); await R.posReturnRoute({ body: { return_id: 'r1', sale_id: 'sale-1', kind: 'return', picks: [{ product_id: 'p1', qty: 1 }] } }, r, plain);
ok(r.code === 403 && r.body.code === 'forbidden' && calls.length === 0, 'retour par un employé qui ne vend pas : refusé, la base n\'est pas appelée');
reset(); rpcResult = { data: { sale: { ...saleRow, state: 'partial' }, moves: [{}], cash: { amount_ar: 3500 }, duplicate: false }, error: null }; r = res();
await R.posReturnRoute({ body: { return_id: 'r1', sale_id: 'sale-1', kind: 'return', picks: [{ product_id: 'p1', qty: 1 }] } }, r, admin);
ok(r.code === 200 && calls[0].fn === 'df_return_sale' && calls[0].args.p_kind === 'return' && calls[0].args.p_date === '2026-11-29' && calls[0].args.p_by === 'a1' && r.body.cash.amount_ar === 3500, 'retour du responsable : fonction SQL appelée avec la date du serveur');
ok(audit.length === 1 && audit[0].action === 'pos_return' && /3500/.test(audit[0].detail), 'le retour est écrit dans le journal d\'audit');
reset(); rpcResult = { data: { sale: saleRow, duplicate: true }, error: null }; r = res(); await R.posReturnRoute({ body: { return_id: 'r1', sale_id: 'sale-1', kind: 'cancel' } }, r, admin);
ok(r.code === 200 && r.body.duplicate === true && audit.length === 0, 'même retour renvoyé : rien de plus dans le journal');
reset(); rpcResult = { data: null, error: { message: 'qty' } }; r = res(); await R.posReturnRoute({ body: { return_id: 'r2', sale_id: 'sale-1', kind: 'return', picks: [{ product_id: 'p1', qty: 9 }] } }, r, admin);
ok(r.code === 422 && r.body.code === 'qty' && audit.length === 0, 'retour trop grand : 422, rien dans le journal');

reset(); tables = {
  df_products: [{ id: 'p1', name: 'Lait', sell_price_ar: 3500, buy_price_ar: 2000, unit: 'boîte', supplier_id: 's' }, { id: 'p2', name: 'Sans prix', sell_price_ar: 0 }, { id: 'p3', name: 'Riz', sell_price_ar: 2800, unit: 'kg', buy_price_ar: 1500 }],
  df_stock_moves: [{ id: 'm1', product_id: 'p1', type: 'in', qty: 20 }, { id: 'm2', product_id: 'p1', type: 'out', qty: 2 }, { id: 'm3', product_id: 'p3', type: 'in', qty: 5.5 }, { id: 'm4', product_id: 'p3', type: 'adjust', qty: -0.5 }],
};
r = res(); await R.posProductsRoute({}, r, seller);
const list = r.body.products;
ok(r.code === 200 && list.length === 2 && list.find((p: any) => p.id === 'p1').qty === 18 && list.find((p: any) => p.id === 'p3').qty === 5 && !list.some((p: any) => p.id === 'p2'), 'produits du vendeur : seulement ceux qui ont un prix, avec le stock calculé (18 et 5)');
ok(!JSON.stringify(list).includes('2000') && !JSON.stringify(list).includes('1500') && !JSON.stringify(list).includes('supplier'), 'aucun prix d\'achat ni fournisseur dans la réponse');
r = res(); await R.posProductsRoute({}, r, plain);
ok(r.code === 403, 'produits de la Caisse : refusés à un employé non autorisé');
levelsResult = { data: { p1: 18, p3: 5 }, error: null }; r = res(); await R.posProductsRoute({}, r, seller);
ok(r.code === 200 && r.body.products.find((p: any) => p.id === 'p1').qty === 18 && r.body.products.find((p: any) => p.id === 'p3').qty === 5, 'stock donné par la base (df_stock_levels) : mêmes quantités, sans relire les mouvements');
levelsResult = { data: null, error: { message: 'missing' } };
{ const real = tables.df_stock_moves; const old = sb.from; sb.from = (t: string) => { const c = old(t); if (t === 'df_stock_moves') c.range = async () => ({ data: null, error: { message: 'boom' } }); return c; }; let threw = false; r = res(); try { await R.posProductsRoute({}, r, seller); } catch { threw = true; } sb.from = old; tables.df_stock_moves = real; ok(threw, 'lecture des mouvements en erreur : erreur franche, jamais un stock partiel'); }
reset(); tables = { df_sales: [saleRow] };
r = res(); await R.posSalesRoute({ query: { date: '2026-01-01' } }, r, seller);
ok(r.code === 200 && r.body.date === '2026-11-29' && salesEq.some(([k, v]) => k === 'data->>date' && v === '2026-11-29') && salesEq.some(([k, v]) => k === 'data->>by' && v === 's1') && !salesEq.some(([, v]) => v === '2026-01-01'), 'ventes du vendeur : aujourd\'hui et lui seul, même s\'il demande un autre jour');
salesEq = []; r = res(); await R.posSalesRoute({ query: { date: '2026-11-20' } }, r, admin);
ok(r.body.date === '2026-11-20' && salesEq.length === 1 && salesEq[0][0] === 'data->>date', 'ventes du responsable : le jour demandé, toutes les ventes');
r = res(); await R.posSalesRoute({ query: {} }, r, plain);
ok(r.code === 403, 'liste des ventes : refusée à un employé non autorisé');

// ---------- 6b) Retours et échanges par le vendeur : réglage, limites, raison ----------
{
  const on = (extra: any = {}) => { tables.df_settings = [{ pos: { seller_returns: true, ...extra } }]; };
  const body = { return_id: 'r9', sale_id: 'sale-1', kind: 'return', picks: [{ product_id: 'p1', qty: 1 }], reason: '  Le client   change  ', restock: false };
  reset(); on({ seller_return_max_ar: 5000, seller_return_hours: 2 }); rpcResult = { data: { sale: saleRow, moves: [{ id: 'm' }], cash: { amount_ar: 3000 }, duplicate: false }, error: null }; r = res();
  await R.posReturnRoute({ body }, r, seller);
  ok(r.code === 200 && calls.length === 1 && calls[0].fn === 'df_return_sale' && calls[0].args.p_only_by === 's1' && calls[0].args.p_max_amount === 5000 && calls[0].args.p_max_hours === 2, 'retour du vendeur (réglage allumé) : la base reçoit SON identifiant, le plafond et la durée du réglage');
  ok(calls[0].args.p_reason === 'Le client change' && calls[0].args.p_restock === false, 'raison nettoyée (espaces) et « produit abîmé » transmis à la base');
  ok(r.body.amount === 3000 && !('moves' in r.body) && !('cash' in r.body), 'le vendeur apprend le montant rendu, jamais les écritures de stock ou d\'argent');
  ok(audit.length === 1 && audit[0].action === 'pos_return' && /produit abîmé/.test(audit[0].detail) && /Le client change/.test(audit[0].detail), 'le journal garde la raison et « produit abîmé »');
  reset(); on(); r = res(); await R.posReturnRoute({ body: { ...body, restock: undefined } }, r, seller);
  ok(calls[0].args.p_max_amount === 20000 && calls[0].args.p_max_hours === 24 && calls[0].args.p_restock === true, 'sans réglage de plafond : 20 000 Ar et 24 h ; remis en stock par défaut');
  reset(); on(); r = res(); await R.posReturnRoute({ body }, r, admin);
  ok(calls[0].args.p_only_by === null && calls[0].args.p_max_amount === null && calls[0].args.p_max_hours === null, 'le responsable : aucune limite envoyée à la base');
  for (const [msg, code, status] of [['not_yours', 'not_yours', 403], ['reason', 'reason', 400], ['too_old', 'too_old', 422], ['over_limit', 'over_limit', 422]] as const) {
    reset(); on(); rpcResult = { data: null, error: { message: msg } }; r = res(); await R.posReturnRoute({ body }, r, seller);
    ok(r.code === status && r.body.code === code && !/Perte|df_/.test(JSON.stringify(r.body)), `refus de la base « ${msg} » : ${status}, message clair`);
  }
  // échange
  const ex = { exchange_id: 'e1', sale_id: 'sale-1', picks: [{ product_id: 'p1', qty: 1 }], new_sale_id: 'n1', lines: [{ product_id: 'p2', qty: 1 }], paid: 2000.4, reason: 'Change', restock: true };
  const cx = R.posCleanExchange(ex);
  ok(cx.ok && cx.paid === 2000 && cx.picks.length === 1 && cx.lines.length === 1, 'échange valide accepté (payé arrondi à l\'Ar entier)');
  for (const [label, b2, code] of [['sans ligne rendue', { ...ex, picks: [] }, 'empty'], ['sans nouveau produit', { ...ex, lines: [] }, 'empty'], ['identifiant d\'échange invalide', { ...ex, exchange_id: 'a b' }, 'bad_id'], ['nouvelle vente sans identifiant', { ...ex, new_sale_id: '' }, 'bad_id'], ['payé négatif', { ...ex, paid: -1 }, 'bad_received'], ['payé en texte', { ...ex, paid: '5' }, 'bad_received'], ['quantité rendue 0', { ...ex, picks: [{ product_id: 'p1', qty: 0 }] }, 'qty']] as const) { const z = R.posCleanExchange(b2); ok(!z.ok && z.code === code, `échange refusé : ${label} (${code})`); }
  reset(); on({ seller_return_max_ar: 8000 }); rpcResult = { data: { sale: { ...saleRow, total: 3000 }, return_sale: saleRow, refund: 1000, moves: [{}], cash: [{}, {}], duplicate: false }, error: null }; r = res(); await R.posExchangeRoute({ body: ex }, r, seller);
  ok(r.code === 200 && calls[0].fn === 'df_exchange_sale' && calls[0].args.p_paid === 2000 && calls[0].args.p_only_by === 's1' && calls[0].args.p_max_amount === 8000 && calls[0].args.p_allow_below_zero === false && r.body.refund === 1000 && !('moves' in r.body), 'échange du vendeur : une seule fonction SQL (tout ou rien), limites du réglage, pas d\'écritures renvoyées');
  ok(audit.length === 1 && audit[0].action === 'pos_exchange' && /1000/.test(audit[0].detail), 'l\'échange est écrit dans le journal d\'audit');
  reset(); r = res(); await R.posExchangeRoute({ body: ex }, r, seller);
  ok(r.code === 403 && r.body.code === 'seller_off' && calls.length === 0, 'échange par un vendeur, réglage éteint : refusé, la base n\'est pas appelée');
  reset(); on(); r = res(); await R.posExchangeRoute({ body: ex }, r, plain);
  ok(r.code === 403 && r.body.code === 'forbidden' && calls.length === 0, 'échange par quelqu\'un qui ne vend pas : refusé');
  reset(); rpcResult = { data: { sale: saleRow, return_sale: saleRow, refund: 1000, moves: [{}], cash: [{}, {}], duplicate: false }, error: null }; r = res(); await R.posExchangeRoute({ body: ex }, r, admin);
  ok(r.code === 200 && calls[0].args.p_only_by === null && calls[0].args.p_max_amount === null && Array.isArray(r.body.cash) && r.body.moves.length === 1, 'échange du responsable : sans limite, et il reçoit les écritures pour sa copie');
  reset(); on(); rpcResult = { data: null, error: { message: 'short:3000' } }; r = res(); await R.posExchangeRoute({ body: ex }, r, seller);
  ok(r.code === 409 && r.body.code === 'short' && r.body.total === 3000, 'échange avec un montant payé trop petit : 409 avec le total à payer');
  reset(); on(); rpcResult = { data: { sale: saleRow, return_sale: saleRow, duplicate: true }, error: null }; r = res(); await R.posExchangeRoute({ body: ex }, r, seller);
  ok(r.code === 200 && r.body.duplicate === true && audit.length === 0, 'même échange renvoyé : rien de plus dans le journal');
  // ce que le vendeur apprend du réglage
  reset(); on({ seller_return_max_ar: 12000, seller_return_hours: 6 }); tables.df_products = []; tables.df_stock_moves = []; r = res(); await R.posProductsRoute({}, r, seller);
  ok(r.code === 200 && JSON.stringify(r.body.returns) === JSON.stringify({ on: true, max_ar: 12000, hours: 6 }) && Object.keys(r.body).sort().join() === 'can_add,discount,my_space,products,returns,space_request,spaces', 'produits : le vendeur apprend seulement permis ou non, plafond et durée (rien d\'autre des réglages)');
  reset(); tables.df_products = []; tables.df_stock_moves = []; r = res(); await R.posProductsRoute({}, r, seller);
  ok(JSON.stringify(r.body.returns) === JSON.stringify({ on: false, max_ar: 20000, hours: 24 }), 'sans réglage : retours du vendeur éteints, 20 000 Ar et 24 h');
}

// ---------- 7) Branchement dans le serveur ----------
const t = /const T = \{[\s\S]*?\n\} as const;/.exec(src)![0];
ok(!t.includes('df_sales') && !/ADMIN_ONLY_(READ|WRITE)[^\n]*df_sales/.test(src), 'df_sales n\'est PAS dans la synchro (T) : ni lue ni écrite par sync et state');
for (const [action, fn, method] of [['pos-sale', 'posSaleRoute', 'POST'], ['pos-return', 'posReturnRoute', 'POST'], ['pos-exchange', 'posExchangeRoute', 'POST'], ['pos-products', 'posProductsRoute', 'GET'], ['pos-sales', 'posSalesRoute', 'GET']]) ok(new RegExp(`action === "${action}" && req\\.method === "${method}"\\) return await ${fn}\\(req, res, me\\)`).test(src), `route ${action} branchée (après la connexion, ${method})`);
const authAt = src.indexOf('const me = await authenticate(req);'), routeAt = src.indexOf('action === "pos-sale"');
ok(authAt > 0 && routeAt > authAt, 'les routes de la Caisse viennent après l\'identification de l\'utilisateur');
const handler = (name: string): string => { const m = new RegExp(`async function ${name}\\([\\s\\S]*?\\n}\\n`).exec(src); if (!m) throw new Error(name); return m[0]; };
ok(/^[^\n]*\n\s*if \(!posCanSell\(me\)\) return posForbidden\(res\);/.test(handler('posSaleRoute')) && /^[^\n]*\n\s*const admin = posCanReturn\(me\);\n\s*if \(!admin && !posCanSell\(me\)\) return res\.status\(403\)/.test(handler('posReturnRoute')) && /^[^\n]*\n\s*if \(!posCanSell\(me\)\) return posForbidden\(res\);\n\s*const admin = posCanManage\(me\);/.test(handler('posExchangeRoute')) && /^[^\n]*\n\s*if \(!posCanSell\(me\)\) return posForbidden/.test(handler('posProductsRoute')), 'chaque route vérifie le droit en PREMIER');
const allH = ['posSaleRoute', 'posReturnRoute'].map(handler).join('\n');
ok(/p_date: (at \? at\.date : )?invTodayMada\(\)/.test(allH) && !/req\.body\??\.(date|total|price|by|amount)/.test(allH) && !/sell_price|buy_price/.test(handler('posSaleRoute')), 'la date vient du serveur ; total, prix et auteur ne viennent jamais du navigateur');
ok(/can_sell/.test(src) && /const wantSell = admin \? \(rec as any\)\.can_sell === true : \(existing as any\)\?\.can_sell === true;/.test(src), 'can_sell : seul le responsable le change ; un employé ne se l\'accorde pas (sa valeur existante est gardée)');
ok(/sellRole = \(toSave as any\)\.role === 'employee' \|\| \(toSave as any\)\.role === 'team_lead'/.test(src) && /!isEntryOnly\(existing\)\) \(toSave as any\)\.can_sell = true; else delete/.test(src), 'can_sell : seulement pour un opérateur ou un chef d\'équipe avec compte, effacé sinon');
ok(parseSaleNote('Vente V-20261129-001 · prix 3500')?.price === 3500, 'les notes écrites par la base restent lisibles par le site');

// ---------- 7) Remise vendeur ----------
{
  const mig = fs.readFileSync('supabase/migrations/20261207_sale_discount.sql', 'utf8').replace(/^--.*$/gm, '');
  ok(R.posCleanSale({ ...good, discount: 500 }).discount === 500 && R.posCleanSale(good).discount === 0, 'demande de vente : remise lue (0 si absente)');
  ok(['x', -1, 1.5, 1e15, NaN].every(d => !R.posCleanSale({ ...good, discount: d }).ok && R.posCleanSale({ ...good, discount: d }).code === 'bad_discount'), 'remise illisible, négative, décimale ou énorme : refusée (bad_discount)');
  const dbody = { ...body, discount: 800 };
  reset(); tables = { df_settings: [{ pos: { discounts: true, discount_max_pct: 10 } }] }; r = res(); await R.posSaleRoute({ body: dbody }, r, seller);
  ok(calls[0].args.p_discount === 800 && calls[0].args.p_max_pct === 10, 'réglage allumé : la base reçoit la remise et le plafond du réglage (10 %)');
  reset(); tables = { df_settings: [{ pos: { discounts: true } }] }; r = res(); await R.posSaleRoute({ body: dbody }, r, seller);
  ok(calls[0].args.p_max_pct === 20, 'plafond non réglé : 20 %');
  reset(); tables = { df_settings: [{ pos: { discounts: false } }] }; r = res(); await R.posSaleRoute({ body: dbody }, r, seller);
  ok(calls[0].args.p_max_pct === null && calls[0].args.p_discount === 800, 'réglage éteint : plafond vide, la base refuse toute remise');
  reset(); r = res(); await R.posSaleRoute({ body }, r, seller);
  ok(calls[0].args.p_discount === 0, 'sans remise : 0');
  reset(); rpcResult = { data: null, error: { message: 'discount_cap' } }; r = res(); await R.posSaleRoute({ body: dbody }, r, seller);
  ok(r.code === 422 && r.body.code === 'discount_cap', 'remise trop grande : 422');
  reset(); rpcResult = { data: null, error: { message: 'discount_off' } }; r = res(); await R.posSaleRoute({ body: dbody }, r, seller);
  ok(r.code === 403 && r.body.code === 'discount_off', 'remise non permise : 403');
  reset(); tables = { df_settings: [{ pos: { discounts: true, discount_max_pct: 15 } }], df_products: [{ id: 'p1', name: 'A', sell_price_ar: 1000, unit: 'unité' }] }; r = res(); await R.posProductsRoute({}, r, seller);
  ok(r.body.discount && r.body.discount.on === true && r.body.discount.max_pct === 15 && Object.keys(r.body.discount).length === 2, 'liste des produits : le vendeur apprend seulement « remise permise » et le plafond');
  // noms des stockages : le vendeur sait sur quel stockage il vend (id et nom seulement)
  ok(JSON.stringify(r.body.spaces) === JSON.stringify([{ id: 'main', name: 'Stockage 1' }]), 'stockages : sans réglage, un seul « Stockage 1 »');
  reset(); tables = { df_settings: [{ stock_spaces: [{ id: 'main', name: 'Boutique' }, { id: 's2', name: '  Réserve   du fond ', secret: 'x' }] }], df_products: [{ id: 'p1', name: 'A', sell_price_ar: 1000, unit: 'unité' }] }; r = res(); await R.posProductsRoute({}, r, seller);
  ok(JSON.stringify(r.body.spaces) === JSON.stringify([{ id: 'main', name: 'Boutique' }, { id: 's2', name: 'Réserve du fond' }]), 'stockages : les vrais noms (propres), rien d\'autre');
  // photos des boutiques : seulement des photos valables ; un vendeur à stockage fixé ne reçoit que SA photo (elles pèsent)
  {
    const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', png = 'data:image/png;base64,iVBORw0KGgo=';
    const photoTables = () => ({ df_settings: [{ stock_spaces: [{ id: 'main', name: 'Boutique', photo_url: jpg }, { id: 's2', name: 'Réserve', photo_url: png }, { id: 's3', name: 'Piège', photo_url: 'javascript:alert(1)' }] }], df_products: [{ id: 'p1', name: 'A', sell_price_ar: 1000, unit: 'unité', storage_id: 's2' }] });
    reset(); tables = photoTables(); r = res(); await R.posProductsRoute({}, r, seller);
    ok(JSON.stringify(r.body.spaces) === JSON.stringify([{ id: 'main', name: 'Boutique', photo_url: jpg }, { id: 's2', name: 'Réserve' }, { id: 's3', name: 'Piège' }]), 'photos : un vendeur sans stockage choisi vend dans le principal : il ne reçoit que sa photo (une photo piégée n\'arrive jamais)');
    reset(); tables = photoTables(); r = res(); await R.posProductsRoute({}, r, { id: 'a1', role: 'admin' });
    ok(JSON.stringify(r.body.spaces) === JSON.stringify([{ id: 'main', name: 'Boutique', photo_url: jpg }, { id: 's2', name: 'Réserve', photo_url: png }, { id: 's3', name: 'Piège' }]), 'photos : le responsable reçoit toutes les photos valables (une photo piégée est enlevée)');
    reset(); tables = photoTables(); r = res(); await R.posProductsRoute({}, r, { id: 's1', role: 'employee', can_sell: true, sell_space: 's2' });
    ok(JSON.stringify(r.body.spaces) === JSON.stringify([{ id: 'main', name: 'Boutique' }, { id: 's2', name: 'Réserve', photo_url: png }, { id: 's3', name: 'Piège' }]), 'photos : un vendeur dont le stockage est fixé ne reçoit que la photo du sien (les autres : le nom seulement)');
  }
  // stockage fixé par le responsable : le vendeur ne vend et ne voit que ce stockage ; il peut seulement DEMANDER, le responsable décide
  const sp2 = { id: 's1', role: 'employee', can_sell: true, sell_space: 's2' };
  const spaceTables = () => ({ df_settings: [{ stock_spaces: [{ id: 'main', name: 'Boutique' }, { id: 's2', name: 'Réserve' }] }], df_products: [{ id: 'p1', name: 'A', sell_price_ar: 1000, unit: 'unité', storage_id: 's2' }, { id: 'p3', name: 'C', sell_price_ar: 500, unit: 'unité' }], df_stock_moves: [], df_users: [{ ...sp2 }, { id: 'a1', role: 'admin' }] });
  reset(); tables = spaceTables(); r = res(); await R.posProductsRoute({}, r, sp2);
  ok(r.body.products.length === 1 && r.body.products[0].id === 'p1' && r.body.my_space === 's2' && r.body.space_request === null, 'stockage fixé : le vendeur ne reçoit que les produits de son stockage');
  reset(); tables = spaceTables(); r = res(); await R.posProductsRoute({}, r, { ...sp2, sell_space: undefined });
  ok(r.body.products.length === 1 && r.body.products[0].id === 'p3' && r.body.my_space === 'main', 'plusieurs stockages et rien de choisi : le vendeur est limité au stockage principal (il ne change pas seul)');
  reset(); tables = spaceTables(); tables.df_settings = [{ stock_spaces: [{ id: 'main', name: 'Boutique' }] }]; r = res(); await R.posProductsRoute({}, r, { ...sp2, sell_space: undefined });
  ok(r.body.products.length === 2 && r.body.my_space === null, 'un seul stockage : pas de limite');
  reset(); tables = spaceTables(); r = res(); await R.posProductsRoute({}, r, { ...sp2, sell_space: 'efface' });
  ok(r.body.my_space === 'main', 'stockage choisi qui n\'existe plus : retour au principal');
  reset(); tables = spaceTables(); r = res(); await R.posProductsRoute({}, r, { id: 'a1', role: 'admin', sell_space: 's2' });
  ok(r.body.products.length === 2 && r.body.my_space === null, 'le responsable n\'est jamais limité');
  reset(); tables = spaceTables(); rpcResult = { data: { sale: { id: 'sale-x', no: 'V-1', by: 's1' }, duplicate: false }, error: null }; r = res(); await R.posSaleRoute({ body: { sale_id: 'sale-x', lines: [{ product_id: 'p3', qty: 1 }], received: 5000 } }, r, sp2);
  ok(r.code === 403 && r.body.code === 'space' && !calls.some(c => c.fn === 'df_make_sale'), 'vente d\'un produit d\'un AUTRE stockage : refusée par le serveur, la base n\'est pas appelée');
  reset(); tables = spaceTables(); rpcResult = { data: { sale: { id: 'sale-y', no: 'V-2', by: 's1' }, duplicate: false }, error: null }; r = res(); await R.posSaleRoute({ body: { sale_id: 'sale-y', lines: [{ product_id: 'p1', qty: 1 }], received: 5000 } }, r, sp2);
  ok(r.code === 200 && calls.some(c => c.fn === 'df_make_sale'), 'vente d\'un produit de SON stockage : acceptée');
  reset(); tables = spaceTables(); rpcResult = { data: { sale: { id: 'sale-z', no: 'V-3', by: 's1' }, duplicate: false }, error: null }; r = res(); await R.posSaleRoute({ body: { sale_id: 'sale-z', lines: [{ product_id: 'p1', qty: 1 }], received: 5000 } }, r, { ...sp2, sell_space: undefined });
  ok(r.code === 403 && r.body.code === 'space', 'rien de choisi : un produit hors du stockage principal est refusé');
  reset(); tables = spaceTables(); r = res(); await R.posExchangeRoute({ body: { exchange_id: 'ex1', sale_id: 'sale-1', picks: [{ product_id: 'p1', qty: 1 }], new_sale_id: 'sale-n', lines: [{ product_id: 'p3', qty: 1 }], paid: 0 } }, r, { ...sp2, role: 'admin' });
  ok(!calls.some(c => c.fn === 'df_exchange_sale' && false) && r.code !== 403, 'échange par le responsable : pas limité par un stockage');
  ok(/const wantSpace = admin \? \(rec as any\)\.sell_space : \(existing as any\)\?\.sell_space;/.test(src) && /if \(\(existing as any\)\?\.space_request\) \(toSave as any\)\.space_request = \(existing as any\)\.space_request; else delete \(toSave as any\)\.space_request;/.test(src), 'synchro : seul le responsable change « sell_space » ; la demande (space_request) n\'est jamais écrite par le navigateur');
  ok(src.includes('if (action === "pos-space-request" && req.method === "POST")') && src.includes('if (action === "pos-space-decision" && req.method === "POST")'), 'routes de demande et de décision branchées dans df-api');
  const rd = (f: string) => fs.readFileSync(f, 'utf8');
  ok(/spaces = db\.getUsers\(\)\.filter\(u => u\.space_request\)/.test(rd('src/utils/pendingCount.ts')) && /\+ spaces \}/.test(rd('src/utils/pendingCount.ts')), 'la demande de stockage est comptée dans les validations (cloche, menu, accueil)');
  ok(rd('src/views/admin/AdminDashboard.tsx').includes("<SpaceRequestsCard />") && rd('src/views/admin/EmployeesManagement.tsx').includes('<SpaceRequestsCard />') && rd('src/components/SpaceRequestsCard.tsx').includes('db.posSpaceDecision'), 'le responsable voit la demande dans Validations et dans Équipe, avec Accepter / Refuser');
  // ajout de produit par le vendeur (autorisé par le responsable, vendeur par vendeur)
  const adder = { id: 's1', role: 'employee', can_sell: true, can_add_products: true, sell_space: 's2' };
  const addBody = (o: any = {}) => ({ body: { product_id: 'pv-1', name: '  Savon   neuf ', sell_price_ar: 2500, qty: 12, photo_url: '', ...o } });
  const addTables = () => ({ ...spaceTables(), df_stock_moves: [] as any[] });
  // ---- déplacer et numéroter des produits dans les zones (phase A) ----
  const Zp = await import('../src/utils/zonePlan');
  const zr = (() => { let sd = 99; return () => (sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296; })();
  const zpick = <T,>(a: T[]): T => a[Math.floor(zr() * a.length)];
  let zsame = 0, zdiff: any = null;
  for (let i = 0; i < 3000; i++) {
    const raw = zr() < .1 ? zpick<unknown>([null, 5, 'x', {}, []]) : Array.from({ length: zpick([0, 1, 1, 2, 3, 51, 52]) }, (_, k) => (zr() < .1 ? zpick<unknown>([null, 3, 'a']) : { product_id: zr() < .15 ? zpick<unknown>(['', 5, 'a b', 'x'.repeat(81), 'p1']) : `p${zr() < .3 ? 1 : k}`, ...(zr() < .6 ? { zone_id: zpick<unknown>([undefined, null, '', 'home', 'zb', 'a b', 5, 'z'.repeat(41)]) } : {}), ...(zr() < .6 ? { order: zpick<unknown>([undefined, null, 0, 1, 9999, 10000, 2.5, '3', -1, NaN]) } : {}) }));
    const a = JSON.stringify(R.posAssignClean(raw)), b = JSON.stringify(Zp.cleanAssign(raw));
    if (a === b) zsame++; else if (!zdiff) zdiff = { raw, a, b };
  }
  ok(zsame === 3000, `déplacer/numéroter : le nettoyage du serveur est EXACTEMENT celui du site sur 3000 demandes au hasard${zdiff ? ' (écart : ' + JSON.stringify(zdiff).slice(0, 300) + ')' : ''}`);
  const zgrid = { cols: 3, rows: 1, slots: ['home', 'zb', 'zc'], zones: [{ id: 'home', name: 'Accueil' }, { id: 'zb', name: 'Cave' }, { id: 'zc', name: 'Fond' }] };
  const zTables = () => ({ ...spaceTables(), df_products: [
    { id: 'p1', name: 'A', sell_price_ar: 1000, buy_price_ar: 400, unit: 'unité', storage_id: 's2', updated_at: '2020-01-01T00:00:00.000Z' },
    { id: 'p2', name: 'B', sell_price_ar: 700, unit: 'unité', storage_id: 's2', zone_id: 'zb', zone_order: 3 },
    { id: 'p3', name: 'C', sell_price_ar: 500, unit: 'unité' },
    { id: 'p5', name: 'E', sell_price_ar: 100, unit: 'unité', storage_id: 's2', archived: true },
  ] });
  const zReq = (items: any[], o: any = {}) => ({ body: { storage_id: 's2', items, ...o } });
  const zRun = async (items: any[], me: any = adder, o: any = {}) => { reset(); tables = zTables(); rpcResult = { data: { plan: { floors: [], grid: zgrid }, version: 1 }, error: null }; r = res(); await R.posZoneAssignRoute(zReq(items, o), r, me); return r; };
  const zProd = (id: string) => tables.df_products.find((x: any) => x.id === id);
  await zRun([{ product_id: 'p1', zone_id: 'zb', order: 2 }, { product_id: 'p2', zone_id: 'zc' }]);
  ok(r.code === 200 && r.body.count === 2 && zProd('p1').zone_id === 'zb' && zProd('p1').zone_order === 2 && zProd('p2').zone_id === 'zc' && zProd('p2').zone_order === 3, 'déplacer : la zone et le numéro sont écrits ; un produit déplacé garde son numéro');
  ok(zProd('p1').name === 'A' && zProd('p1').sell_price_ar === 1000 && zProd('p1').buy_price_ar === 400 && zProd('p1').storage_id === 's2' && zProd('p1').updated_at !== '2020-01-01T00:00:00.000Z', 'déplacer : rien d\'autre ne change (nom, prix de vente, prix d\'achat, stockage) ; la date de modification est mise à jour (les autres appareils le voient)');
  await zRun([{ product_id: 'p2', zone_id: 'home', order: 0 }]);
  ok(r.code === 200 && !('zone_id' in zProd('p2')) && !('zone_order' in zProd('p2')) && !calls.some(c => c.fn === 'df_get_stock_plan'), '« Accueil » et numéro 0 : la zone et le numéro sont enlevés (sans lire le plan : aucune zone nommée)');
  await zRun([{ product_id: 'p2', order: 7 }]);
  ok(r.code === 200 && zProd('p2').zone_id === 'zb' && zProd('p2').zone_order === 7, 'numéroter seulement : la zone ne bouge pas');
  await zRun([{ product_id: 'p1', zone_id: 'zz' }]);
  ok(r.code === 422 && r.body.code === 'bad_zone' && upserts.length === 0, 'zone qui n\'est pas dans le plan : refusée, rien n\'est écrit');
  await zRun([{ product_id: 'p1', zone_id: 'zb' }, { product_id: 'p3', zone_id: 'zb' }]);
  ok(r.code === 403 && r.body.code === 'space' && upserts.length === 0 && !('zone_id' in zProd('p1')), 'un produit d\'un AUTRE stockage : tout est refusé, même le produit permis (tout ou rien)');
  await zRun([{ product_id: 'p5', zone_id: 'zb' }]); const a5 = r.code + r.body.code;
  await zRun([{ product_id: 'inconnu', zone_id: 'zb' }]);
  ok(a5 === '404no_product' && r.code === 404 && r.body.code === 'no_product' && upserts.length === 0, 'produit archivé ou inconnu : refusé');
  await zRun([{ product_id: 'p1', order: 10000 }]); const o1 = r.body.code; await zRun([{ product_id: 'p1', order: 2.5 }]); const o2 = r.body.code;
  ok(o1 === 'bad_order' && o2 === 'bad_order' && r.code === 422 && upserts.length === 0, 'numéro hors de 1 à 9999 ou décimal : refusé');
  await zRun([]); const e1 = r.body.code; await zRun([{ product_id: 'p1' }]); const e2 = r.body.code; await zRun([{ product_id: 'p1', order: 1 }, { product_id: 'p1', order: 2 }]); const e3 = r.body.code;
  await zRun(Array.from({ length: 51 }, (_, i) => ({ product_id: `p${i}`, order: 1 })));
  ok(e1 === 'bad_items' && e2 === 'bad_items' && e3 === 'bad_items' && r.code === 422 && r.body.code === 'too_many' && upserts.length === 0, 'demande vide, sans zone ni numéro, avec un produit deux fois, ou de plus de 50 produits : refusée');
  await zRun([{ product_id: 'p1', zone_id: 'zb' }], adder, { storage_id: 'main' });
  ok(r.code === 403 && r.body.code === 'space' && upserts.length === 0, 'un vendeur limité à un stockage ne peut pas viser un autre stockage');
  await zRun([{ product_id: 'p1', zone_id: 'zb' }], plain);
  ok(r.code === 403 && r.body.code === 'forbidden' && upserts.length === 0, 'quelqu\'un qui ne vend pas : refusé');
  await zRun([{ product_id: 'p3', zone_id: 'zb' }], { id: 'a1', role: 'admin' }, { storage_id: 'main' });
  ok(r.code === 200 && zProd('p3').zone_id === 'zb', 'le responsable choisit le stockage et peut déplacer les produits de n\'importe lequel');
  reset(); tables = zTables(); rpcResult = { data: null, error: { message: 'boom' } }; r = res(); await R.posZoneAssignRoute(zReq([{ product_id: 'p1', zone_id: 'zb' }]), r, adder);
  ok(r.code === 500 && upserts.length === 0, 'plan illisible : erreur franche, rien n\'est écrit');
  ok(src.includes('if (action === "pos-zone-assign" && req.method === "POST") return await posZoneAssignRoute(req, res, me);'), 'la route pos-zone-assign est branchée dans df-api (POST)');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody(), r, adder);
  const pu = upserts.find(u => u.table === 'df_products'), mu = upserts.find(u => u.table === 'df_stock_moves');
  ok(r.code === 200 && !!pu && pu.value.data.name === 'Savon neuf' && pu.value.data.sell_price_ar === 2500 && pu.value.data.buy_price_ar === 0 && pu.value.data.storage_id === 's2' && pu.value.data.created_by === 's1', 'ajout : nom propre, prix de vente, prix d\'achat 0, dans le stockage du vendeur');
  ok(!!mu && mu.value.data.type === 'in' && mu.value.data.qty === 12 && mu.value.id === 'pv-1-start' && audit.some(a => a.action === 'pos_product_add'), 'ajout : quantité = entrée « stock de départ » (id fixe) et journal d\'audit');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody({ zone_id: 'zcave' }), r, adder);
  ok(r.code === 200 && upserts.find(u => u.table === 'df_products')?.value.data.zone_id === 'zcave', 'ajout : la zone choisie par le vendeur est écrite sur le produit');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody(), r, adder);
  ok(r.code === 200 && upserts.find(u => u.table === 'df_products')?.value.data.zone_id === undefined, 'ajout sans zone : aucune zone écrite (= « Accueil »)');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody({ zone_id: 'zcave', zone_order: 3 }), r, adder);
  ok(r.code === 200 && upserts.find(u => u.table === 'df_products')?.value.data.zone_order === 3, 'ajout : le numéro dans la zone choisi par le vendeur est écrit sur le produit');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody({ zone_order: 0 }), r, adder); const z0 = upserts.find(u => u.table === 'df_products')?.value.data.zone_order;
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody({ zone_order: null }), r, adder);
  ok(z0 === undefined && r.code === 200 && upserts.find(u => u.table === 'df_products')?.value.data.zone_order === undefined, 'ajout : numéro 0 ou vide = aucun numéro (« À la fin »)');
  for (const bad of [10000, -1, 2.5, '3', 'x', {}]) { reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody({ zone_order: bad as any }), r, adder); if (!(r.code === 422 && r.body.code === 'bad_order' && upserts.length === 0)) { ok(false, `ajout : le faux numéro ${JSON.stringify(bad)} doit être refusé`); } }
  ok(true, 'ajout : un faux numéro (hors 1 à 9999, décimal, texte) est refusé, rien n\'est écrit');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody({ qty: 0 }), r, adder);
  ok(r.code === 200 && !upserts.some(u => u.table === 'df_stock_moves'), 'ajout sans quantité : pas d\'entrée de stock');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody(), r, { ...adder, can_add_products: false });
  ok(r.code === 403 && r.body.code === 'add_off' && upserts.length === 0, 'ajout refusé si le responsable ne l\'a pas autorisé');
  reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody(), r, plain);
  ok(r.code === 403 && upserts.length === 0, 'ajout refusé pour quelqu\'un qui ne vend pas');
  for (const [label, o, code] of [['nom vide', { name: '   ' }, 'bad_name'], ['prix 0', { sell_price_ar: 0 }, 'bad_price'], ['prix décimal', { sell_price_ar: 10.5 }, 'bad_price'], ['prix texte', { sell_price_ar: 'abc' }, 'bad_price'], ['quantité négative', { qty: -1 }, 'bad_qty'], ['quantité décimale', { qty: 1.5 }, 'bad_qty'], ['quantité folle', { qty: 2e9 }, 'bad_qty'], ['identifiant invalide', { product_id: 'a b/c' }, 'bad_id'], ['photo d\'ailleurs', { photo_url: 'https://evil.example/x.png' }, 'bad_photo']] as const) {
    reset(); tables = addTables(); r = res(); await R.posProductAddRoute(addBody(o as any), r, adder); ok(r.body.code === code && upserts.length === 0, `ajout refusé : ${label}`);
  }
  reset(); tables = addTables(); tables.df_products.push({ id: 'p9', name: 'savon NEUF', sell_price_ar: 1, storage_id: 's2' }); r = res(); await R.posProductAddRoute(addBody(), r, adder);
  ok(r.code === 409 && r.body.code === 'name_taken' && upserts.length === 0, 'ajout refusé : nom déjà pris dans CE stockage (sans tenir compte des majuscules)');
  reset(); tables = addTables(); tables.df_products.push({ id: 'p9', name: 'Savon neuf', sell_price_ar: 1, storage_id: 'main' }); r = res(); await R.posProductAddRoute(addBody(), r, adder);
  ok(r.code === 200, 'même nom dans un AUTRE stockage : permis');
  reset(); tables = addTables(); tables.df_products.push({ id: 'pv-1', name: 'Savon neuf', sell_price_ar: 2500, storage_id: 's2', created_by: 's1' }); r = res(); await R.posProductAddRoute(addBody(), r, adder);
  ok(r.code === 200 && r.body.duplicate === true && upserts.length === 0, 'même demande renvoyée : un seul produit, rien d\'écrit deux fois');
  reset(); tables = addTables(); tables.df_products.push({ id: 'pv-1', name: 'Produit de l\'admin', sell_price_ar: 9999, storage_id: 's2', created_by: 'a1' }); r = res(); await R.posProductAddRoute(addBody(), r, adder);
  ok(r.code === 409 && upserts.length === 0 && tables.df_products.find((p: any) => p.id === 'pv-1').name === 'Produit de l\'admin', 'un vendeur ne peut JAMAIS écraser un produit existant en reprenant son identifiant');
  reset(); tables = addTables(); r = res(); await R.posUploadRoute({ body: { dataUrl: 'data:application/pdf;base64,AAAA' } }, r, adder);
  ok(r.code === 400 && r.body.code === 'bad_photo', 'photo : seulement une image');
  reset(); tables = addTables(); r = res(); await R.posUploadRoute({ body: { dataUrl: 'data:image/png;base64,AAAA' } }, r, { ...adder, can_add_products: false });
  ok(r.code === 403 && r.body.code === 'add_off', 'photo : refusée si l\'ajout n\'est pas autorisé');
  reset(); tables = addTables(); r = res(); await R.posProductsRoute({}, r, adder);
  ok(r.body.can_add === true, 'la liste dit au vendeur autorisé qu\'il peut ajouter');
  reset(); tables = addTables(); r = res(); await R.posProductsRoute({}, r, { ...adder, can_add_products: undefined });
  ok(r.body.can_add === false, 'sans autorisation : pas de bouton d\'ajout');
  ok(/const wantAdd = admin \? \(rec as any\)\.can_add_products === true : \(existing as any\)\?\.can_add_products === true;/.test(src), 'synchro : seul le responsable change « peut ajouter des produits »');
  // demande de changement
  reset(); tables = spaceTables(); r = res(); await R.posSpaceRequestRoute({ body: { to: 'main' } }, r, sp2);
  ok(r.code === 200 && r.body.request.to === 'main' && upserts.length === 1 && upserts[0].value.data.space_request.to === 'main' && upserts[0].value.data.sell_space === 's2', 'demande : enregistrée sur la fiche, le stockage actuel ne change PAS');
  for (const [label, body, who, code] of [['stockage inconnu', { to: 'zzz' }, sp2, 400], ['nom invalide', { to: 'A B' }, sp2, 400], ['même stockage', { to: 's2' }, sp2, 409], ['le responsable ne demande pas', { to: 'main' }, { id: 'a1', role: 'admin' }, 403], ['employé sans droit', { to: 'main' }, plain, 403]] as const) {
    reset(); tables = spaceTables(); r = res(); await R.posSpaceRequestRoute({ body }, r, who as any); ok(r.code === code && upserts.length === 0, `demande refusée : ${label}`);
  }
  // décision du responsable
  const withReq = () => { const t2: any = spaceTables(); t2.df_users[0].space_request = { to: 'main', at: '2026-12-08T10:00:00Z' }; return t2; };
  reset(); tables = withReq(); r = res(); await R.posSpaceDecisionRoute({ body: { user_id: 's1', accept: true } }, r, { id: 'a1', role: 'admin' });
  ok(r.code === 200 && r.body.sell_space === 'main' && tables.df_users[0].sell_space === 'main' && !('space_request' in tables.df_users[0]), 'accepter : le stockage change et la demande disparaît');
  reset(); tables = withReq(); r = res(); await R.posSpaceDecisionRoute({ body: { user_id: 's1', accept: false } }, r, { id: 'a1', role: 'admin' });
  ok(r.code === 200 && tables.df_users[0].sell_space === 's2' && !('space_request' in tables.df_users[0]), 'refuser : le stockage reste, la demande disparaît');
  reset(); tables = withReq(); r = res(); await R.posSpaceDecisionRoute({ body: { user_id: 's1', accept: true } }, r, sp2);
  ok(r.code === 403 && tables.df_users[0].sell_space === 's2' && tables.df_users[0].space_request, 'un vendeur ne peut pas accepter sa propre demande');
  reset(); tables = spaceTables(); r = res(); await R.posSpaceDecisionRoute({ body: { user_id: 's1', accept: true } }, r, { id: 'a1', role: 'admin' });
  ok(r.code === 404 && r.body.code === 'no_request', 'décision sans demande : 404');
  reset(); tables = withReq(); r = res(); await R.posProductsRoute({}, r, tables.df_users[0]);
  ok(r.body.space_request && r.body.space_request.to === 'main', 'le vendeur voit sa demande en attente');
  ok(/p_discount numeric default 0, p_max_pct numeric default null/.test(mig) && /drop function if exists public\.df_make_sale\(text, text, jsonb, numeric, text, boolean\)/.test(mig), 'base : nouveaux paramètres avec valeurs par défaut, ancienne signature retirée (pas de doublon)');
  ok(/raise exception 'discount_off'/.test(mig) && /raise exception 'discount_cap'/.test(mig) && /raise exception 'bad_discount'/.test(mig) && /disc >= gross/.test(mig), 'base : refuse remise coupée, trop grande, illisible ou égale à toute la vente');
  ok(/'amount_ar', total/.test(mig) && /total := gross - disc/.test(mig), 'base : l\'argent entré est ce que le client paie (net)');
  ok(/revoke all on function public\.df_make_sale\(text, text, jsonb, numeric, text, boolean, numeric, numeric\)/.test(mig), 'base : la nouvelle fonction reste fermée au navigateur');
  ok(/stotal \/ sgross/.test(mig) && /p_kind = 'cancel' and sdisc > 0/.test(mig), 'retour : au prorata du payé ; annulation : rend exactement le reste du payé');
  ok(parseSaleNote('Vente V-20261207-001 · prix 1000 · remise 200')?.discount === 200, 'la note écrite par la base (« · remise 200 ») est lue par le site');
}

console.log(`\n${n - fails}/${n} contrôles OK`);
process.exit(fails ? 1 : 0);
