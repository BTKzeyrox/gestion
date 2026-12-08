-- Retours avec raison, produit abîmé, limites du vendeur, et échange en une seule opération (tout ou rien).
-- df_return_sale : + p_reason (raison), p_restock (false = produit abîmé : le stock ne remonte pas, une sortie « Perte retour » est écrite),
--   p_only_by (le vendeur ne rend que SES ventes), p_max_amount (plafond du montant rendu), p_max_hours (durée maximale après la vente). Anciens appels : valeurs par défaut = comportement d'avant.
-- df_exchange_sale : le retour de lignes choisies PUIS la nouvelle vente, dans la même transaction (si l'une est refusée, rien n'est écrit). La nouvelle vente reçoit « payé + valeur rendue ».
-- Annuler : drop function if exists public.df_exchange_sale(text, text, jsonb, text, jsonb, numeric, text, text, text, boolean, text, numeric, numeric, boolean);
--           drop function if exists public.df_return_sale(text, text, text, jsonb, text, text, text, boolean, text, numeric, numeric); puis rejouer 20261207_sale_discount.sql.
drop function if exists public.df_return_sale(text, text, text, jsonb, text, text);

create or replace function public.df_return_sale(p_return_id text, p_sale_id text, p_kind text, p_picks jsonb, p_date text, p_by text, p_reason text default '', p_restock boolean default true, p_only_by text default null, p_max_amount numeric default null, p_max_hours numeric default null) returns jsonb
language plpgsql as $$
declare
  s public.df_sales%rowtype; sd jsonb; rets jsonb; ex jsonb; d date; l record; ln jsonb; now_txt text; word text;
  returned numeric; rem numeric; q numeric; price numeric; amount numeric := 0; sdisc numeric := 0; stotal numeric := 0; sgross numeric := 0; k int := 0; idx int := 0; rem_after numeric := 0; any_back boolean := false;
  mv jsonb; moves jsonb := '[]'::jsonb; elines jsonb := '[]'::jsonb; cash jsonb; entry jsonb; st text; had_cancel boolean; sale_no text; reason text; lmv jsonb;
