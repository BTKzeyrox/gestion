// Contrôle de la suppression d'un stockage AVEC ses produits (route stock-space-delete) : le VRAI code de df-api est extrait et joué avec une fausse base (aucun réseau).
// Vérifie : admin seulement, les DEUX validations faites par le serveur (nom écrit, mot de passe + blocage), sauvegarde AVANT tout, produits jamais vendus supprimés / vendus ou en bon d'achat archivés,
// vendeurs déplacés, stockage retiré EN DERNIER, journal, arrêt propre en cas d'erreur. Lancer : npm run check:space-delete
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { sameSpaceName, spaceNameKey } from '../src/utils/stock';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const src = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');

// ---- extraction du vrai code ----
const fnSrc = (head: RegExp): string => { const m = head.exec(src); if (!m) throw new Error('introuvable : ' + head); const i = m.index; const e = src.indexOf('\n}\n', i); return src.slice(i, e + 3); };
const lineSrc = (head: RegExp): string => { const m = head.exec(src); if (!m) throw new Error('introuvable : ' + head); return src.slice(m.index, src.indexOf('\n', m.index) + 1); };
const code = [lineSrc(/^const spaceNameKey = /m), fnSrc(/^function cleanSpacePhoto\(/m), fnSrc(/^function cleanStockSpaces\(/m), fnSrc(/^async function posAllRows\(/m), lineSrc(/^const posStorageOf = /m), fnSrc(/^async function stockSpaceDelete\(/m)].join('\n');
const js = transformSync(`${code}\nreturn { stockSpaceDelete, spaceNameKey };`.replace(/^return /m, 'export const __r = '), { loader: 'ts' }).code.replace('export const __r = ', 'return ');

// ---- fausse base ----
type Row = { id: string; data: any; updated_at?: string };
let tables: Record<string, Row[]> = {};
let log: string[] = []; // ordre des actions (sauvegarde, suppressions, écritures)
let backup: 'ok' | 'fail' = 'ok';
let failOn: string | null = null; // « delete:df_products » = cette écriture échoue
const get = (r: Row, col: string): unknown => { // `data->>a`, `data->a->>b`, `id`
  if (col === 'id') return r.id;
  const parts = col.replace(/^data->>?/, '').split(/->>?/); let v: any = r.data; for (const p of parts) v = v == null ? undefined : v[p]; return v;
};
class Q {
  filters: ((r: Row) => boolean)[] = []; op: 'select' | 'delete' | 'upsert' = 'select'; payload: any; lim = Infinity; one = false; rangeFrom = 0; rangeTo = Infinity;
  constructor(public table: string) {}
  select() { return this; }
  eq(c: string, v: unknown) { this.filters.push(r => get(r, c) === v); return this; }
  in(c: string, vs: unknown[]) { this.filters.push(r => vs.includes(get(r, c) as any)); return this; }
  filter(c: string, op: string, v: string) { if (op === 'cs') { const want = JSON.parse(v)[0]; this.filters.push(r => { const a: any = get(r, c); return Array.isArray(a) && a.some(x => Object.entries(want).every(([k, val]) => x && x[k] === val)); }); } return this; }
  order() { return this; }
  limit(k: number) { this.lim = k; return this; }
  range(a: number, b: number) { this.rangeFrom = a; this.rangeTo = b; return this; }
  maybeSingle() { this.one = true; return this; }
  delete() { this.op = 'delete'; return this; }
  upsert(v: any) { this.op = 'upsert'; this.payload = v; return this; }
  then(res: (v: any) => any, rej?: (e: any) => any) { return Promise.resolve(this.run()).then(res, rej); }
  run(): any {
    const rows = (tables[this.table] = tables[this.table] || []);
    if (this.op === 'delete') {
      log.push(`delete:${this.table}`); if (failOn === `delete:${this.table}`) return { error: { message: 'boom' } };
      tables[this.table] = rows.filter(r => !this.filters.every(f => f(r))); return { error: null };
    }
    if (this.op === 'upsert') {
      log.push(`upsert:${this.table}`); if (failOn === `upsert:${this.table}`) return { error: { message: 'boom' } };
      for (const v of Array.isArray(this.payload) ? this.payload : [this.payload]) { const i = rows.findIndex(r => r.id === v.id); if (i >= 0) rows[i] = { ...rows[i], ...v }; else rows.push(v); }
      return { error: null };
    }
    const hit = rows.filter(r => this.filters.every(f => f(r))).slice(this.rangeFrom, Math.min(this.lim === Infinity ? this.rangeTo + 1 : this.lim, this.rangeTo + 1) + (this.lim === Infinity ? 0 : this.rangeFrom));
    return this.one ? { data: hit[0] ?? null, error: null } : { data: hit, error: null };
  }
}
const sb = { from: (t: string) => new Q(t), rpc: async (fn: string) => { log.push(`rpc:${fn}`); return fn === 'df_take_backup' ? (backup === 'ok' ? { data: 42, error: null } : { data: null, error: { message: 'x' } }) : { data: null, error: null }; } };
const T = { settings: 'df_settings', products: 'df_products', stock: 'df_stock_moves', users: 'df_users', purchases: 'df_purchase_orders' };
let guardFails = 0, guardClears = 0, locked = 0; const audits: any[] = [];
const env = {
  sb, T, POS_SALES: 'df_sales', ARCH_CACHE: null as any,
  guardCheck: async () => (locked ? { blocked: true, waitSec: locked } : { blocked: false, waitSec: 0 }), guardFail: async () => { guardFails++; }, guardClear: async () => { guardClears++; },
  retryMessage: (s: number) => `Réessaie dans ${s} s.`, checkPw: (pw: string, hash: string) => hash === `h:${pw}`, sleep: async () => {},
  auditLog: async (_me: any, action: string, target: any, detail: string) => { audits.push({ action, target, detail }); },
};
const fn = new Function(...Object.keys(env), js)(...Object.values(env)) as { stockSpaceDelete: (req: any, res: any, me: any) => Promise<any> };
const res = () => { const r: any = { code: 200, body: null }; r.status = (c: number) => { r.code = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; return r; };

const admin = { id: 'a1', role: 'admin' };
const world = (): Record<string, Row[]> => ({
  df_settings: [{ id: 'general', data: { company: 'X', stock_spaces: [{ id: 'main', name: 'Boutique' }, { id: 's2', name: 'Réserve' }] } }],
  df_products: [
    { id: 'p1', data: { id: 'p1', name: 'Vendu', storage_id: 's2' } }, // déjà vendu → archivé
    { id: 'p2', data: { id: 'p2', name: 'Dans un bon', storage_id: 's2' } }, // bon d'achat en cours → archivé
    { id: 'p3', data: { id: 'p3', name: 'Jamais vendu', storage_id: 's2' } }, // supprimé
    { id: 'p4', data: { id: 'p4', name: 'Autre stockage', storage_id: 'main' } },
    { id: 'p5', data: { id: 'p5', name: 'Déjà archivé', storage_id: 's2', archived: true } },
    { id: 'p6', data: { id: 'p6', name: 'Sans stockage' } }, // = « main »
  ],
  df_stock_moves: [{ id: 'm1', data: { id: 'm1', product_id: 'p1' } }, { id: 'm3', data: { id: 'm3', product_id: 'p3' } }, { id: 'm3b', data: { id: 'm3b', product_id: 'p3' } }, { id: 'm4', data: { id: 'm4', product_id: 'p4' } }],
  df_sales: [{ id: 'v1', data: { id: 'v1', lines: [{ product_id: 'p1', qty: 1 }] } }],
  df_purchase_orders: [{ id: 'b1', data: { id: 'b1', status: 'ordered', lines: [{ product_id: 'p2', qty: 3 }] } }, { id: 'b2', data: { id: 'b2', status: 'received', lines: [{ product_id: 'p3', qty: 3 }] } }],
  df_users: [{ id: 'a1', data: { id: 'a1', role: 'admin' } }, { id: 'u1', data: { id: 'u1', role: 'seller', sell_space: 's2' } }, { id: 'u2', data: { id: 'u2', role: 'seller', sell_space: 'main', space_request: { to: 's2' } } }, { id: 'u3', data: { id: 'u3', role: 'seller', sell_space: 's2', space_request: { to: 's2' } } }],
  df_credentials: [{ id: 'c1', data: { user_id: 'a1', username: 'btk', password_hash: 'h:secret' } }],
});
// `df_credentials` se lit par colonnes réelles (user_id, username, password_hash) : on les met aussi à plat
const flat = () => { const w = world(); (w.df_credentials as any[]) = [{ id: 'c1', user_id: 'a1', username: 'btk', password_hash: 'h:secret', data: {} }]; return w; };
const orig = Q.prototype.eq; Q.prototype.eq = function (c: string, v: unknown) { if (this.table === 'df_credentials') { this.filters.push((r: any) => r[c] === v); return this; } return orig.call(this, c, v); };
const body = (o: any = {}) => ({ body: { space_id: 's2', name: 'Réserve', password: 'secret', ...o }, headers: { ip: '1.1.1.1' } });
const run = async (b: any, me: any = admin) => { log = []; audits.length = 0; guardFails = 0; guardClears = 0; const r = res(); await fn.stockSpaceDelete(b, r, me); return r; };
const fresh = () => { tables = flat(); backup = 'ok'; failOn = null; locked = 0; env.ARCH_CACHE = null; };
const ids = (t: string) => (tables[t] || []).map(r => r.id).join();
const space = () => (tables.df_settings[0].data.stock_spaces as any[]).map(s => s.id).join();

// ---- qui, et les validations ----
fresh(); let r = await run(body(), { id: 's1', role: 'seller' });
ok(r.code === 403 && space() === 'main,s2' && !log.length, 'seulement l\'admin (un vendeur est refusé, rien n\'est touché)');
fresh(); r = await run(body(), { id: 'g1', role: 'manager' });
ok(r.code === 403 && space() === 'main,s2', 'un autre rôle (gestionnaire) est refusé aussi');
fresh(); r = await run({ body: { space_id: 's2', name: '', password: 'secret' } });
const m1 = r.body.code; r = await run({ body: { space_id: 's2', name: 'Réserve', password: '' } });
ok(m1 === 'missing' && r.code === 400 && r.body.code === 'missing' && space() === 'main,s2', 'nom ou mot de passe manquant : refusé');
fresh(); r = await run(body({ space_id: '../x' })); const a1 = r.body.code; r = await run(body({ space_id: 'inconnu' }));
ok(a1 === 'bad_space' && r.code === 404 && r.body.code === 'no_space', 'stockage au nom faux ou inconnu : refusé');
fresh(); tables.df_settings[0].data.stock_spaces = [{ id: 's2', name: 'Réserve' }]; r = await run(body());
ok(r.code === 409 && r.body.code === 'space_last' && ids('df_products').includes('p3'), 'le DERNIER stockage ne se supprime jamais');
fresh(); r = await run(body({ name: 'Boutique' }));
ok(r.code === 422 && r.body.code === 'name_mismatch' && ids('df_products').includes('p3') && !log.includes('rpc:df_take_backup') && guardFails === 0, 'validation 1 : un mauvais nom est refusé ; ni sauvegarde, ni compteur d\'essais, rien n\'est touché');
fresh(); r = await run(body({ name: '  RÉSERVE ' }));
ok(r.code === 200, 'validation 1 : le nom compte sans tenir compte des majuscules ni des espaces en trop');
fresh(); r = await run(body({ name: 'Reserve' }));
ok(r.code === 422 && space() === 'main,s2', 'validation 1 : les accents comptent (« Reserve » n\'est pas « Réserve »)');
fresh(); r = await run(body({ password: 'faux' }));
ok(r.code === 401 && r.body.code === 'bad_password' && guardFails === 1 && ids('df_products').includes('p3') && !log.includes('rpc:df_take_backup'), 'validation 2 : un mauvais mot de passe est refusé, compté comme essai raté, rien n\'est touché (pas même la sauvegarde)');
fresh(); locked = 120; r = await run(body());
ok(r.code === 429 && r.body.code === 'locked' && r.body.retry_after === 120 && ids('df_products').includes('p3'), 'trop d\'essais ratés : blocage (même avec le bon mot de passe), rien n\'est touché');
fresh(); r = await run(body({ password: 'secret' }));
ok(r.code === 200 && guardClears === 1, 'bon mot de passe : les essais ratés sont oubliés');
fresh(); tables.df_credentials = []; r = await run(body());
ok(r.code === 403 && r.body.code === 'no_password' && ids('df_products').includes('p3'), 'compte sans mot de passe connu : refusé');

// ---- la sauvegarde d'abord ----
fresh(); backup = 'fail'; r = await run(body());
ok(r.code === 500 && r.body.code === 'backup_failed' && ids('df_products').includes('p3') && space() === 'main,s2' && !log.some(l => l.startsWith('delete') || l.startsWith('upsert')), 'sauvegarde impossible : RIEN n\'est supprimé');

// ---- le grand ménage ----
fresh(); r = await run(body());
ok(r.code === 200 && r.body.ok === true && r.body.backup_id === 42 && r.body.deleted === 1 && r.body.archived === 2 && r.body.sellers_moved === 2, 'résultat : sauvegarde n° 42, 1 produit supprimé, 2 archivés, 2 vendeurs déplacés');
ok(log[0] === 'rpc:df_take_backup', 'la sauvegarde est la PREMIÈRE action');
ok(!ids('df_products').includes('p3') && ids('df_products').split(',').includes('p4') && ids('df_products').split(',').includes('p6'), 'le produit jamais vendu est supprimé ; ceux des autres stockages (et sans stockage = « main ») restent');
ok(tables.df_products.find(p => p.id === 'p1')!.data.archived === true && tables.df_products.find(p => p.id === 'p2')!.data.archived === true && tables.df_products.find(p => p.id === 'p1')!.data.name === 'Vendu', 'le produit déjà vendu et celui d\'un bon d\'achat en cours sont ARCHIVÉS (rien d\'autre ne change)');
ok(ids('df_stock_moves') === 'm1,m4', 'les mouvements du produit supprimé partent avec lui ; ceux du produit archivé et des autres restent');
ok(tables.df_sales.length === 1 && tables.df_purchase_orders.length === 2, 'les ventes et les bons d\'achat ne sont jamais touchés');
const u = (id: string) => tables.df_users.find(x => x.id === id)!.data;
ok(u('u1').sell_space === 'main' && u('u3').sell_space === 'main' && u('u2').sell_space === 'main' && !u('u2').space_request && !u('u3').space_request && u('a1').role === 'admin', 'les vendeurs de ce stockage passent sur un autre (jamais « sans limite ») ; une demande vers ce stockage est effacée');
ok(space() === 'main' && tables.df_settings[0].data.company === 'X', 'le stockage quitte la liste ; les autres réglages ne bougent pas');
ok(log.lastIndexOf('upsert:df_settings') > log.lastIndexOf('delete:df_products') && log.lastIndexOf('upsert:df_settings') === log.length - 1, 'le stockage est retiré EN DERNIER (si une étape échoue avant, il est encore là)');
ok(audits.length === 1 && audits[0].action === 'space_delete' && audits[0].target.id === 's2' && /1 produit\(s\) supprimé\(s\), 2 archivé\(s\)/.test(audits[0].detail) && /n° 42/.test(audits[0].detail), 'une ligne dans le journal : qui, quel stockage, combien de produits, numéro de la sauvegarde');
ok(JSON.stringify(r.body).indexOf('secret') < 0, 'le mot de passe n\'est jamais renvoyé');

// ---- erreur au milieu ----
fresh(); failOn = 'delete:df_products'; r = await run(body());
ok(r.code === 500 && r.body.code === 'partial' && r.body.backup_id === 42 && /n° 42/.test(r.body.error) && space() === 'main,s2' && audits.length === 0, 'erreur au milieu : message clair avec le numéro de la sauvegarde ; le stockage est encore dans la liste (on peut recommencer) ; pas de ligne de journal');
fresh(); failOn = 'upsert:df_settings'; r = await run(body());
ok(r.code === 500 && r.body.code === 'partial' && space() === 'main,s2', 'erreur à la dernière étape : même arrêt propre');

// ---- le premier stockage « main » ----
fresh(); r = await run(body({ space_id: 'main', name: 'boutique' }));
ok(r.code === 200 && space() === 's2' && !ids('df_products').split(',').includes('p6') && !ids('df_products').split(',').includes('p4') && u('u2').sell_space === 's2', 'le premier stockage se supprime aussi : les produits sans stockage comptent dedans ; les vendeurs passent sur le stockage restant');

// ---- même règle de nom que le site, route branchée, journal déclaré ----
const names: [string, string][] = [['Réserve', 'réserve'], [' Réserve  ', 'Réserve'], ['Re  serve', 'Re serve'], ['RÉSERVE', 'réserve'], ['Réserve', 'Reserve'], ['', ''], ['  ', ' '], ['a', 'A'], ['Dépôt 2', 'dépôt  2']];
ok(names.every(([a, b]) => typeof fn.stockSpaceDelete === 'function' && (spaceNameKey(a) === spaceNameKey(b)) === (sameSpaceName(a, b) || (spaceNameKey(a) === '' && spaceNameKey(b) === ''))), 'la règle du nom est la même sur le site et sur le serveur');
ok(src.includes('if (action === "stock-space-delete" && req.method === "POST") return await stockSpaceDelete(req, res, me);') && /\"space_delete\"\];/.test(src), 'la route est branchée en POST ; « space_delete » est déclaré dans le journal');
ok(!/"stock-space-delete"/.test(src.slice(src.indexOf('const SELLER_ROUTES'), src.indexOf('const SELLER_ROUTES') + 600)), 'la route n\'est PAS dans la liste des routes du Vendeur');

// ---- côté site : la méthode du magasin ----
const { db } = await import('../src/db/store');
let asent: any = null; let areply: any = { ok: true, status: 200, data: { ok: true, deleted: 3, archived: 2, backup_id: 7 } }; let refreshed = 0;
(db as any).api = async (path: string, init?: any) => { asent = { path, method: init?.method, body: init?.body ? JSON.parse(init.body) : null }; return areply; };
(db as any).refreshNow = async () => { refreshed++; return true; };
(db as any).currentUser = { id: 'a1', role: 'manager' };
const noAdmin = await db.deleteStockSpaceForced('s2', 'Réserve', 'secret');
ok(!noAdmin.ok && noAdmin.code === 'admin' && asent === null, 'site : un compte qui n\'est pas admin n\'envoie même pas la demande');
(db as any).currentUser = { id: 'a1', role: 'admin' };
const yes = await db.deleteStockSpaceForced('s2', 'Réserve', 'secret');
ok(asent.path === 'stock-space-delete' && asent.method === 'POST' && asent.body.space_id === 's2' && asent.body.name === 'Réserve' && asent.body.password === 'secret' && yes.ok && yes.deleted === 3 && yes.archived === 2 && yes.backupId === 7 && refreshed === 1, 'site : la demande part en POST avec le stockage, le nom et le mot de passe ; en cas de succès tout est relu');
areply = { ok: false, status: 401, data: { error: 'Mot de passe incorrect.', code: 'bad_password' } };
const bad = await db.deleteStockSpaceForced('s2', 'Réserve', 'faux');
ok(!bad.ok && bad.code === 'bad_password' && bad.error === 'Mot de passe incorrect.' && refreshed === 1, 'site : un refus donne son code et son message, rien n\'est relu ni cru');
areply = { ok: false, status: 429, data: { error: 'Réessaie dans 2 min.', code: 'locked', retry_after: 120 } };
ok((await db.deleteStockSpaceForced('s2', 'Réserve', 'x')).retryAfter === 120, 'site : le temps de blocage est repris');
areply = { ok: false, status: 500, data: { error: 'Arrêt.', code: 'partial', backup_id: 9, deleted: 1, archived: 0 } };
const part = await db.deleteStockSpaceForced('s2', 'Réserve', 'x');
ok(!part.ok && part.code === 'partial' && part.backupId === 9, 'site : en cas d\'arrêt au milieu, le numéro de la sauvegarde est repris');
console.log(`\n${n - fails}/${n} contrôles réussis`);
if (fails) process.exit(1);
