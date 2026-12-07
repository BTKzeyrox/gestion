-- Plan du stock du vendeur (partie B1, « base de données ») : une table et deux fonctions. Plan : PLAN_STOCK_EMPLACEMENTS.md.
-- À appliquer sur la base du site APRÈS une sauvegarde : lancer d'abord  select public.df_take_backup();  puis coller TOUT ce fichier dans l'éditeur SQL de Supabase et exécuter.
-- Ce fichier AJOUTE seulement : il ne supprime, ne modifie et ne lit aucune table existante (produits, stock, ventes, argent : intacts). Il peut être lancé deux fois sans dégât.
-- Retour en arrière (la table est vide au départ) :
--   drop function if exists public.df_save_stock_plan(text, jsonb, integer, text), public.df_get_stock_plan(text);
--   drop table public.df_stock_plans;
-- Sauvegarde de nuit : df_take_backup() prend toutes les tables df_* : df_stock_plans est prise toute seule, et restaurée avec les autres. La remise à zéro ne la touche pas.
--
-- Ce que la table garde : UN plan par stockage (id = identifiant du stockage : « main » ou un autre). `data` = { "floors": [ { id, name, cubes: [ { id, label, x, y, w, h, shape, color, products: [ids de produits] } ] } ] },
-- exactement la forme de src/utils/stockPlan.ts. Jamais un prix, un stock ni un montant : seulement des noms, des places et des identifiants de produits.
-- Qui y touche : SEULEMENT le serveur (fonction df-api, clé serveur), jamais le navigateur : aucun droit pour anon ni authenticated. Les routes du serveur viendront à l'étape B3 ; ce fichier seul ne change rien à l'écran.
--
-- Deux vendeurs, un même plan : chaque enregistrement porte un numéro de version. Pour enregistrer, on dit « je pars de la version N » ; si quelqu'un a enregistré entre-temps (la version n'est plus N),
-- RIEN n'est écrit et on reçoit le plan actuel avec `conflict: true` (le site le recharge, personne n'écrase le travail de l'autre). Premier enregistrement d'un stockage : toujours accepté.
-- Le serveur nettoie le contenu (cubes qui se chevauchent, produits en double…) avec les mêmes règles que le site ; la base ne vérifie que la structure et la taille (ceinture et bretelles).

create table if not exists public.df_stock_plans (
  id text primary key check (id ~ '^[A-Za-z0-9_.-]{1,80}$'),
  data jsonb not null default '{"floors": []}'::jsonb check (jsonb_typeof(data) = 'object'),
  version integer not null default 1 check (version >= 1),
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists df_stock_plans_updated_at_idx on public.df_stock_plans (updated_at);
alter table public.df_stock_plans enable row level security;
revoke all on table public.df_stock_plans from public, anon, authenticated;

-- Lire : { plan, version }. Un stockage sans plan = { plan: { floors: [] }, version: 0 }.
create or replace function public.df_get_stock_plan(p_storage_id text) returns jsonb
language plpgsql stable as $$
declare cur public.df_stock_plans%rowtype;
begin
  if p_storage_id is null or p_storage_id !~ '^[A-Za-z0-9_.-]{1,80}$' then raise exception 'bad_storage'; end if;
  select * into cur from public.df_stock_plans where id = p_storage_id;
  if not found then return jsonb_build_object('plan', '{"floors": []}'::jsonb, 'version', 0); end if;
  return jsonb_build_object('plan', cur.data, 'version', cur.version);
end $$;

-- Enregistrer : p_base_version = la version que l'appareil a lue (0 = il n'a encore rien lu). Renvoie { conflict, version, plan }.
--   conflict = false : plan enregistré, version + 1 ;  conflict = true : rien n'est écrit, `plan` et `version` sont ceux de la base.
-- Erreurs (texte de l'exception, le serveur les traduit) : bad_storage, bad_plan, too_many_floors, too_many_cubes, plan_too_big, bad_version.
create or replace function public.df_save_stock_plan(p_storage_id text, p_plan jsonb, p_base_version integer, p_by text default '') returns jsonb
language plpgsql as $$
declare cur public.df_stock_plans%rowtype; who text := left(coalesce(p_by, ''), 80);
begin
  if p_storage_id is null or p_storage_id !~ '^[A-Za-z0-9_.-]{1,80}$' then raise exception 'bad_storage'; end if;
  if p_base_version is null or p_base_version < 0 or p_base_version > 1000000000 then raise exception 'bad_version'; end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or jsonb_typeof(p_plan -> 'floors') is distinct from 'array' then raise exception 'bad_plan'; end if;
  if length(p_plan::text) > 300000 then raise exception 'plan_too_big'; end if;
  if jsonb_array_length(p_plan -> 'floors') > 12 then raise exception 'too_many_floors'; end if;
  if exists (select 1 from jsonb_array_elements(p_plan -> 'floors') f where jsonb_typeof(f) <> 'object' or jsonb_typeof(f -> 'cubes') is distinct from 'array') then raise exception 'bad_plan'; end if;
  if exists (select 1 from jsonb_array_elements(p_plan -> 'floors') f where jsonb_array_length(f -> 'cubes') > 60) then raise exception 'too_many_cubes'; end if;

  select * into cur from public.df_stock_plans where id = p_storage_id for update;
  if not found then
    -- premier enregistrement de ce stockage ; si deux appareils arrivent en même temps, le deuxième trouve la ligne du premier juste en dessous
    insert into public.df_stock_plans (id, data, version, updated_by) values (p_storage_id, p_plan, 1, who) on conflict (id) do nothing;
    if found then return jsonb_build_object('conflict', false, 'version', 1, 'plan', p_plan); end if;
    select * into cur from public.df_stock_plans where id = p_storage_id for update;
  end if;
  if cur.version <> p_base_version then return jsonb_build_object('conflict', true, 'version', cur.version, 'plan', cur.data); end if;
  update public.df_stock_plans set data = p_plan, version = cur.version + 1, updated_by = who, updated_at = now() where id = p_storage_id;
  return jsonb_build_object('conflict', false, 'version', cur.version + 1, 'plan', p_plan);
end $$;

revoke all on function public.df_get_stock_plan(text) from public, anon, authenticated;
revoke all on function public.df_save_stock_plan(text, jsonb, integer, text) from public, anon, authenticated;
