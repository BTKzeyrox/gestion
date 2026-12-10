-- Stock de chaque produit calculé par la base (Caisse du vendeur) : un seul résultat { "id_produit": quantité }, au lieu de relire tous les mouvements.
-- AJOUTE seulement : une fonction, aucune table touchée. Même règle que le site : entrée +, sortie -, ajustement = sa valeur.
-- Retour en arrière : drop function if exists public.df_stock_levels();  (le serveur reprend alors l'ancien calcul tout seul)
create or replace function public.df_stock_levels() returns jsonb
language sql stable as $$
  select coalesce(jsonb_object_agg(pid, qty), '{}'::jsonb) from (
    select m.data ->> 'product_id' as pid,
      round(sum(case m.data ->> 'type' when 'in' then abs((m.data ->> 'qty')::numeric) when 'out' then -abs((m.data ->> 'qty')::numeric) else (m.data ->> 'qty')::numeric end), 2) as qty
    from public.df_stock_moves m where coalesce(m.data ->> 'product_id', '') <> '' group by 1
  ) t;
$$;
revoke all on function public.df_stock_levels() from public, anon, authenticated;
