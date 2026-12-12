// Contrôle de la migration SQL des plans (table df_stock_plans et ses deux fonctions) (partie B1, base de données) : lecture du fichier, sans réseau. Les essais « en vrai » (versions, conflit, refus, droits, sauvegarde et restauration)
// se jouent dans un vrai Postgres avec `npm run test:sql:stock-plan` ; ce contrôle garde les règles écrites dans le fichier : AJOUT SEULEMENT, retour en arrière, sécurité, mêmes limites que le site.
// Lancer : npm run check:stock-plan-sql
import fs from 'node:fs';
const MAX_FLOORS = 12, MAX_CUBES = 60; // limites de la base (la migration garde ces garde-fous, même si l'ancien plan n'est plus utilisé)

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const FILE = 'supabase/migrations/20261207_create_df_stock_plans.sql';
const sql = fs.readFileSync(FILE, 'utf8');
const body = sql.replace(/^\s*--.*$/gm, '');
const code = body.replace(/'(?:[^']|'')*'/g, "''"); // sans les textes entre apostrophes : pour chercher des mots de SQL

ok(/^-- Retour en arrière[^\n]*\n--\s+drop function if exists public\.df_save_stock_plan\(text, jsonb, integer, text\), public\.df_get_stock_plan\(text\);\n--\s+drop table public\.df_stock_plans;/m.test(sql), 'le retour en arrière est écrit en haut du fichier');
ok(/select public\.df_take_backup\(\)/.test(sql.split('\n').slice(0, 4).join('\n')), 'la sauvegarde à faire AVANT est écrite en haut du fichier');
ok(/create table if not exists public\.df_stock_plans \(\s*id text primary key[^\n]*\n\s*data jsonb not null default '\{"floors": \[\]\}'::jsonb[^\n]*\n\s*version integer not null default 1[^\n]*\n\s*updated_by text not null default ''[^\n]*\n\s*updated_at timestamptz not null default now\(\)/.test(body), 'table df_stock_plans : id, data (JSON), version, auteur, date');
ok(/^df_[a-z_]+$/.test('df_stock_plans'), 'le nom passe le filtre de la sauvegarde de nuit et de la restauration (df_ + lettres et _)');
ok(/alter table public\.df_stock_plans enable row level security;/.test(body) && /revoke all on table public\.df_stock_plans from public, anon, authenticated;/.test(body), 'sécurité au niveau des lignes + aucun droit pour le navigateur (anon, authenticated)');
ok(/revoke all on function public\.df_get_stock_plan\(text\) from public, anon, authenticated;/.test(body) && /revoke all on function public\.df_save_stock_plan\(text, jsonb, integer, text\) from public, anon, authenticated;/.test(body), 'les deux fonctions : aucun droit pour le navigateur');
ok(!/create policy|grant /i.test(code), 'aucune règle ouverte (pas de « create policy », pas de « grant »)');

// AJOUT SEULEMENT : le fichier ne supprime ni ne modifie rien d'existant
const creates = [...code.matchAll(/create (?:or replace )?(table|function|index)(?: if not exists)? (?:public\.)?(\w+)/gi)].map(m => `${m[1].toLowerCase()} ${m[2]}`);
ok(creates.join(',') === 'table df_stock_plans,index df_stock_plans_updated_at_idx,function df_get_stock_plan,function df_save_stock_plan', `il ne crée que : la table, son index et les deux fonctions (trouvé : ${creates.join(', ')})`);
ok(!/\b(drop|truncate|delete\s+from)\b/i.test(code), 'jamais de « drop », « truncate » ni « delete from » (hors commentaires)');
const alters = [...code.matchAll(/alter table ([\w.]+)/gi)].map(m => m[1]);
ok(alters.length > 0 && alters.every(t => t === 'public.df_stock_plans'), 'le seul « alter table » touche la nouvelle table');
const touched = [...code.matchAll(/\b(?:from|into|update|join)\s+(?:only\s+)?(public\.\w+)/gi)].map(m => m[1]);
ok(touched.length > 0 && touched.every(t => t === 'public.df_stock_plans'), `il ne lit ni n'écrit aucune autre table (produits, stock, ventes, argent : intacts) : ${[...new Set(touched)].join(', ')}`);
ok(!/\bcommit\b|\brollback\b|\bsavepoint\b/i.test(code), 'les fonctions n\'ouvrent ni ne ferment de transaction : tout est dans celle de l\'appelant (tout ou rien)');
ok(/if not exists/.test(sql) && (sql.match(/create or replace function/g) || []).length === 2, 'peut être lancé deux fois sans dégât (« if not exists », « create or replace »)');

// versions et conflit
ok(/select \* into cur from public\.df_stock_plans where id = p_storage_id for update;/.test(body), 'la ligne est verrouillée pendant l\'enregistrement (deux appareils en même temps ne s\'écrasent pas)');
ok(/on conflict \(id\) do nothing/.test(body), 'premier enregistrement fait par deux appareils en même temps : le deuxième ne plante pas, il passe par le contrôle de version');
ok(/if cur\.version <> p_base_version then return jsonb_build_object\('conflict', true, 'version', cur\.version, 'plan', cur\.data\); end if;/.test(body), 'version périmée : rien n\'est écrit, on renvoie le plan actuel avec « conflict »');
ok(/version = cur\.version \+ 1/.test(body), 'chaque enregistrement ajoute 1 à la version');
ok(/update public\.df_stock_plans set data = p_plan[^;]*where id = p_storage_id;/.test(body), 'l\'enregistrement ne touche que la ligne de CE stockage');

// refus écrits, et mêmes limites que le site (src/utils/stockPlan.ts)
for (const e of ['bad_storage', 'bad_version', 'bad_plan', 'plan_too_big', 'too_many_floors', 'too_many_cubes']) ok(new RegExp(`raise exception '${e}'`).test(body), `refus écrit : ${e}`);
ok(new RegExp(`jsonb_array_length\\(p_plan -> 'floors'\\) > ${MAX_FLOORS}\\b`).test(body), `${MAX_FLOORS} étages au plus : limite de la base`);
ok(new RegExp(`jsonb_array_length\\(f -> 'cubes'\\) > ${MAX_CUBES}\\b`).test(body), `${MAX_CUBES} cubes au plus par étage : limite de la base`);
ok(/length\(p_plan::text\) > 300000/.test(body), 'plan de plus de 300 000 caractères refusé');
ok((body.match(/\^\[A-Za-z0-9_\.-\]\{1,80\}\$/g) || []).length === 3, 'l\'identifiant du stockage suit la règle des identifiants du serveur (lettres, chiffres, _ . -, 80 au plus) : dans la table, à la lecture et à l\'enregistrement');
ok(/left\(coalesce\(p_by, ''\), 80\)/.test(body), 'le nom de l\'auteur est coupé à 80 lettres');

// pas encore branché au serveur : ce fichier seul ne change rien à l'écran
const api = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const inSync = /\bT = \{[\s\S]*?\} as const/.exec(api)?.[0] || '';
ok(!inSync.includes('df_stock_plans'), 'df_stock_plans n\'est PAS dans la synchro (T) : ni lue ni écrite par sync et state (seules les routes du plan, étape B3, la toucheront)');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
