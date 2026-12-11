// Contrôle du serveur du plan du stock (B3) : le VRAI code du bloc STOCKPLAN (routes pos-plan et pos-plan-save) est extrait de df-api et joué avec une fausse base (aucun réseau).
// Il compare aussi le nettoyage du serveur (`planClean`) à celui du site (`cleanPlan`, utils/stockPlan.ts) sur des milliers de plans au hasard, et les fonctions appelées à la migration SQL. Lancer : npm run check:stock-plan-server
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import * as P from '../src/utils/stockPlan';
import * as R from '../src/utils/roles';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const src = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const sql = fs.readFileSync('supabase/migrations/20261207_create_df_stock_plans.sql', 'utf8').replace(/^--.*$/gm, '');
const grab = (a: string, b: string): string => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`bloc introuvable : ${a}`); return src.slice(i, j); };
const pos = grab('// ===== BEGIN ROLES', '// ===== END ROLES =====') + grab('// ===== BEGIN POS', '// ===== END POS =====');
const posRoutes = grab('const posFail = ', 'async function posDiscountRule');
const plan = grab('// ===== BEGIN STOCKPLAN', '// ===== END STOCKPLAN =====');
const js = transformSync(`${pos}\n${posRoutes}\n${plan}\nreturn { planClean, gridClean, planCleanFull, planErrorOf, planVersion, posPlanRoute, posPlanSaveRoute, PLAN_ERRORS, planStorageKnown };`, { loader: 'ts', target: 'es2022' }).code;

// ---- fausse base ----
interface Call { fn: string; args: any }
let calls: Call[] = [];
let rpcResult: { data?: any; error?: { message: string } | null } = { data: null, error: null };
let productStorages: string[] = [];
const sb = {
  rpc: async (fn: string, args: any) => { calls.push({ fn, args }); return rpcResult; },
  from: (table: string) => {
    let wanted = '';
    const chain: any = { select: () => chain, eq: (_k: string, v: string) => { wanted = v; return chain; }, limit: async () => ({ data: table === 'df_products' && productStorages.includes(wanted) ? [{ id: 'p1' }] : [], error: null }) };
    return chain;
  },
};
const mk = new Function('sb', 'T', js);
const S = mk(sb, { products: 'df_products' });
const res = () => { const r: any = { code: 200, body: null }; r.status = (c: number) => { r.code = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; return r; };
const seller = { id: 's1', role: 'seller' }, admin = { id: 'a1', role: 'admin' }, canSellEmp = { id: 'e2', role: 'employee', can_sell: true }, plain = { id: 'e1', role: 'employee' }, entryOnly = { id: 'e3', role: 'employee', can_sell: true, entry_only: true };
const reset = () => { calls = []; rpcResult = { data: null, error: null }; productStorages = []; };
const sv = () => calls.find(c => c.fn === 'df_save_stock_plan'); // l'enregistrement ; un envoi sans grille lit d'abord la grille déjà enregistrée (df_get_stock_plan)
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, canon((v as any)[k])])) : v);
const J = (v: unknown) => JSON.stringify(canon(v));

