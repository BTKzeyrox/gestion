-- Produits d'exemple pour la CAISSE (petite boutique) : 30 produits avec leur stock de départ.
-- À lancer À LA MAIN dans l'éditeur SQL de Supabase (projet de gestion), UNE FOIS, si tu veux essayer la Caisse avec des produits déjà prêts. Le site ne le lance jamais tout seul.
-- Les PRIX sont des EXEMPLES inventés (pas des prix du marché) : change-les ensuite dans Stockage > Produits, ou supprime tout avec le retour en arrière ci-dessous.
-- Sûr à relancer : rien n'est écrit deux fois (`on conflict do nothing`, identifiants `seed-p-…` et `seed-m-…`). Il ne touche à AUCUN autre produit, mouvement, vente ou argent.
-- Ce que ça écrit : df_products (id + data JSON, mêmes champs que le serveur garde : name, category, unit, buy_price_ar, sell_price_ar, alert_threshold, storage_id vide = le premier stockage)
--   et df_stock_moves (une ENTRÉE « Stock de départ (exemple) » par produit, avec le prix d'achat). Le stock se calcule avec ces mouvements : il n'est jamais écrit à la main.
-- Quelques produits sont VOLONTAIREMENT au seuil d'alerte ou en dessous (Sucre, Huile, Papier A4 : voyant rouge) pour voir les alertes de stock.
-- Retour en arrière (efface seulement ces exemples ; à ne PAS faire après avoir vendu avec ces produits) :
--   delete from public.df_stock_moves where id like 'seed-m-%';
--   delete from public.df_products    where id like 'seed-p-%';
-- Conseil : fais d'abord une sauvegarde (bouton de sauvegarde à la demande, ou select public.df_take_backup();).

with p(slug, name, category, unit, buy, sell, thr, qty) as (values
  -- Alimentation
  ('riz-local',      'Riz local',             'Alimentation', 'kg',        2400,  2900, 30, 150),
  ('riz-parfume',    'Riz parfumé',           'Alimentation', 'kg',        3500,  4200, 15,  60),
  ('sucre',          'Sucre',                 'Alimentation', 'kg',        3800,  4500, 10,   8),
  ('sel',            'Sel',                   'Alimentation', 'kg',         800,  1200,  5,  25),
  ('farine',         'Farine de blé',         'Alimentation', 'kg',        2800,  3500, 10,  40),
  ('huile',          'Huile végétale',        'Alimentation', 'litre',     6500,  7500,  8,   6),
  ('pates',          'Pâtes',                 'Alimentation', 'paquet',    1200,  1600, 20,  80),
  ('lait-concentre', 'Lait concentré',        'Alimentation', 'boîte',     2800,  3500, 12,  48),
  ('sardines',       'Sardines en boîte',     'Alimentation', 'boîte',     2200,  2800, 10,  36),
  ('cafe',           'Café moulu',            'Alimentation', 'paquet',    3000,  3800,  5,  20),
  ('the',            'Thé',                   'Alimentation', 'paquet',    1500,  2000,  5,  25),
  ('biscuits',       'Biscuits',              'Alimentation', 'paquet',     800,  1200, 15,  60),
  ('oeufs',          'Œufs',                  'Alimentation', 'unité',      500,   700, 30,  90),
  -- Boissons
  ('eau-15',         'Eau 1,5 L',             'Boissons',     'bouteille', 1200,  1600, 24,  72),
  ('eau-05',         'Eau 0,5 L',             'Boissons',     'bouteille',  500,   800, 24,  96),
  ('soda-15',        'Soda 1,5 L',            'Boissons',     'bouteille', 3800,  4500, 12,  36),
  ('jus',            'Jus de fruit',          'Boissons',     'bouteille', 2500,  3200,  6,  24),
  ('biere',          'Bière 65 cl',           'Boissons',     'bouteille', 3200,  4000, 12,  48),
  -- Entretien
  ('savon',          'Savon de ménage',       'Entretien',    'pièce',      700,  1000, 15,  50),
  ('lessive',        'Lessive en poudre',     'Entretien',    'paquet',    2000,  2800,  8,  30),
  ('javel',          'Eau de Javel',          'Entretien',    'litre',     1500,  2200,  5,  20),
  ('vaisselle',      'Liquide vaisselle',     'Entretien',    'bouteille', 2200,  3000,  5,  18),
  ('papier-toilette','Papier toilette',       'Entretien',    'pièce',      600,   900, 20,  60),
  ('allumettes',     'Allumettes',            'Entretien',    'boîte',      100,   200, 30, 100),
  ('bougie',         'Bougie',                'Entretien',    'pièce',      300,   500, 20,  80),
  -- Papeterie
  ('cahier',         'Cahier 96 pages',       'Papeterie',    'pièce',     1500,  2200, 10,  45),
  ('stylo',          'Stylo bille',           'Papeterie',    'pièce',      300,   500, 30, 120),
  ('crayon',         'Crayon',                'Papeterie',    'pièce',      200,   400, 20, 100),
  ('papier-a4',      'Papier A4 (ramette)',   'Papeterie',    'ramette',  22000, 27000,  3,   3),
  -- Emballage
  ('sacs',           'Sacs plastique (100)',  'Emballage',    'paquet',    2500,  3500,  4,  15)
),
me as (
  select coalesce((select id from public.df_users where data->>'role' = 'admin' order by updated_at limit 1), 'admin') as id
),
t as (
  select to_char((now() at time zone 'Indian/Antananarivo')::date, 'YYYY-MM-DD') as day,
         to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
),
new_products as (
  insert into public.df_products (id, data)
  select 'seed-p-' || p.slug,
         jsonb_build_object(
           'id', 'seed-p-' || p.slug, 'name', p.name, 'photo_url', '', 'storage_id', '',
           'category', p.category, 'unit', p.unit,
           'buy_price_ar', p.buy, 'sell_price_ar', p.sell, 'alert_threshold', p.thr,
           'created_by', me.id, 'created_at', t.at, 'updated_at', t.at)
  from p, me, t
  on conflict (id) do nothing
  returning id
)
insert into public.df_stock_moves (id, data)
select 'seed-m-' || p.slug,
       jsonb_build_object(
         'id', 'seed-m-' || p.slug, 'product_id', 'seed-p-' || p.slug, 'type', 'in', 'qty', p.qty,
         'date', t.day, 'note', 'Stock de départ (exemple)', 'unit_cost_ar', p.buy,
         'created_by', me.id, 'created_at', t.at, 'updated_at', t.at)
from p, me, t
on conflict (id) do nothing;
