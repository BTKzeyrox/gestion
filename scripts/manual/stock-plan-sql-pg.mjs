// ESSAI MANUEL de la migration SQL du plan du stock dans un VRAI Postgres (PGlite : Postgres en WebAssembly, rien à installer sur le système).
// Pas dans `check:all` : il faut PGlite, qui n'est pas une dépendance du projet. Lancer : npm run test:sql:stock-plan   (installe PGlite sans l'ajouter au projet).
// Joue : migration (deux fois), lecture, premier enregistrement, versions, conflit, refus (structure, taille, limites), droits (anon / authenticated refusés), sauvegarde et restauration au format de df_take_backup / df_restore_backup, tables voisines intactes.
// Le contrôle toujours actif est `npm run check:stock-plan-sql` (lecture du fichier).
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const sql = fs.readFileSync('supabase/migrations/20261207_create_df_stock_plans.sql', 'utf8');
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v;
const J = v => JSON.stringify(sortKeys(v)); // jsonb range les clés dans son ordre : on compare le CONTENU, pas l'ordre des clés
const db = new PGlite();
// Ce que Supabase a déjà : les trois rôles, et des tables voisines (on vérifie qu'elles ne bougent pas)
// Comme Supabase : tout nouveau tableau ou fonction du schéma public est OUVERT par défaut à anon, authenticated et service_role (c'est pour cela que la migration retire ces droits)
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create table public.df_products (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
  create table public.df_sales (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
  insert into public.df_products values ('p1', '{"name":"Riz","sell_price_ar":3000}'::jsonb, now());
  insert into public.df_sales values ('s1', '{"no":"V-1"}'::jsonb, now());`);
const before = JSON.stringify([(await db.query('select * from public.df_products')).rows, (await db.query('select * from public.df_sales')).rows]);

let e1 = null; try { await db.exec(sql); } catch (e) { e1 = e; }
ok(e1 === null, 'la migration s\'exécute sans erreur' + (e1 ? ' : ' + e1.message : ''));
let e2 = null; try { await db.exec(sql); } catch (e) { e2 = e; }
ok(e2 === null, 'la migration peut être lancée une 2e fois sans erreur ni dégât' + (e2 ? ' : ' + e2.message : ''));
ok(JSON.stringify([(await db.query('select * from public.df_products')).rows, (await db.query('select * from public.df_sales')).rows]) === before, 'produits et ventes existants : strictement intacts');

const call = async (fn, ...args) => { try { const r = await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(', ')}) as r`, args); return { ok: true, r: r.rows[0].r }; } catch (e) { return { ok: false, err: e.message }; } };
const get = (id) => call('df_get_stock_plan', id);
const save = (id, plan, base, by = 'u1') => call('df_save_stock_plan', id, typeof plan === 'string' ? plan : JSON.stringify(plan), base, by).then(x => x);
// pg attend du jsonb : on passe le texte avec un cast
const saveJ = async (id, plan, base, by = 'u1') => { try { const r = await db.query('select public.df_save_stock_plan($1, $2::jsonb, $3, $4) as r', [id, typeof plan === 'string' ? plan : JSON.stringify(plan), base, by]); return { ok: true, r: r.rows[0].r }; } catch (e) { return { ok: false, err: e.message }; } };
const cube = (i, products = []) => ({ id: 'c' + i, label: 'A' + i, x: 0, y: 0, w: 1, h: 1, shape: 'small', color: '#0ea5e9', products });
const planWith = (nFloors, nCubes = 1) => ({ floors: Array.from({ length: nFloors }, (_, f) => ({ id: 'f' + f, name: 'Étage ' + (f + 1), cubes: Array.from({ length: nCubes }, (_, c) => cube(c)) })) });

// ---------- lire ----------
let r = await get('main');
ok(r.ok && r.r.version === 0 && Array.isArray(r.r.plan.floors) && r.r.plan.floors.length === 0, 'stockage sans plan : version 0, plan vide (rien n\'est créé en lisant)');
ok((await db.query('select count(*)::int as n from public.df_stock_plans')).rows[0].n === 0, 'lire n\'écrit rien');

// ---------- premier enregistrement ----------
const p1 = planWith(1, 2); p1.floors[0].cubes[0].products = ['p1'];
r = await saveJ('main', p1, 0, 'user-1');
ok(r.ok && r.r.conflict === false && r.r.version === 1 && J(r.r.plan) === J(p1), 'premier enregistrement (partant de 0) : accepté, version 1');
r = await get('main');
ok(r.r.version === 1 && J(r.r.plan) === J(p1), 'relu : même plan, version 1');
const row = (await db.query("select * from public.df_stock_plans where id = 'main'")).rows[0];
ok(row.updated_by === 'user-1' && row.version === 1 && row.updated_at instanceof Date, 'auteur et date notés');