// ---------- 1) Même nettoyage que le site ----------
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const junk = (): unknown => pick([null, undefined, 5, -3, 1.5, 'x', '', true, [], {}, NaN, Infinity, 'a'.repeat(100), [1, 2], { a: 1 }]);
const num = (): unknown => rnd() < 0.8 ? Math.floor(rnd() * 20) - 2 : rnd() < 0.5 ? rnd() * 20 : junk();
const idv = (): unknown => rnd() < 0.85 ? 'id' + Math.floor(rnd() * 8) : junk();
const cubeR = (): unknown => rnd() < 0.1 ? junk() : { id: idv(), label: rnd() < 0.8 ? pick(['  A  1 ', 'Rayon', '', 'x'.repeat(50)]) : junk(), x: num(), y: num(), w: rnd() < 0.7 ? Math.floor(rnd() * 5) + 1 : num(), h: rnd() < 0.7 ? Math.floor(rnd() * 5) + 1 : num(), shape: rnd() < 0.7 ? pick([...P.SHAPE_ORDER, 'zzz']) : junk(), color: rnd() < 0.7 ? pick([...P.COLORS, 'red']) : junk(), products: rnd() < 0.8 ? Array.from({ length: Math.floor(rnd() * 5) }, () => rnd() < 0.8 ? 'p' + Math.floor(rnd() * 6) : junk()) : junk() };
const floorR = (): unknown => rnd() < 0.1 ? junk() : { id: idv(), name: rnd() < 0.8 ? pick(['Étage 1', ' x  y ', '', 'z'.repeat(40)]) : junk(), cubes: rnd() < 0.9 ? Array.from({ length: Math.floor(rnd() * 12) }, cubeR) : junk() };
const planR = (): unknown => rnd() < 0.05 ? junk() : { floors: rnd() < 0.95 ? Array.from({ length: Math.floor(rnd() * 15) }, floorR) : junk() };
let same = 0, diff: unknown = null;
for (let i = 0; i < 4000; i++) { const raw = planR(); const a = J(S.planClean(raw)), b = J(P.cleanPlan(raw)); if (a === b) same++; else if (!diff) diff = { raw, a, b }; }
ok(same === 4000, `nettoyage du serveur = nettoyage du site sur 4000 plans au hasard (${same}/4000 identiques)` + (diff ? ` ; premier écart : ${JSON.stringify(diff).slice(0, 300)}` : ''));
const big = { floors: Array.from({ length: 30 }, (_, f) => ({ id: 'f' + f, name: 'E' + f, cubes: Array.from({ length: 80 }, (_, c) => ({ id: `c${f}-${c}`, label: '', x: c % 16, y: Math.floor(c / 16), w: 1, h: 1, shape: 'small', color: P.COLORS[0], products: [] })) })) };
const bigC = S.planClean(big);
ok(bigC.floors.length === P.MAX_FLOORS && bigC.floors.every((f: any) => f.cubes.length <= P.MAX_CUBES) && J(bigC) === J(P.cleanPlan(big)), `limites : ${P.MAX_FLOORS} étages et ${P.MAX_CUBES} cubes par étage, comme le site`);
const ov = S.planClean({ floors: [{ id: 'f', name: 'x', cubes: [{ id: 'a', x: 0, y: 0, w: 3, h: 3, products: ['p1', 'p2'] }, { id: 'b', x: 2, y: 2, w: 3, h: 3, products: [] }, { id: 'c', x: 15, y: 9, w: 3, h: 3, products: ['p1'] }, { id: 'd', x: 5, y: 0, w: 2, h: 2, products: ['p1', 'p3'] }] }] });
ok(ov.floors[0].cubes.map((c: any) => c.id).join() === 'a,d' && ov.floors[0].cubes[1].products.join() === 'p3', 'cubes qui se chevauchent ou sortent de l\'étage écartés ; un produit déjà rangé reste dans son premier cube');

// ---------- 2) Qui peut y toucher ----------
for (const [who, me, allowed] of [['vendeur', seller, true], ['responsable', admin, true], ['employé autorisé à vendre', canSellEmp, true], ['employé sans droit de vendre', plain, false], ['employé « saisie seule »', entryOnly, false], ['personne', null, false]] as const) {
  reset(); const r1 = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r1, me);
  reset(); const r2 = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: { floors: [] }, base_version: 0 } }, r2, me);
  ok(allowed ? r1.code === 200 && r2.code === 200 : r1.code === 403 && r2.code === 403 && r1.body.code === 'forbidden' && calls.length === 0, `${who} : ${allowed ? 'peut lire et enregistrer le plan' : 'refusé (403) en lecture et en écriture, rien n\'est demandé à la base'}`);
}

