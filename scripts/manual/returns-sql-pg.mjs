// ESSAI MANUEL de la migration « retours avec raison, produit abîmé, limites du vendeur, échange » dans un VRAI Postgres (PGlite : Postgres en WebAssembly).
// Pas dans `check:all` : il faut PGlite. Lancer : npm run test:sql:returns   (installe PGlite sans l'ajouter au projet). Le contrôle toujours actif est `npm run check:returns-sql` (lecture du fichier).
// Joue les migrations dans l'ordre (ventes, remise, retours/échange), puis : retour du vendeur (ok, pas sa vente, sans raison, au-dessus du plafond, trop tard, doublon),
// produit abîmé (stock qui ne remonte pas + « Perte retour »), échange (ok, montant trop petit = RIEN d'écrit, doublon, rendu plus grand que le nouveau prix).
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const db = new PGlite();
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create table public.df_products (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
  create table public.df_stock_moves (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
  create table public.df_cash (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
  create table public.df_counters (k text primary key, v bigint not null default 0);
  create function public.df_next_counter(p_key text) returns bigint language plpgsql as $$ declare x bigint; begin insert into public.df_counters values (p_key, 1) on conflict (k) do update set v = df_counters.v + 1 returning v into x; return x; end $$;
  insert into public.df_products values ('p1', '{"id":"p1","name":"Riz","unit":"kg","sell_price_ar":1000,"buy_price_ar":600}'::jsonb, now()), ('p2', '{"id":"p2","name":"Huile","unit":"litre","sell_price_ar":3000,"buy_price_ar":2000}'::jsonb, now());
  insert into public.df_stock_moves values ('i1', '{"id":"i1","product_id":"p1","type":"in","qty":50,"date":"2026-12-08","note":"Stock de départ"}'::jsonb, now()), ('i2', '{"id":"i2","product_id":"p2","type":"in","qty":50,"date":"2026-12-08","note":"Stock de départ"}'::jsonb, now());`);
for (const f of ['20261129_create_df_sales.sql', '20261207_sale_discount.sql', '20261208_returns_reason_exchange.sql', '20261209_sale_cost.sql', '20261210_sale_line_prices.sql', '20261211_price_up.sql']) {
  let e = null; try { await db.exec(fs.readFileSync('supabase/migrations/' + f, 'utf8')); } catch (x) { e = x; }
  ok(e === null, 'migration ' + f + ' s\'exécute' + (e ? ' : ' + e.message : ''));
}
let e2 = null; try { await db.exec(fs.readFileSync('supabase/migrations/20261208_returns_reason_exchange.sql', 'utf8')); } catch (x) { e2 = x; }
ok(e2 === null, 'la migration peut être lancée une 2e fois' + (e2 ? ' : ' + e2.message : ''));
let e3 = null; try { await db.exec(fs.readFileSync('supabase/migrations/20261210_sale_line_prices.sql', 'utf8')); await db.exec(fs.readFileSync('supabase/migrations/20261210_sale_line_prices.sql', 'utf8')); } catch (x) { e3 = x; }
ok(e3 === null, 'la migration des prix par article peut être lancée deux fois' + (e3 ? ' : ' + e3.message : ''));
let e4 = null; try { await db.exec(fs.readFileSync('supabase/migrations/20261211_price_up.sql', 'utf8')); await db.exec(fs.readFileSync('supabase/migrations/20261211_price_up.sql', 'utf8')); } catch (x) { e4 = x; }
ok(e4 === null, 'la migration « prix plus haut » peut être lancée deux fois' + (e4 ? ' : ' + e4.message : ''));

const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const call = async (sql, args) => { try { return { ok: true, r: (await db.query(sql, args)).rows[0].r }; } catch (e) { return { ok: false, err: String(e.message).trim() }; } };
const counts = async () => JSON.stringify([(await q('select count(*)::int c from public.df_stock_moves'))[0].c, (await q('select count(*)::int c from public.df_cash'))[0].c, (await q('select count(*)::int c from public.df_sales'))[0].c]);
const stock = async (p) => Number((await q(`select coalesce(sum(case when data->>'type'='in' then (data->>'qty')::numeric else -(data->>'qty')::numeric end),0) s from public.df_stock_moves where data->>'product_id'=$1`, [p]))[0].s);
const D = '2026-12-08';
const sale = (id, by, lines, received) => call(`select public.df_make_sale($1, $2, $3::jsonb, $4, $5, false, 0, null) as r`, [id, D, JSON.stringify(lines), received, by]);
const ret = (rid, sid, picks, by, extra = {}) => call(`select public.df_return_sale($1, $2, 'return', $3::jsonb, $4, $5, $6, $7, $8, $9, $10) as r`, [rid, sid, JSON.stringify(picks), D, by, extra.reason ?? '', extra.restock ?? true, extra.onlyBy ?? null, extra.max ?? null, extra.hours ?? null]);
const exch = (eid, sid, picks, nid, lines, paid, by, extra = {}) => call(`select public.df_exchange_sale($1, $2, $3::jsonb, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, false) as r`, [eid, sid, JSON.stringify(picks), nid, JSON.stringify(lines), paid, D, by, extra.reason ?? '', extra.restock ?? true, extra.onlyBy ?? null, extra.max ?? null, extra.hours ?? null]);

const s1 = await sale('S1', 'seller1', [{ product_id: 'p1', qty: 3 }], 3000);
ok(s1.ok && s1.r.sale.total === 3000, 'vente de départ S1 : 3 × 1000 = 3000');
// ---- coût du jour (20261209) : sur la sortie de stock, JAMAIS dans la vente du vendeur ----
ok(s1.r.moves[0].cost_ar === 600, 'la sortie de stock garde le coût du jour : 600');
ok(s1.r.sale.lines.every(l => !('cost' in l)), 'la vente (vue du vendeur) ne montre aucun coût');
ok((await q(`select data->'lines'->0 as l from public.df_sales where id='S1'`))[0].l.cost === undefined, 'la ligne enregistrée dans df_sales n\'a pas de coût');
ok(Number((await q(`select data->>'cost_ar' c from public.df_stock_moves where id='S1-m1'`))[0].c) === 600, 'df_stock_moves : cost_ar = 600');
await db.query(`update public.df_products set data = jsonb_set(data, '{buy_price_ar}', '0') where id = 'p1'`);
const sNo = await sale('S-nocost', 'seller1', [{ product_id: 'p1', qty: 1 }], 1000);
ok(sNo.ok && sNo.r.moves[0].cost_ar === undefined, 'sans prix d\'achat : pas de cost_ar');
await db.query(`update public.df_products set data = jsonb_set(data, '{buy_price_ar}', '600') where id = 'p1'`);
await db.exec(`delete from public.df_stock_moves where id = 'S-nocost-m1'; delete from public.df_cash where id = 'S-nocost-c'; delete from public.df_sales where id = 'S-nocost'; update public.df_counters set v = v - 1 where k like 'sale:%'`);
// ---- retour du vendeur ----
const SELLER = { onlyBy: 'seller1', max: 20000, hours: 24 };
let b = await counts();
let r = await ret('R-other', 'S1', [{ product_id: 'p1', qty: 1 }], 'seller2', { ...SELLER, onlyBy: 'seller2', reason: 'Client change' });
ok(!r.ok && /not_yours/.test(r.err) && await counts() === b, 'un autre vendeur ne peut pas rendre cette vente (not_yours), rien n\'est écrit');
r = await ret('R-noreason', 'S1', [{ product_id: 'p1', qty: 1 }], 'seller1', { ...SELLER, reason: ' ' });
ok(!r.ok && /reason/.test(r.err) && await counts() === b, 'sans raison, le vendeur est refusé (reason)');
r = await ret('R-limit', 'S1', [{ product_id: 'p1', qty: 2 }], 'seller1', { ...SELLER, max: 1500, reason: 'Défaut' });
ok(!r.ok && /over_limit/.test(r.err) && await counts() === b, 'au-dessus du plafond : refusé (over_limit), RIEN n\'est écrit (ni stock ni argent)');
await db.query(`update public.df_sales set data = jsonb_set(data, '{created_at}', '"2020-01-01T00:00:00Z"') where id = 'S1'`);
r = await ret('R-old', 'S1', [{ product_id: 'p1', qty: 1 }], 'seller1', { ...SELLER, reason: 'Défaut' });
ok(!r.ok && /too_old/.test(r.err) && await counts() === b, 'trop tard après la vente : refusé (too_old)');
r = await ret('R-adm-old', 'S1', [{ product_id: 'p1', qty: 1 }], 'boss', { reason: '' }); // le responsable : aucune limite
ok(r.ok && r.r.cash.amount_ar === 1000, 'le responsable n\'a ni plafond, ni durée, ni raison obligatoire');
await db.query(`update public.df_sales set data = jsonb_set(data, '{created_at}', to_jsonb(to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))) where id = 'S1'`);
r = await ret('R-ok', 'S1', [{ product_id: 'p1', qty: 1 }], 'seller1', { ...SELLER, reason: 'Le client change de produit' });
ok(r.ok && r.r.cash.amount_ar === 1000 && r.r.sale.returns.at(-1).reason === 'Le client change de produit' && r.r.sale.returns.at(-1).restock === true, 'retour du vendeur accepté : 1000 Ar rendus, raison gardée');
const st0 = await stock('p1');
ok(st0 === 50 - 3 + 1 + 1, 'le stock remonte quand le produit est remis en stock (47 + 2 retours = 49)');
r = await ret('R-ok', 'S1', [{ product_id: 'p1', qty: 1 }], 'seller1', { ...SELLER, reason: 'Le client change de produit' });
ok(r.ok && r.r.duplicate === true && await stock('p1') === st0, 'même retour renvoyé après une coupure : une seule fois (duplicate)');
// ---- produit abîmé ----
const s2 = await sale('S2', 'seller1', [{ product_id: 'p2', qty: 2 }], 6000);
const stP2 = await stock('p2');
r = await ret('R-bad', 'S2', [{ product_id: 'p2', qty: 1 }], 'seller1', { ...SELLER, reason: 'Défaut', restock: false });
const lossMove = (await q(`select data from public.df_stock_moves where id = 'R-bad-l1'`))[0]?.data;
ok(r.ok && await stock('p2') === stP2 && lossMove && lossMove.type === 'out' && /^Perte retour V-\d{8}-\d{3} · Défaut$/.test(lossMove.note), 'produit abîmé : le stock ne remonte pas ; une sortie « Perte retour V-… · Défaut » est écrite (elle compte comme perte)');
ok(r.ok && r.r.cash.amount_ar === 3000, 'produit abîmé : le client est quand même remboursé (3000 Ar)');
// ---- échange ----
const s3 = await sale('S3', 'seller1', [{ product_id: 'p1', qty: 2 }], 2000);
let sp1 = await stock('p1'), sp2 = await stock('p2'); b = await counts();
let x = await exch('E-short', 'S3', [{ product_id: 'p1', qty: 1 }], 'N-short', [{ product_id: 'p2', qty: 1 }], 1500, 'seller1', { ...SELLER, reason: 'Change' });
ok(!x.ok && /short/.test(x.err) && await counts() === b && await stock('p1') === sp1 && await stock('p2') === sp2, 'échange avec un montant payé trop petit : refusé (short) et RIEN n\'est écrit (le retour est annulé aussi)');
x = await exch('E-1', 'S3', [{ product_id: 'p1', qty: 1 }], 'N-1', [{ product_id: 'p2', qty: 1 }], 2000, 'seller1', { ...SELLER, reason: 'Change' });
ok(x.ok && x.r.refund === 1000 && x.r.sale.total === 3000 && x.r.sale.received === 3000 && x.r.sale.change === 0, 'échange : rendu 1000, nouveau produit 3000, le client paie 2000');
ok(await stock('p1') === sp1 + 1 && await stock('p2') === sp2 - 1, 'échange : l\'ancien produit remonte, le nouveau sort');
ok(x.ok && x.r.cash.length === 2 && x.r.cash[0].kind === 'out' && x.r.cash[1].kind === 'in' && x.r.cash[0].amount_ar - x.r.cash[1].amount_ar === -2000, 'échange : l\'argent est écrit en deux lignes (rendu 1000, encaissé 3000) : net +2000 dans la caisse');
b = await counts();
x = await exch('E-1', 'S3', [{ product_id: 'p1', qty: 1 }], 'N-1', [{ product_id: 'p2', qty: 1 }], 2000, 'seller1', { ...SELLER, reason: 'Change' });
ok(x.ok && x.r.duplicate === true && x.r.sale && x.r.sale.id === 'N-1' && await counts() === b, 'même échange renvoyé après une coupure : une seule fois, la nouvelle vente est retrouvée');
x = await exch('E-2', 'S2', [{ product_id: 'p2', qty: 1 }], 'N-2', [{ product_id: 'p1', qty: 1 }], 0, 'seller1', { ...SELLER, reason: 'Change' });
ok(x.ok && x.r.refund === 3000 && x.r.sale.total === 1000 && x.r.sale.change === 2000, 'échange vers un produit moins cher : rien à payer, le client reprend 2000 de monnaie');
x = await exch('E-3', 'S3', [{ product_id: 'p1', qty: 1 }], 'N-3', [{ product_id: 'p2', qty: 1 }], 2000, 'seller2', { ...SELLER, onlyBy: 'seller2', reason: 'Change' });
ok(!x.ok && /not_yours/.test(x.err), 'échange : un autre vendeur ne peut pas rendre cette vente');
// ---- prix payé article par article (20261210) ----
const saleP = (id, lines, received, disc = 0, pct = 20, up = null) => call(`select public.df_make_sale($1, $2, $3::jsonb, $4, 'seller1', false, $5, $6, $7) as r`, [id, D, JSON.stringify(lines), received, disc, pct, up]);
b = await counts();
let lp = await saleP('LP-off', [{ product_id: 'p1', qty: 2, paid: 800 }], 1600, 0, null);
ok(!lp.ok && /discount_off/.test(lp.err) && await counts() === b, 'prix par article sans le réglage « Remises » : refusé (discount_off), rien n\'est écrit');
lp = await saleP('LP-hi', [{ product_id: 'p1', qty: 1, paid: 1200 }], 1200);
ok(!lp.ok && /bad_paid/.test(lp.err) && await counts() === b, 'prix payé plus haut que le catalogue : refusé (bad_paid)');
lp = await saleP('LP-0', [{ product_id: 'p1', qty: 1, paid: 0 }], 1000);
ok(!lp.ok && /bad_paid/.test(lp.err) && await counts() === b, 'prix payé à 0 : refusé (bad_paid)');
lp = await saleP('LP-dec', [{ product_id: 'p1', qty: 1, paid: 800.5 }], 1000);
ok(!lp.ok && /bad_paid/.test(lp.err) && await counts() === b, 'prix payé avec virgule : refusé (bad_paid)');
lp = await saleP('LP-both', [{ product_id: 'p1', qty: 1, paid: 900 }], 1000, 100);
ok(!lp.ok && /bad_discount/.test(lp.err) && await counts() === b, 'prix par article + remise globale en même temps : refusé (bad_discount)');
lp = await saleP('LP-cap', [{ product_id: 'p1', qty: 1, paid: 500 }], 1000, 0, 20);
ok(!lp.ok && /discount_cap/.test(lp.err) && await counts() === b, 'baisse au-dessus du plafond (50 % > 20 %) : refusé (discount_cap)');
lp = await saleP('LP-1', [{ product_id: 'p1', qty: 2, paid: 800 }, { product_id: 'p2', qty: 1 }], 4600);
ok(lp.ok && lp.r.sale.gross === 5000 && lp.r.sale.total === 4600 && lp.r.sale.discount === 400, 'vente à prix par article : catalogue 5000, payé 4600, remise 400');
ok(lp.ok && lp.r.sale.lines.find(l => l.product_id === 'p1').paid === 800 && lp.r.sale.lines.find(l => l.product_id === 'p2').paid === 3000, 'chaque ligne garde son prix payé (800 ; 3000 pour le produit non baissé)');
ok(lp.ok && lp.r.moves.find(m => m.product_id === 'p1').note.endsWith('prix 1000 · payé 800 · remise 400') && lp.r.moves.find(m => m.product_id === 'p2').note.endsWith('prix 3000 · payé 3000 · remise 400'), 'les notes disent « prix · payé · remise »');
ok(lp.ok && lp.r.cash.amount_ar === 4600, 'l\'argent encaissé = 4600');
ok(lp.ok && lp.r.sale.lines.every(l => !('cost' in l)), 'toujours aucun coût dans la vente du vendeur');
r = await ret('LP-R1', 'LP-1', [{ product_id: 'p1', qty: 1 }], 'boss', {});
ok(r.ok && r.r.cash.amount_ar === 800, 'retour d\'une pièce à prix par article : rendu EXACT 800 (pas 920 au prorata)');
r = await ret('LP-R2', 'LP-1', [{ product_id: 'p2', qty: 1 }], 'boss', {});
ok(r.ok && r.r.cash.amount_ar === 3000, 'retour du produit non baissé : 3000');
r = await call(`select public.df_return_sale('LP-C', 'LP-1', 'cancel', '[]'::jsonb, $1, 'boss') as r`, [D]);
ok(r.ok && r.r.cash.amount_ar === 800 && r.r.sale.state === 'cancelled', 'annulation du reste : 800, le total rendu fait exactement les 4600 payés');
// vente sans prix par article : comportement d'avant (prorata sur la remise globale)
lp = await saleP('LP-old', [{ product_id: 'p1', qty: 2 }, { product_id: 'p2', qty: 1 }], 4000, 1000);
ok(lp.ok && lp.r.sale.discount === 1000 && !('paid' in lp.r.sale.lines[0]), 'remise globale seule : comme avant, aucune ligne « paid »');
r = await ret('LP-OR', 'LP-old', [{ product_id: 'p2', qty: 1 }], 'boss', {});
ok(r.ok && r.r.cash.amount_ar === 2400, 'retour d\'une vente à remise globale : toujours au prorata (3000 × 4000 / 5000 = 2400)');
// ---- prix plus haut que le prix normal (20261211) ----
b = await counts();
lp = await saleP('UP-off', [{ product_id: 'p1', qty: 1, paid: 1200 }], 1200);
ok(!lp.ok && /bad_paid/.test(lp.err) && await counts() === b, 'prix plus haut, réglage éteint : refusé (bad_paid), rien n\'est écrit');
lp = await saleP('UP-big', [{ product_id: 'p1', qty: 1, paid: 1600 }], 1600, 0, 20, 50);
ok(!lp.ok && /bad_paid/.test(lp.err) && await counts() === b, 'prix au-dessus de la hausse maximale (1600 > 1500 pour 50 %) : refusé');
lp = await saleP('UP-1', [{ product_id: 'p1', qty: 1, paid: 1400 }], 1400, 0, null, 50);
ok(lp.ok && lp.r.sale.total === 1400 && lp.r.sale.gross === 1000 && lp.r.sale.discount === 0 && lp.r.sale.surcharge === 400, 'vendu 1400 au lieu de 1000 : total 1400, catalogue 1000, hausse 400, aucune remise');
ok(lp.ok && lp.r.cash.amount_ar === 1400 && lp.r.moves[0].note.endsWith('prix 1000 · payé 1400'), 'la caisse reçoit 1400 ; la note dit « prix 1000 · payé 1400 »');
r = await ret('UP-R1', 'UP-1', [{ product_id: 'p1', qty: 1 }], 'boss', {});
ok(r.ok && r.r.cash.amount_ar === 1400, 'retour : on rend 1400, le prix payé');
lp = await saleP('UP-mix', [{ product_id: 'p1', qty: 1, paid: 1500 }, { product_id: 'p2', qty: 1, paid: 2500 }], 4000, 0, 20, 50);
ok(lp.ok && lp.r.sale.gross === 4000 && lp.r.sale.total === 4000 && lp.r.sale.discount === 500 && lp.r.sale.surcharge === 500, 'une ligne monte (+500), une baisse (−500) : total 4000, remise 500, hausse 500');
lp = await saleP('UP-mix2', [{ product_id: 'p1', qty: 1, paid: 1500 }, { product_id: 'p2', qty: 1, paid: 2500 }], 4000, 0, null, 50);
ok(!lp.ok && /discount_off/.test(lp.err), 'une baisse sans le réglage « Remises » : refusée même si la hausse est permise');
lp = await saleP('FREE-1', [{ product_id: 'p1', qty: 1, paid: 1 }], 1, 0, 20);
ok(!lp.ok && /discount_cap/.test(lp.err), 'plafond 20 % : un produit à 1000 vendu 1 Ar est refusé');
lp = await saleP('FREE-2', [{ product_id: 'p1', qty: 1, paid: 1 }], 1, 0, 100);
ok(lp.ok && lp.r.sale.total === 1 && lp.r.sale.discount === 999, '« sans limite » (100) : vendu 1 Ar au lieu de 1000, la remise est 999');
lp = await saleP('FREE-3', [{ product_id: 'p1', qty: 1, paid: 0 }], 0, 0, 100);
ok(!lp.ok && /bad_paid/.test(lp.err), 'même sans limite : 0 Ar est refusé (au moins 1 Ar)');
lp = await saleP('UP-short', [{ product_id: 'p1', qty: 1, paid: 1400 }], 1000, 0, null, 50);
ok(!lp.ok && /short/.test(lp.err), 'montant reçu plus petit que le total avec hausse : refusé (short)');
// ---- droits ----
const g = (await q(`select has_function_privilege('anon', 'public.df_exchange_sale(text,text,jsonb,text,jsonb,numeric,text,text,text,boolean,text,numeric,numeric,boolean)', 'execute') a, has_function_privilege('authenticated', 'public.df_return_sale(text,text,text,jsonb,text,text,text,boolean,text,numeric,numeric)', 'execute') b`))[0];
ok(g.a === false && g.b === false, 'le navigateur (anon, authenticated) ne peut appeler ni le retour ni l\'échange');
console.log(fails ? `\n${fails} échec(s) sur ${n}` : `\nTout est bon (${n}/${n}).`);
process.exit(fails ? 1 : 0);
