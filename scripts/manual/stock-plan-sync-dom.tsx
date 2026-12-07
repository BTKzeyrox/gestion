// ESSAI MANUEL de B3 « de bout en bout » dans un DOM simulé (jsdom) : le VRAI hook du site (utils/useStockPlan.ts), les VRAIES méthodes du store (posSellerPlan, posSellerPlanSave), le VRAI code des routes de df-api
// et le VRAI SQL de la migration dans un vrai Postgres (PGlite). Seul le réseau est simulé (on peut le couper, le ralentir). Un « autre appareil » enregistre directement par les routes.
// Joue : migration du plan déjà fait sur l'appareil, enregistrement avec délai, rafale = un seul envoi, plan d'un autre appareil, conflit (rien d'écrasé), coupure de réseau puis retour, changement pendant un envoi, refus du serveur, changement de stockage, stockage inconnu.
// Pas dans `check:all` : il faut jsdom et PGlite (pas des dépendances du projet). Lancer : npm run test:dom:stock-plan-sync   (les installe sans les ajouter au projet).
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';
import { db } from '../../src/db/store';
import { useStockPlan, type StockPlanApi } from '../../src/utils/useStockPlan';
import * as P from '../../src/utils/stockPlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const waitFor = async (cond: () => boolean | Promise<boolean>, ms = 4000): Promise<boolean> => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await cond()) return true; await act(async () => { await sleep(25); }); } return false; };