// ---------- 3) Lire ----------
reset(); rpcResult = { data: { plan: { floors: [{ id: 'f', name: 'Haut', cubes: [{ id: 'c', label: 'A', x: 0, y: 0, w: 2, h: 2, shape: 'small', color: P.COLORS[0], products: ['p1'] }] }] }, version: 4 }, error: null };
let r = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r, seller);
ok(r.code === 200 && r.body.version === 4 && r.body.plan.floors[0].cubes[0].products[0] === 'p1' && calls.length === 1 && calls[0].fn === 'df_get_stock_plan' && calls[0].args.p_storage_id === 'main' && Object.keys(calls[0].args).join() === 'p_storage_id', 'lire : demande df_get_stock_plan pour CE stockage, renvoie le plan et sa version');
reset(); rpcResult = { data: { plan: { floors: [{ id: 'f', name: 'x', cubes: [{ id: 'a', x: 0, y: 0, w: 3, h: 3 }, { id: 'b', x: 1, y: 1, w: 3, h: 3 }] }] }, version: 2 }, error: null };
r = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r, seller);
ok(r.body.plan.floors[0].cubes.length === 1, 'lire : même un plan abîmé dans la base est nettoyé avant d\'être envoyé');
reset(); rpcResult = { data: { plan: 'n\'importe quoi', version: 'x' }, error: null };
r = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r, seller);
ok(r.code === 200 && r.body.version === 0 && r.body.plan.floors.length === 0, 'lire : réponse de la base incompréhensible = plan vide version 0, jamais de plantage');
for (const bad of [undefined, '', 'a b', 'a/b', 'x'.repeat(81), 5, ['main'], { a: 1 }]) { reset(); r = res(); await S.posPlanRoute({ query: { storage: bad } }, r, seller); ok(r.code === 400 && r.body.code === 'bad_storage' && calls.length === 0, `lire : identifiant de stockage refusé (${JSON.stringify(bad)?.slice(0, 20)}) sans toucher la base`); }
reset(); r = res(); await S.posPlanRoute({}, r, seller);
ok(r.code === 400 && calls.length === 0, 'lire : demande sans paramètres = refusée, jamais de plantage');
reset(); rpcResult = { data: null, error: { message: 'connection refused at 10.0.0.1:5432' } };
r = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r, seller);
ok(r.code === 500 && !JSON.stringify(r.body).includes('10.0.0.1') && r.body.code === 'error', 'lire : erreur technique de la base = message clair, jamais le texte technique');