// ---------- versions et conflit ----------
const p2 = planWith(2, 1);
r = await saveJ('main', p2, 1, 'user-2');
ok(r.ok && r.r.conflict === false && r.r.version === 2, 'enregistrer en partant de la version 1 : accepté, version 2');
const stale = planWith(3, 1);
r = await saveJ('main', stale, 1, 'user-3');
ok(r.ok && r.r.conflict === true && r.r.version === 2 && J(r.r.plan) === J(p2), 'enregistrer en partant d\'une version PÉRIMÉE : conflit, on reçoit le plan actuel (version 2)');
r = await get('main');
ok(r.r.version === 2 && J(r.r.plan) === J(p2), 'après le conflit : RIEN n\'a été écrit (le travail de l\'autre n\'est pas écrasé)');
r = await saveJ('main', stale, 0, 'user-3');
ok(r.ok && r.r.conflict === true && r.r.version === 2, 'partir de 0 alors qu\'un plan existe : conflit aussi');
r = await saveJ('main', stale, 99, 'user-3');
ok(r.ok && r.r.conflict === true && r.r.version === 2, 'version « du futur » : conflit, rien d\'écrit');
r = await saveJ('main', p2, 2, 'x'.repeat(200));
ok(r.ok && r.r.version === 3 && (await db.query("select updated_by from public.df_stock_plans where id = 'main'")).rows[0].updated_by.length === 80, 'auteur coupé à 80 lettres');
r = await saveJ('autre', p1, 0);
ok(r.ok && r.r.version === 1 && (await get('main')).r.version === 3 && (await get('autre')).r.version === 1, 'un autre stockage a son propre plan et sa propre version');
r = await saveJ('vide', { floors: [] }, 0);
ok(r.ok && r.r.version === 1 && (await get('vide')).r.plan.floors.length === 0, 'un plan vide (tous les étages supprimés) s\'enregistre aussi');

// ---------- refus ----------
const bad = async (m, f, code) => { const x = await f(); ok(!x.ok && x.err.includes(code), `${m} → ${code}` + (x.ok ? ' (accepté à tort !)' : x.err.includes(code) ? '' : ` (obtenu : ${x.err})`)); };
for (const id of ['', 'a/b', 'a b', "a'b", 'x'.repeat(81), '../x', 'é']) await bad(`identifiant de stockage « ${id.slice(0, 12)} »`, () => saveJ(id, p1, 0), 'bad_storage');
await bad('identifiant vide à la lecture', () => get(''), 'bad_storage');
await bad('identifiant nul', () => saveJ(null, p1, 0), 'bad_storage');
await bad('plan nul', () => saveJ('main', 'null', 3), 'bad_plan');
await bad('plan = tableau', () => saveJ('main', '[]', 3), 'bad_plan');
await bad('plan = texte', () => saveJ('main', '"x"', 3), 'bad_plan');
await bad('plan sans « floors »', () => saveJ('main', '{}', 3), 'bad_plan');
await bad('« floors » pas un tableau', () => saveJ('main', '{"floors": 5}', 3), 'bad_plan');
await bad('un étage qui n\'est pas un objet', () => saveJ('main', '{"floors": [5]}', 3), 'bad_plan');
await bad('un étage sans « cubes »', () => saveJ('main', '{"floors": [{"id":"f","name":"x"}]}', 3), 'bad_plan');
await bad('« cubes » pas un tableau', () => saveJ('main', '{"floors": [{"id":"f","cubes":{}}]}', 3), 'bad_plan');
await bad('13 étages', () => saveJ('main', planWith(13, 0), 3), 'too_many_floors');
await bad('61 cubes dans un étage', () => saveJ('main', planWith(1, 61), 3), 'too_many_cubes');
const big = planWith(1, 1); big.floors[0].cubes[0].products = Array.from({ length: 30000 }, (_, i) => 'produit-' + i);
await bad('plan de plus de 300 000 caractères', () => saveJ('main', big, 3), 'plan_too_big');
await bad('version négative', () => saveJ('main', p1, -1), 'bad_version');
await bad('version nulle', () => call('df_save_stock_plan', 'main', '{"floors":[]}', null, 'u'), 'bad_version');
await bad('version énorme', () => saveJ('main', p1, 2000000000), 'bad_version');
r = await get('main');
ok(r.r.version === 3 && J(r.r.plan) === J(p2), 'après tous ces refus : le plan enregistré n\'a pas bougé (version 3)');
const max = planWith(12, 60);
r = await saveJ('limites', max, 0);
ok(r.ok && r.r.version === 1 && (await get('limites')).r.plan.floors.length === 12, 'à la limite exacte : 12 étages × 60 cubes acceptés');