begin
  if p_return_id is null or length(p_return_id) < 1 or length(p_return_id) > 80 or p_sale_id is null then raise exception 'bad_id'; end if;
  if p_kind is null or p_kind not in ('return', 'cancel') then raise exception 'bad_kind'; end if;
  begin d := p_date::date; exception when others then raise exception 'bad_date'; end;
  if to_char(d, 'YYYY-MM-DD') <> p_date then raise exception 'bad_date'; end if;

  select * into s from public.df_sales where id = p_sale_id for update;
  if not found then raise exception 'sale_missing'; end if;
  sd := s.data; rets := coalesce(sd -> 'returns', '[]'::jsonb); sale_no := sd ->> 'no';
  sdisc := coalesce((sd ->> 'discount')::numeric, 0); stotal := coalesce((sd ->> 'total')::numeric, 0); sgross := stotal + sdisc;
  select e into ex from jsonb_array_elements(rets) e where e ->> 'id' = p_return_id;
  if ex is not null then return jsonb_build_object('sale', sd, 'duplicate', true); end if; -- même retour renvoyé après une coupure : rien de plus n'est écrit

  -- Limites d'un retour fait par un VENDEUR (donnée par le serveur seulement s'il ne s'agit pas du responsable) : sa propre vente, une raison, pas trop tard.
  reason := left(btrim(coalesce(p_reason, '')), 120);
  if p_only_by is not null then
    if (sd ->> 'by') is distinct from p_only_by then raise exception 'not_yours'; end if;
    if length(reason) < 3 then raise exception 'reason'; end if;
  end if;
  if p_max_hours is not null and (now() - (sd ->> 'created_at')::timestamptz) > make_interval(secs => p_max_hours * 3600) then raise exception 'too_old'; end if;

  if p_kind = 'return' then
    if p_picks is null or jsonb_typeof(p_picks) <> 'array' then raise exception 'empty'; end if;
    if exists (select 1 from jsonb_array_elements(p_picks) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'product_id', '') = '' or jsonb_typeof(x -> 'qty') <> 'number') then raise exception 'bad_line'; end if;
    if (select count(*) from jsonb_array_elements(p_picks) x where (x ->> 'qty')::numeric > 0) <> (select count(distinct x ->> 'product_id') from jsonb_array_elements(p_picks) x where (x ->> 'qty')::numeric > 0) then raise exception 'sale'; end if;
    if exists (select 1 from jsonb_array_elements(p_picks) x where (x ->> 'qty')::numeric > 0 and not exists (select 1 from jsonb_array_elements(sd -> 'lines') sl where sl ->> 'product_id' = x ->> 'product_id')) then raise exception 'sale'; end if;
    if not exists (select 1 from jsonb_array_elements(p_picks) x where (x ->> 'qty')::numeric > 0) then raise exception 'empty'; end if;
  end if;

  word := case when p_kind = 'cancel' then 'Annulation' else 'Retour' end;
  now_txt := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  select coalesce(bool_or(e ->> 'kind' = 'cancel'), false) into had_cancel from jsonb_array_elements(rets) e;

  for l in select value as v from jsonb_array_elements(sd -> 'lines') loop
    select coalesce(sum((rl ->> 'qty')::numeric), 0) into returned from jsonb_array_elements(rets) re, jsonb_array_elements(re -> 'lines') rl where rl ->> 'product_id' = l.v ->> 'product_id';
    rem := greatest(0, (l.v ->> 'qty')::numeric - returned);
    price := (l.v ->> 'price')::numeric;
    if p_kind = 'cancel' then q := rem;
    else select coalesce(round(sum((x ->> 'qty')::numeric), 2), 0) into q from jsonb_array_elements(p_picks) x where x ->> 'product_id' = l.v ->> 'product_id' and (x ->> 'qty')::numeric > 0; end if;
    if q > 0 then
      if rem <= 0 then raise exception 'already'; end if;
      if q > rem then raise exception 'qty'; end if;
      idx := idx + 1; k := k + 1;
      amount := amount + case when sdisc > 0 and sgross > 0 then round(q * price * stotal / sgross) else round(q * price) end;
      mv := jsonb_build_object('id', p_return_id || '-m' || idx, 'product_id', l.v ->> 'product_id', 'type', 'in', 'qty', q, 'date', p_date,
        'note', word || ' ' || sale_no || ' · prix ' || price::bigint, 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
      insert into public.df_stock_moves (id, data, updated_at) values (p_return_id || '-m' || idx, mv, now());
      moves := moves || mv;
      if not coalesce(p_restock, true) then -- produit abîmé : le stock ne remonte pas ; une sortie « Perte retour » le dit (elle compte dans « Bénéfice et pertes »)
        lmv := jsonb_build_object('id', p_return_id || '-l' || idx, 'product_id', l.v ->> 'product_id', 'type', 'out', 'qty', q, 'date', p_date,
          'note', 'Perte retour ' || sale_no || case when reason <> '' then ' · ' || reason else '' end, 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
        insert into public.df_stock_moves (id, data, updated_at) values (p_return_id || '-l' || idx, lmv, now());
        moves := moves || lmv;
      end if;
      elines := elines || jsonb_build_object('product_id', l.v ->> 'product_id', 'qty', q);
      rem := rem - q; returned := returned + q;
    end if;
    rem_after := rem_after + rem;
    if returned > 0 then any_back := true; end if;
  end loop;
  if p_kind = 'cancel' and sdisc > 0 then amount := stotal - coalesce((select sum((re ->> 'amount')::numeric) from jsonb_array_elements(rets) re), 0); end if; -- tout annuler = rendre exactement le reste du payé
  if k = 0 then raise exception '%', case when p_kind = 'cancel' then 'already' else 'empty' end; end if;
  if amount < 1 then raise exception 'qty'; end if;
  if p_max_amount is not null and amount > p_max_amount then raise exception 'over_limit'; end if;

  cash := jsonb_build_object('id', p_return_id || '-c', 'kind', 'out', 'category', 'Retour client', 'amount_ar', amount, 'date', p_date,
    'note', word || ' ' || sale_no || ' · ' || k || ' ligne' || case when k > 1 then 's' else '' end, 'client_name', '', 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_cash (id, data, updated_at) values (p_return_id || '-c', cash, now());

  entry := jsonb_build_object('id', p_return_id, 'kind', p_kind, 'date', p_date, 'by', p_by, 'amount', amount, 'lines', elines, 'cash_id', p_return_id || '-c', 'reason', reason, 'restock', coalesce(p_restock, true), 'created_at', now_txt);
  st := case when rem_after = 0 then (case when p_kind = 'cancel' or had_cancel then 'cancelled' else 'returned' end) when any_back then 'partial' else 'ok' end;
  sd := sd || jsonb_build_object('returns', rets || entry, 'state', st, 'updated_at', now_txt);
  update public.df_sales set data = sd, updated_at = now() where id = p_sale_id;
  return jsonb_build_object('sale', sd, 'moves', moves, 'cash', cash, 'duplicate', false);
end $$;


create or replace function public.df_exchange_sale(p_exchange_id text, p_sale_id text, p_picks jsonb, p_new_sale_id text, p_new_lines jsonb, p_paid numeric, p_date text, p_by text,
  p_reason text default '', p_restock boolean default true, p_only_by text default null, p_max_amount numeric default null, p_max_hours numeric default null, p_allow_below_zero boolean default false) returns jsonb
language plpgsql as $$
declare r jsonb; n jsonb; refund numeric; ex public.df_sales%rowtype;
begin
  if p_new_sale_id is null or length(p_new_sale_id) < 1 or length(p_new_sale_id) > 80 then raise exception 'bad_id'; end if;
  if p_paid is null or p_paid < 0 then raise exception 'bad_received'; end if;
  r := public.df_return_sale(p_exchange_id, p_sale_id, 'return', p_picks, p_date, p_by, p_reason, p_restock, p_only_by, p_max_amount, p_max_hours);
  if coalesce((r ->> 'duplicate')::boolean, false) then -- même échange renvoyé après une coupure : rien de plus n'est écrit
    select * into ex from public.df_sales where id = p_new_sale_id;
    return jsonb_build_object('sale', case when found then ex.data else null end, 'return_sale', r -> 'sale', 'duplicate', true);
  end if;
  refund := coalesce((r -> 'cash' ->> 'amount_ar')::numeric, 0);
  n := public.df_make_sale(p_new_sale_id, p_date, p_new_lines, p_paid + refund, p_by, p_allow_below_zero, 0, null);
  return jsonb_build_object('sale', n -> 'sale', 'return_sale', r -> 'sale', 'moves', coalesce(r -> 'moves', '[]'::jsonb) || coalesce(n -> 'moves', '[]'::jsonb),
    'cash', jsonb_build_array(r -> 'cash', n -> 'cash'), 'refund', refund, 'duplicate', false);
end $$;


revoke all on function public.df_return_sale(text, text, text, jsonb, text, text, text, boolean, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.df_exchange_sale(text, text, jsonb, text, jsonb, numeric, text, text, text, boolean, text, numeric, numeric, boolean) from public, anon, authenticated;