// ---------- 4) Enregistrer ----------
const good = { floors: [{ id: 'f', name: 'Haut', cubes: [{ id: 'c', label: 'A', x: 0, y: 0, w: 2, h: 2, shape: 'small', color: P.COLORS[0], products: ['p1'] }] }] };
reset(); rpcResult = { data: { conflict: false, version: 5, plan: good }, error: null };
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: good, base_version: 4 } }, r, seller);
ok(r.code === 200 && r.body.ok === true && r.body.conflict === false && r.body.version === 5 && !!sv() && sv()!.args.p_storage_id === 'main' && sv()!.args.p_base_version === 4 && sv()!.args.p_by === 's1' && J(sv()!.args.p_plan) === J(good), 'enregistrer : appelle df_save_stock_plan avec le stockage, la version de départ et l\'AUTEUR (le compte, pas ce que dit le navigateur)');
reset(); rpcResult = { data: { conflict: false, version: 1, plan: good }, error: null };
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: good, base_version: 0, by: 'hack', p_by: 'hack' } }, r, seller);
ok(sv()!.args.p_by === 's1', 'enregistrer : un « auteur » envoyé par le navigateur est ignoré');
reset(); rpcResult = { data: { conflict: true, version: 9, plan: { floors: [] } }, error: null };
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: good, base_version: 2 } }, r, seller);
ok(r.code === 200 && r.body.conflict === true && r.body.version === 9 && r.body.plan.floors.length === 0, 'enregistrer : version périmée = « conflict » avec le plan du serveur (la base n\'a rien écrit)');
reset(); rpcResult = { data: { conflict: false, version: 2, plan: good }, error: null };
const dirty = { floors: [{ id: 'f', name: 'x', cubes: [{ id: 'a', x: 0, y: 0, w: 3, h: 3, products: ['p1'] }, { id: 'b', x: 1, y: 1, w: 3, h: 3, products: ['p1'] }] }, 5] };
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: dirty, base_version: 1 } }, r, seller);
ok(!!sv() && sv()!.args.p_plan.floors.length === 1 && sv()!.args.p_plan.floors[0].cubes.length === 1, 'enregistrer : le plan est NETTOYÉ avant d\'aller à la base (le navigateur n\'est pas cru)');
// refus
const refus: [string, any, number, string][] = [
  ['corps vide', null, 400, 'bad_storage'], ['corps texte', 'x', 400, 'bad_storage'], ['sans stockage', { plan: good, base_version: 0 }, 400, 'bad_storage'], ['stockage avec espace', { storage_id: 'a b', plan: good, base_version: 0 }, 400, 'bad_storage'],
  ['version absente', { storage_id: 'main', plan: good }, 400, 'bad_version'], ['version négative', { storage_id: 'main', plan: good, base_version: -1 }, 400, 'bad_version'], ['version décimale', { storage_id: 'main', plan: good, base_version: 1.5 }, 400, 'bad_version'],
  ['version en texte', { storage_id: 'main', plan: good, base_version: '1' }, 400, 'bad_version'], ['version énorme', { storage_id: 'main', plan: good, base_version: 2e9 }, 400, 'bad_version'],
  ['plan absent', { storage_id: 'main', base_version: 0 }, 400, 'bad_plan'], ['plan texte', { storage_id: 'main', plan: 'x', base_version: 0 }, 400, 'bad_plan'], ['plan sans étages', { storage_id: 'main', plan: {}, base_version: 0 }, 400, 'bad_plan'],
  ['étages pas un tableau', { storage_id: 'main', plan: { floors: 5 }, base_version: 0 }, 400, 'bad_plan'], ['plan tableau', { storage_id: 'main', plan: [], base_version: 0 }, 400, 'bad_plan'],
  ['plan énorme', { storage_id: 'main', plan: { floors: [{ id: 'f', name: 'x', cubes: [{ id: 'c', x: 0, y: 0, w: 1, h: 1, products: Array.from({ length: 40000 }, (_, i) => 'produit-' + i) }] }] }, base_version: 0 }, 422, 'plan_too_big'],
];
for (const [label, body, code, c] of refus) { reset(); r = res(); await S.posPlanSaveRoute({ body }, r, seller); ok(r.code === code && r.body.code === c && calls.length === 0, `enregistrer : refusé (${label}) → ${c}, rien n'est demandé à la base`); }
reset(); r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: { floors: 'x' }, base_version: 3 } }, r, seller);
ok(r.code === 400 && calls.length === 0, 'enregistrer : un plan qui n\'a pas la forme d\'un plan n\'est JAMAIS nettoyé en plan vide (il effacerait tout) : il est refusé');
reset(); r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: { floors: [] }, base_version: 3 } }, r, seller);
ok(r.code === 200 && !!sv() && sv()!.args.p_plan.floors.length === 0, 'enregistrer : un plan VRAIMENT vide (tous les étages supprimés) est accepté');
// stockage inconnu
reset(); productStorages = ['sous-sol']; rpcResult = { data: { conflict: false, version: 1, plan: good }, error: null };
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'hors-sol', plan: good, base_version: 0 } }, r, seller);
ok(r.code === 404 && r.body.code === 'storage_unknown' && calls.length === 0, 'enregistrer : stockage où il n\'y a aucun produit = refusé (404), un vendeur ne crée pas de lignes au hasard');
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'sous-sol', plan: good, base_version: 0 } }, r, seller);
ok(r.code === 200 && !!sv(), 'enregistrer : stockage où il y a un produit = accepté');
reset(); rpcResult = { data: { conflict: false, version: 1, plan: good }, error: null };
r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: good, base_version: 0 } }, r, seller);
ok(r.code === 200, 'enregistrer : « main » (stockage par défaut) toujours accepté');
// erreurs de la base
for (const [msg, code, c] of [['bad_plan', 400, 'bad_plan'], ['plan_too_big', 422, 'plan_too_big'], ['too_many_floors', 422, 'too_many_floors'], ['too_many_cubes', 422, 'too_many_cubes'], ['bad_version', 400, 'bad_version'], ['bad_storage', 400, 'bad_storage'], ['deadlock detected', 500, 'error'], ['', 500, 'error']] as const) {
  reset(); rpcResult = { data: null, error: { message: msg } }; r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', plan: good, base_version: 0 } }, r, seller);
  ok(r.code === code && r.body.code === c && (c !== 'error' || !JSON.stringify(r.body).includes('deadlock')), `erreur de la base « ${msg || '(vide)'} » → ${code} ${c}`);
}