// ---------- contraintes de la table ----------
let cerr = ''; try { await db.query("insert into public.df_stock_plans (id) values ('a/b')"); } catch (e) { cerr = e.message; }
ok(cerr !== '', 'la table elle-même refuse un identifiant interdit');
cerr = ''; try { await db.query("insert into public.df_stock_plans (id, data) values ('z', '[]'::jsonb)"); } catch (e) { cerr = e.message; }
ok(cerr !== '', 'la table elle-même refuse un contenu qui n\'est pas un objet');
cerr = ''; try { await db.query("insert into public.df_stock_plans (id, version) values ('z', 0)"); } catch (e) { cerr = e.message; }
ok(cerr !== '', 'la table elle-même refuse une version < 1');

// ---------- droits ----------
const as = async (role, q) => { await db.exec(`set role ${role}`); try { await db.query(q); return { ok: true }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec('reset role'); } };
for (const role of ['anon', 'authenticated']) {
  ok(!(await as(role, 'select * from public.df_stock_plans')).ok, `${role} : ne peut pas LIRE la table`);
  ok(!(await as(role, "insert into public.df_stock_plans (id) values ('hack')")).ok, `${role} : ne peut pas ÉCRIRE dans la table`);
  ok(!(await as(role, "select public.df_get_stock_plan('main')")).ok, `${role} : ne peut pas appeler df_get_stock_plan`);
  ok(!(await as(role, `select public.df_save_stock_plan('main', '{"floors":[]}'::jsonb, 3, 'x')`)).ok, `${role} : ne peut pas appeler df_save_stock_plan`);
}
const canExec = async (role, fn) => (await db.query('select has_function_privilege($1, $2, \'execute\') as p', [role, fn])).rows[0].p;
for (const role of ['anon', 'authenticated']) for (const fn of ['public.df_get_stock_plan(text)', 'public.df_save_stock_plan(text, jsonb, integer, text)']) ok(!(await canExec(role, fn)), `${role} : n'a pas le DROIT d'exécuter ${fn.split('(')[0].replace('public.', '')} (même si la table le bloquerait aussi)`);
ok((await canExec('service_role', 'public.df_get_stock_plan(text)')) && (await canExec('service_role', 'public.df_save_stock_plan(text, jsonb, integer, text)')), 'service_role (le serveur df-api) peut exécuter les deux fonctions');
ok((await db.query("select has_table_privilege('service_role', 'public.df_stock_plans', 'select, insert, update') as p")).rows[0].p, 'service_role peut lire et écrire la table');
ok((await db.query("select relrowsecurity from pg_class where relname = 'df_stock_plans'")).rows[0].relrowsecurity === true, 'sécurité au niveau des lignes activée');
ok((await get('main')).r.version === 3, 'après les essais refusés : rien n\'a changé');

// ---------- sauvegarde et restauration (format de df_take_backup / df_restore_backup) ----------
const dump = (await db.query('select coalesce(jsonb_agg(to_jsonb(x)), \'[]\'::jsonb) as j from public.df_stock_plans x')).rows[0].j;
ok(Array.isArray(dump) && dump.length === 4 && dump.every(d => d.id && d.data && d.version >= 1), 'sauvegarde : to_jsonb(ligne) donne id, data, version… pour chaque stockage');
await db.exec('delete from public.df_stock_plans');
await db.query('insert into public.df_stock_plans select * from jsonb_populate_recordset(null::public.df_stock_plans, $1::jsonb)', [JSON.stringify(dump)]);
r = await get('main');
ok(r.r.version === 3 && J(r.r.plan) === J(p2) && (await get('limites')).r.plan.floors.length === 12, 'restauration (delete + jsonb_populate_recordset) : tous les plans reviennent, avec leur version');
ok(/^df_[a-z_]+$/.test('df_stock_plans'), 'le nom passe le filtre de df_restore_backup (df_ + lettres et _)');

// ---------- voisins intacts ----------
ok(JSON.stringify([(await db.query('select * from public.df_products')).rows, (await db.query('select * from public.df_sales')).rows]) === before, 'à la fin : df_products et df_sales sont identiques à ce qu\'ils étaient au départ');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