// ---------- vrai Postgres + vraie migration ----------
const pg = new PGlite();
await pg.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`);
await pg.exec(fs.readFileSync('supabase/migrations/20261207_create_df_stock_plans.sql', 'utf8'));
const pgRow = async (id: string) => (await pg.query('select id, data, version, updated_by from public.df_stock_plans where id = $1', [id])).rows[0] as any;
let saveSql = 0;
const productStorages = ['main', 'sous-sol'];
const sb = {
  rpc: async (fn: string, a: any) => {
    try {
      if (fn === 'df_get_stock_plan') return { data: (await pg.query('select public.df_get_stock_plan($1) as r', [a.p_storage_id])).rows[0].r, error: null };
      saveSql++;
      return { data: (await pg.query('select public.df_save_stock_plan($1, $2::jsonb, $3, $4) as r', [a.p_storage_id, JSON.stringify(a.p_plan), a.p_base_version, a.p_by])).rows[0].r, error: null };
    } catch (e: any) { return { data: null, error: { message: e.message } }; }
  },
  from: (table: string) => { let w = ''; const c: any = { select: () => c, eq: (_k: string, v: string) => { w = v; return c; }, limit: async () => ({ data: table === 'df_products' && productStorages.includes(w) ? [{ id: 'p1' }] : [], error: null }) }; return c; },
};

// ---------- vrai code du serveur ----------
const src = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const grab = (a: string, b: string): string => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`bloc introuvable : ${a}`); return src.slice(i, j); };
const code = transformSync(`${grab('// ===== BEGIN POS', '// ===== END POS =====')}\n${grab('const posFail = ', 'async function posDiscountRule')}\n${grab('// ===== BEGIN STOCKPLAN', '// ===== END STOCKPLAN =====')}\nreturn { posPlanRoute, posPlanSaveRoute };`, { loader: 'ts', target: 'es2022' }).code;
const server = new Function('sb', 'T', code)(sb, { products: 'df_products' });

// ---------- faux réseau : coupure, lenteur, qui est connecté ----------
const net = { off: false, delay: 0, me: { id: 's1', role: 'seller' } as any, calls: { get: 0, save: 0 } };
const call = async (path: string, init?: { method?: string; body?: string }) => {
  const url = new URL('http://x/' + path);
  const req = { query: Object.fromEntries(url.searchParams), body: init?.body ? JSON.parse(init.body) : undefined };
  const res: any = { code: 200, body: null, status(c: number) { this.code = c; return this; }, json(b: any) { this.body = JSON.parse(JSON.stringify(b)); return this; } };
  if (url.pathname === '/pos-plan') await server.posPlanRoute(req, res, net.me); else await server.posPlanSaveRoute(req, res, net.me);
  return { ok: res.code < 400, status: res.code, data: res.body };
};
(db as any).api = async (path: string, init?: any) => {
  if (net.off) return { ok: false, status: 0, data: { error: 'Réseau indisponible.' } };
  if (path.startsWith('pos-plan-save')) net.calls.save++; else net.calls.get++;
  if (net.delay) await sleep(net.delay);
  if (net.off) return { ok: false, status: 0, data: { error: 'Réseau indisponible.' } };
  return call(path, init);
};
const otherDevice = async (storage: string, plan: P.Plan, base: number) => (await call('pos-plan-save', { method: 'POST', body: JSON.stringify({ storage_id: storage, plan, base_version: base }) })).data;

// ---------- outils de plan ----------
let k = 0; const id: P.IdGen = p => `${p}${++k}`;
const withFloor = (p: P.Plan, name: string) => P.addFloor(p, name, id)!.plan;
const withCube = (p: P.Plan, label: string, shape: P.CubeShape = 'small') => P.addCube(p, p.floors[0].id, shape, label, P.COLORS[0], id)!.plan;
const labels = (p: P.Plan) => p.floors.flatMap(f => f.cubes.map(c => c.label)).join();
const canonJ = (v: any): any => (Array.isArray(v) ? v.map(canonJ) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonJ(v[k])])) : v); // jsonb range les clés dans son ordre : on compare le contenu
const entry = (space: string) => JSON.parse(localStorage.getItem('df_stock_plan') || '{}')[space];

// ---------- appareil ----------
let hook!: StockPlanApi; let setSpace: (s: string) => void = () => {}; let setActive: (a: boolean) => void = () => {};
const Probe: React.FC<{ space: string }> = ({ space: s0 }) => { const [space, sp] = useState(s0); const [active, ac] = useState(true); setSpace = sp; setActive = ac; hook = useStockPlan(space, active); return <div data-sync={hook.sync} />; };
const host = document.createElement('div'); document.body.appendChild(host);
const mount = async (space: string) => { const root = createRoot(host); await act(async () => { root.render(<Probe space={space} />); }); return root; };

// ---------- 1) Le plan déjà fait sur l'appareil (avant B3) part au serveur, UNE fois ----------
let legacy = withCube(withFloor(P.emptyPlan(), 'Étage 1'), 'A1', 'square'); legacy = P.assignProduct(legacy, legacy.floors[0].id, legacy.floors[0].cubes[0].id, 'p1');
localStorage.setItem('df_stock_plan', JSON.stringify({ main: legacy })); // ANCIEN format : le plan seul
let root = await mount('main');
ok(hook.plan.floors.length === 1 && hook.plan.floors[0].cubes[0].label === 'A1', 'à l\'ouverture : le plan de l\'appareil s\'affiche tout de suite (sans attendre le réseau)');
ok(await waitFor(() => hook.sync === 'saved' && !entry('main')?.dirty), 'le plan déjà fait est envoyé au serveur, puis l\'appareil est « à jour »');
let row = await pgRow('main');
ok(row && row.version === 1 && JSON.stringify(row.data).includes('A1') && row.updated_by === 's1' && saveSql === 1, `serveur : version 1, auteur « s1 » (le compte), UN seul enregistrement (${saveSql})`);
ok(entry('main').version === 1 && entry('main').dirty === false && Array.isArray(entry('main').plan.floors), 'copie de l\'appareil : nouveau format (plan, version 1, rien à envoyer)');

// ---------- 2) Un changement : écrit tout de suite sur l'appareil, envoyé après un court délai ----------
const g0 = net.calls.save;
await act(async () => { hook.setPlan(withCube(hook.plan, 'B1', 'wide')); });
ok(hook.sync === 'saving' && entry('main').dirty === true && labels(entry('main').plan).includes('B1') && net.calls.save === g0, 'changement : visible et gardé sur l\'appareil AU MOMENT MÊME, rien n\'est encore parti (délai de 0,7 s)');
ok(await waitFor(() => hook.sync === 'saved' && entry('main').dirty === false), 'puis envoyé au serveur');
row = await pgRow('main');
ok(row.version === 2 && JSON.stringify(row.data).includes('B1') && entry('main').version === 2, 'serveur : version 2 avec le changement');

// ---------- 3) Une rafale de changements = UN seul envoi ----------
const g1 = net.calls.save;
await act(async () => { let p = hook.plan; for (const l of ['C1', 'C2', 'C3']) { p = withCube(p, l); hook.setPlan(p); await sleep(40); } });
ok(await waitFor(() => hook.sync === 'saved' && entry('main').dirty === false), 'rafale de 3 changements rapides : tout est envoyé');
row = await pgRow('main');
ok(net.calls.save === g1 + 1 && row.version === 3 && labels(row.data).includes('C3'), `un seul envoi pour la rafale (${net.calls.save - g1}), serveur en version 3 avec le dernier état`);

// ---------- 4) Le plan d'un autre appareil ----------
const planB = withCube(JSON.parse(JSON.stringify(row.data)), 'D-autre');
const o = await otherDevice('main', planB, 3);
ok(o.ok && o.conflict === false && o.version === 4, 'un autre appareil enregistre (version 4)');
ok(!labels(hook.plan).includes('D-autre'), '(cet appareil ne le sait pas encore)');
await act(async () => { hook.retry(); });
ok(await waitFor(() => labels(hook.plan).includes('D-autre') && entry('main').version === 4), 'en actualisant : cet appareil reçoit le plan de l\'autre (version 4)');

// ---------- 5) Conflit : deux appareils changent en même temps, personne n\'écrase l\'autre ----------
const planC = withCube(JSON.parse(JSON.stringify((await pgRow('main')).data)), 'E-autre');
await otherDevice('main', planC, 4); // version 5, pendant que cet appareil croit être en version 4
await act(async () => { hook.setPlan(withFloor(hook.plan, 'Étage fantôme')); });
ok(await waitFor(() => hook.notice === 'conflict'), 'cet appareil enregistre depuis une version périmée : CONFLIT signalé');
row = await pgRow('main');
ok(!JSON.stringify(row.data).includes('fantôme') && row.version === 5 && JSON.stringify(row.data).includes('E-autre'), 'serveur : le travail de l\'autre appareil est INTACT (version 5), le changement périmé n\'est pas écrit');
ok(labels(hook.plan).includes('E-autre') && hook.plan.floors.length === 1 && entry('main').version === 5 && entry('main').dirty === false, 'cet appareil affiche maintenant le plan du serveur (version 5)');
await act(async () => { hook.dismissNotice(); });
ok(hook.notice === '', 'le message se ferme');

// ---------- 6) Coupure de réseau : rien n\'est perdu, tout repart au retour ----------
net.off = true;
await act(async () => { hook.setPlan(withCube(hook.plan, 'F-horsligne')); });
ok(await waitFor(() => hook.sync === 'offline', 3000), 'sans réseau : l\'état devient « hors ligne »');
ok(entry('main').dirty === true && labels(entry('main').plan).includes('F-horsligne') && labels(hook.plan).includes('F-horsligne'), 'le changement reste à l\'écran et sur l\'appareil (« à envoyer »)');
ok(!JSON.stringify((await pgRow('main')).data).includes('F-horsligne'), 'le serveur n\'a rien reçu (normal)');
net.off = false;
await act(async () => { window.dispatchEvent(new g.window.Event('online')); });
ok(await waitFor(() => hook.sync === 'saved' && entry('main').dirty === false, 5000), 'retour du réseau : le changement repart tout seul');
row = await pgRow('main');
ok(JSON.stringify(row.data).includes('F-horsligne') && row.version === 6 && JSON.stringify(row.data).includes('E-autre'), 'serveur : version 6 avec le changement fait hors ligne, et le travail de l\'autre toujours là');

// ---------- 7) Le vendeur change encore PENDANT un envoi ----------
net.delay = 450;
await act(async () => { hook.setPlan(withCube(hook.plan, 'G1')); });
await act(async () => { await sleep(900); }); // l'envoi de G1 est parti et n'a pas fini
await act(async () => { hook.setPlan(withCube(hook.plan, 'G2')); });
ok(await waitFor(() => hook.sync === 'saved' && entry('main').dirty === false && labels(entry('main').plan).includes('G2'), 8000), 'un changement fait pendant un envoi est renvoyé ensuite');
net.delay = 0;
row = await pgRow('main');
ok(labels(row.data).includes('G1') && labels(row.data).includes('G2') && hook.notice === '' && row.version === 8, `serveur : G1 et G2 sont là (version ${row.version}), aucun faux conflit`);
ok(JSON.stringify(canonJ(P.cleanPlan(row.data))) === JSON.stringify(canonJ(row.data)), 'le plan du serveur est propre (rien en chevauchement)');

// ---------- 8) Le serveur REFUSE (compte sans droit de vendre) : pas de boucle ----------
net.me = { id: 'e1', role: 'employee' };
const s0 = net.calls.save;
await act(async () => { hook.setPlan(withCube(hook.plan, 'H-refus')); });
ok(await waitFor(() => hook.sync === 'error' && hook.notice === 'rejected', 4000), 'refus du serveur (403) : « erreur » et message « refusé »');
await act(async () => { await sleep(1500); });
ok(net.calls.save === s0 + 1, `pas de nouvel essai en boucle (${net.calls.save - s0} envoi)`);
ok(labels(hook.plan).includes('H-refus') && entry('main').dirty === true && !JSON.stringify((await pgRow('main')).data).includes('H-refus'), 'le changement reste sur l\'appareil, rien n\'est écrit au serveur');
net.me = { id: 's1', role: 'seller' };
await act(async () => { hook.retry(); });
ok(await waitFor(() => hook.sync === 'saved' && entry('main').dirty === false), '« Réessayer » après correction : le changement part');
ok(JSON.stringify((await pgRow('main')).data).includes('H-refus'), 'serveur : le changement est enregistré');

// ---------- 9) Changer de stockage ----------
await act(async () => { setSpace('sous-sol'); });
ok(await waitFor(() => hook.sync === 'saved') && hook.plan.floors.length === 0, 'autre stockage : son propre plan (vide au départ), pas celui de « main »');
await act(async () => { hook.setPlan(withCube(withFloor(hook.plan, 'Cave'), 'S1')); });
ok(await waitFor(() => hook.sync === 'saved' && entry('sous-sol')?.dirty === false), 'plan du 2e stockage enregistré');
row = await pgRow('sous-sol');
ok(row && row.version === 1 && JSON.stringify(row.data).includes('S1') && JSON.stringify((await pgRow('main')).data).includes('H-refus'), 'serveur : une ligne par stockage, chacune avec sa version');
await act(async () => { setSpace('main'); });
ok(await waitFor(() => hook.sync === 'saved') && labels(hook.plan).includes('H-refus') && !labels(hook.plan).includes('S1'), 'retour sur « main » : son plan est là, sans celui de l\'autre');

// ---------- 10) Stockage inconnu : un vendeur ne crée pas de lignes au hasard ----------
await act(async () => { setSpace('inconnu'); });
await waitFor(() => hook.sync === 'saved');
await act(async () => { hook.setPlan(withFloor(hook.plan, 'X')); });
ok(await waitFor(() => hook.sync === 'error' && hook.notice === 'rejected', 4000) && !(await pgRow('inconnu')), 'stockage inconnu : refusé (404), aucune ligne créée dans la base');
await act(async () => { setSpace('main'); });
await waitFor(() => hook.sync === 'saved');

// ---------- 11) Un plan « seulement sur l\'appareil » face à un plan partagé déjà là ----------
await act(async () => { root.unmount(); });
const serverNow = await pgRow('sous-sol');
const all = JSON.parse(localStorage.getItem('df_stock_plan')!);
all['sous-sol'] = { plan: withCube(withFloor(P.emptyPlan(), 'Ancien'), 'ANCIEN'), version: 0, dirty: true }; // copie ancienne, jamais envoyée
localStorage.setItem('df_stock_plan', JSON.stringify(all));
root = await mount('sous-sol');
ok(await waitFor(() => hook.notice === 'lost' && labels(hook.plan).includes('S1')), 'appareil avec un vieux plan jamais envoyé, alors qu\'un plan partagé existe : le plan partagé gagne, et on le dit');
ok((await pgRow('sous-sol')).version === serverNow.version && !JSON.stringify((await pgRow('sous-sol')).data).includes('ANCIEN'), 'serveur : le plan partagé n\'est pas écrasé par le vieux plan');
await act(async () => { root.unmount(); });

// ---------- 12) Fin ----------
const rows = (await pg.query('select id, data, version from public.df_stock_plans order by id')).rows as any[];
ok(rows.length === 2 && rows.every(r => JSON.stringify(canonJ(P.cleanPlan(r.data))) === JSON.stringify(canonJ(r.data))), `à la fin : ${rows.length} plans en base (main, sous-sol), tous propres`);
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