// ---------- 5) Branchement dans df-api, SQL et limites ----------
ok(src.includes('if (action === "pos-plan" && req.method === "GET") return await posPlanRoute(req, res, me);') && src.includes('if (action === "pos-plan-save" && req.method === "POST") return await posPlanSaveRoute(req, res, me);'), 'les deux routes sont branchées dans df-api (pos-plan en GET, pos-plan-save en POST)');
ok(/const SELLER_ROUTES = \["state", "pos-products", "pos-sales", "pos-sale", "pos-plan", "pos-plan-save", "pos-return", "pos-exchange", "pos-space-request", "pos-product-add", "pos-upload", "logout"\];/.test(src) && R.SELLER_ROUTES.join() === 'state,pos-products,pos-sales,pos-sale,pos-plan,pos-plan-save,pos-return,pos-exchange,pos-space-request,pos-product-add,pos-upload,logout', 'le Vendeur a ces deux routes en plus (même liste sur le serveur et sur le site)');
ok(R.canRoute('seller', 'pos-plan') && R.canRoute('seller', 'pos-plan-save') && !R.canRoute('seller', 'invoice-pay') && !R.canRoute('seller', 'plan-reset'), 'le Vendeur passe par pos-plan et pos-plan-save, toujours pas par le reste');
ok(!/\bT = \{[\s\S]*?\} as const/.exec(src)![0].includes('df_stock_plans') && !/from\("df_stock_plans"\)|sb\.from\(.*stock_plans/.test(src), 'df_stock_plans n\'est ni dans la synchro (T) ni lue en direct : seulement par les fonctions SQL');
ok(/rpc\("df_get_stock_plan", \{ p_storage_id: id \}\)/.test(plan) && /rpc\("df_save_stock_plan", \{ p_storage_id: b\.storage_id, p_plan: toSave, p_base_version: b\.base_version, p_by: me\.id \}\)/.test(plan), 'le serveur appelle les fonctions SQL avec les bons noms d\'arguments');
ok(/create or replace function public\.df_get_stock_plan\(p_storage_id text\)/.test(sql) && /create or replace function public\.df_save_stock_plan\(p_storage_id text, p_plan jsonb, p_base_version integer, p_by text default ''\)/.test(sql), 'ces noms d\'arguments existent dans la migration SQL');
const sqlErrs = [...sql.matchAll(/raise exception '(\w+)'/g)].map(m => m[1]);
ok(sqlErrs.length > 0 && sqlErrs.every(e => e in S.PLAN_ERRORS), `toutes les erreurs de la base sont traduites par le serveur (${[...new Set(sqlErrs)].join(', ')})`);
ok(/PLAN_MAX_FLOORS = 12\b/.test(plan) && /PLAN_MAX_CUBES = 60\b/.test(plan) && P.MAX_FLOORS === 12 && P.MAX_CUBES === 60 && /PLAN_MAX_CHARS = 300000/.test(plan) && /length\(p_plan::text\) > 300000/.test(sql), 'mêmes limites partout : site, serveur, base (12 étages, 60 cubes, 300 000 caractères)');
ok(!/sell_price|buy_price|\bprice\b|\bqty\b|received|total/i.test(plan.replace(/\/\/.*$/gm, '')), 'le bloc ne lit ni n\'écrit aucun prix, stock ni montant');


// ---------- 5) Plan de zones (phase 1) : le serveur nettoie la grille comme le site, et ne l'efface jamais ----------
const Z = await import('../src/utils/zonePlan');
const gridR = (): unknown => {
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const ids: unknown[] = ['home', 'a', 'b', 'c', 'd', 'x y', '', 5, null, 'z'.repeat(41)];
  return rnd() < .15 ? pick<unknown>([null, 5, 'x', [], true]) : {
    cols: pick<unknown>([undefined, 0, 1, 2, 3, 6, 7, 2.6, NaN, '3', -1]), rows: pick<unknown>([undefined, 0, 1, 2, 3, 6, 7, 1.4, 'x']),
    slots: rnd() < .1 ? pick<unknown>(['a', 5, null, {}]) : Array.from({ length: Math.floor(rnd() * 40) }, () => (rnd() < .3 ? null : pick(ids))),
    zones: rnd() < .1 ? pick<unknown>(['a', 5, null]) : Array.from({ length: Math.floor(rnd() * 8) }, () => (rnd() < .1 ? pick<unknown>([null, 3, 'a']) : { id: pick(ids), name: pick<unknown>(['  Cave  ', '', 'x'.repeat(40), 5, undefined, 'A  B']), color: pick<unknown>(['#F4D35E', '#000', 5, undefined, '#6D2E46']), status: pick<unknown>(['blocked', 'active', 'x', undefined]) })),
  };
};
let gs = 0, gd: any = null; for (let i = 0; i < 4000; i++) { const raw = gridR(); const a = J(S.gridClean(raw)), b = J(Z.cleanGrid(raw)); if (a === b) gs++; else if (!gd) gd = { raw, a, b }; }
ok(gs === 4000, `grille : le nettoyage du serveur donne EXACTEMENT celui du site sur 4000 cas au hasard${gd ? ' (écart : ' + JSON.stringify(gd).slice(0, 300) + ')' : ''}`);
const g1 = { cols: 2, rows: 1, slots: ['home', 'a'], zones: [{ id: 'home', name: 'Accueil', color: '#F4D35E', status: 'active' }, { id: 'a', name: 'Cave', color: '#C8B6FF', status: 'blocked' }] };
ok(J(S.planCleanFull({ floors: [], grid: g1 }).grid) === J(g1), 'plan : une grille valide est gardée telle quelle');
ok(S.planCleanFull({ floors: [] }).grid === undefined && J(S.planCleanFull({ floors: [] })) === J(S.planClean({ floors: [] })), 'plan : sans grille, le résultat est celui d\'avant (aucune clé « grid »)');
reset(); rpcResult = { data: { conflict: false, version: 6, plan: { floors: [], grid: g1 } }, error: null }; r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', base_version: 5, plan: { floors: [], grid: g1 } } }, r, seller);
ok(r.code === 200 && J(sv()!.args.p_plan.grid) === J(g1) && !calls.some(c => c.fn === 'df_get_stock_plan'), 'enregistrer : un plan AVEC grille l\'enregistre (sans relire la base)');
reset(); rpcResult = { data: { conflict: false, version: 6, plan: { floors: [], grid: g1 } }, error: null }; r = res(); await S.posPlanSaveRoute({ body: { storage_id: 'main', base_version: 5, plan: { floors: [] } } }, r, seller);
ok(r.code === 200 && calls[0].fn === 'df_get_stock_plan' && J(sv()!.args.p_plan.grid) === J(g1), 'enregistrer : un envoi SANS grille (ancien écran) garde la grille déjà enregistrée, il ne l\'efface jamais');
reset(); rpcResult = { data: { plan: { floors: [], grid: g1 }, version: 3 }, error: null }; r = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r, seller);
ok(r.code === 200 && J(r.body.plan.grid) === J(g1), 'lire : le plan renvoyé contient la grille de zones');
reset(); rpcResult = { data: { plan: { floors: [] }, version: 0 }, error: null }; r = res(); await S.posPlanRoute({ query: { storage: 'main' } }, r, seller);
ok(r.code === 200 && r.body.plan.grid === undefined, 'lire : pas de grille enregistrée = pas de clé « grid » (le site prend la grille de départ)');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
