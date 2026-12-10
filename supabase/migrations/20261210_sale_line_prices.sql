-- Prix payé article par article : une ligne de vente peut porter « paid » (prix payé par pièce, entier, au plus le prix du catalogue).
-- Dès qu'une ligne a « paid », TOUTES les lignes le portent (celles non baissées = prix normal) ; la remise de la vente = somme des baisses ; une remise globale en plus est refusée (bad_discount).
-- Note du mouvement : « Vente V-… · prix 3000 · payé 2500 · remise 500 ». Retour : une pièce rendue = son prix payé exact (sans « paid » : au prorata, comme avant).
-- Retour en arrière : réappliquer 20261209_sale_cost.sql (df_make_sale) et 20261208_returns_reason_exchange.sql (df_return_sale) ; les ventes déjà écrites gardent « paid » sans danger.

create or replace function public.df_make_sale(p_sale_id text, p_date text, p_lines jsonb, p_received numeric, p_by text, p_allow_below_zero boolean default false, p_discount numeric default 0, p_max_pct numeric default null) returns jsonb
language plpgsql as $$
declare
  ex public.df_sales%rowtype; d date; ymd text; l record; r record; prod public.df_products%rowtype; cost numeric;
  have numeric; price numeric; q numeric; unit text; total numeric := 0; cnt numeric := 0; n bigint; sale_no text;
  now_txt text; hhmm text; lines jsonb := '[]'::jsonb; moves jsonb := '[]'::jsonb; mids jsonb := '[]'::jsonb;
  i int := 0; mv jsonb; cash jsonb; sale jsonb; ln jsonb; disc numeric := 0; gross numeric; dtxt text := '';
  pd numeric; item_mode boolean := false; line_disc numeric := 0; ptxt text;
begin
  if p_sale_id is null or length(p_sale_id) < 1 or length(p_sale_id) > 80 then raise exception 'bad_id'; end if;
  select * into ex from public.df_sales where id = p_sale_id;
  if found then return jsonb_build_object('sale', ex.data, 'duplicate', true); end if;

  begin d := p_date::date; exception when others then raise exception 'bad_date'; end;
  if to_char(d, 'YYYY-MM-DD') <> p_date then raise exception 'bad_date'; end if;
  ymd := to_char(d, 'YYYYMMDD');
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'empty'; end if;
  if jsonb_array_length(p_lines) > 200 then raise exception 'too_many'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'product_id', '') = '' or jsonb_typeof(x -> 'qty') <> 'number' or (x ? 'paid' and jsonb_typeof(x -> 'paid') not in ('number', 'null'))) then raise exception 'bad_line'; end if;
  item_mode := exists (select 1 from jsonb_array_elements(p_lines) x where jsonb_typeof(x -> 'paid') = 'number'); -- prix payé article par article
  if p_received is null or p_received < 0 or p_received <> trunc(p_received) or p_received > 1000000000000 then raise exception 'bad_received'; end if;

  -- Un produit ne compte qu'une fois (les lignes du même produit s'additionnent). Verrou dans l'ordre des identifiants : pas d'interblocage.
  for l in select x ->> 'product_id' as pid, round(sum((x ->> 'qty')::numeric), 2) as qty, max((x ->> 'paid')::numeric) as paid from jsonb_array_elements(p_lines) x group by 1 order by 1 loop
    q := l.qty;
    if q <= 0 or q > 1000000000 then raise exception 'bad_qty:%', l.pid; end if;
    select * into prod from public.df_products where id = l.pid for update;
    if not found then raise exception 'product_missing:%', l.pid; end if;
    price := coalesce((prod.data ->> 'sell_price_ar')::numeric, 0);
    cost := round(coalesce(nullif(prod.data ->> 'buy_price_ar', '')::numeric, 0));
    if price <= 0 then raise exception 'price_missing:%', l.pid; end if;
    pd := price;
    if item_mode then -- prix payé pour CE produit (par pièce) : entier, au plus le prix du catalogue ; absent = prix normal
      pd := coalesce(l.paid, price);
      if pd < 1 or pd > price or pd <> trunc(pd) then raise exception 'bad_paid:%', l.pid; end if;
    end if;
    unit := lower(translate(coalesce(prod.data ->> 'unit', 'unité'), 'éèêëÉÈÊË', 'eeeeeeee'));
    if q <> trunc(q) and unit not in ('kg', 'g', 'l', 'litre', 'litres', 'liter', 'liters', 'ml', 'cl', 'm', 'metre', 'metres', 'meter', 'meters', 'cm') then raise exception 'qty_decimal:%', l.pid; end if;
    select coalesce(sum(case m.data ->> 'type' when 'in' then abs((m.data ->> 'qty')::numeric) when 'out' then -abs((m.data ->> 'qty')::numeric) else (m.data ->> 'qty')::numeric end), 0)
      into have from public.df_stock_moves m where m.data ->> 'product_id' = l.pid;
    if not p_allow_below_zero and have - q < 0 then raise exception 'stock:%:%', l.pid, have; end if;
    lines := lines || (jsonb_build_object('product_id', l.pid, 'name', coalesce(prod.data ->> 'name', ''), 'qty', q, 'price', price, 'total', round(q * price), 'cost', cost) || (case when item_mode then jsonb_build_object('paid', pd) else '{}'::jsonb end));
    line_disc := line_disc + (round(q * price) - round(q * pd));
    total := total + round(q * price);
    cnt := cnt + q;
  end loop;
  if total < 1 then raise exception 'total'; end if;
  -- Remise sur toute la vente (Ar entiers). Le serveur donne p_max_pct seulement si le réglage « Remises » est allumé ; sinon toute remise est refusée.
  gross := total; disc := coalesce(p_discount, 0);
  if item_mode then -- avec des prix par article, la remise vient des prix : on n'accepte pas une remise en plus
    if disc <> 0 then raise exception 'bad_discount'; end if;
    disc := line_disc;
  end if;
  if disc < 0 or disc <> trunc(disc) then raise exception 'bad_discount'; end if;
  if disc > 0 then
    if p_max_pct is null then raise exception 'discount_off'; end if;
    if disc >= gross or disc > floor(gross * least(100, greatest(0, p_max_pct)) / 100) then raise exception 'discount_cap'; end if;
    total := gross - disc; dtxt := ' · remise ' || disc::bigint;
  end if;
  if p_received < total then raise exception 'short:%', total; end if;

  n := public.df_next_counter('sale:' || ymd);
  sale_no := 'V-' || ymd || '-' || lpad(n::text, 3, '0');
  now_txt := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  hhmm := to_char(now() at time zone 'Indian/Antananarivo', 'HH24:MI');

  for r in select value as v from jsonb_array_elements(lines) loop
    i := i + 1;
    mv := jsonb_build_object('id', p_sale_id || '-m' || i, 'product_id', r.v ->> 'product_id', 'type', 'out', 'qty', (r.v ->> 'qty')::numeric, 'date', p_date,
      'note', 'Vente ' || sale_no || ' · prix ' || ((r.v ->> 'price')::numeric)::bigint || (case when r.v ? 'paid' then ' · payé ' || ((r.v ->> 'paid')::numeric)::bigint else '' end) || dtxt, 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
    if coalesce((r.v ->> 'cost')::numeric, 0) > 0 then mv := mv || jsonb_build_object('cost_ar', (r.v ->> 'cost')::numeric); end if; -- coût du jour : fige le bénéfice
    insert into public.df_stock_moves (id, data, updated_at) values (p_sale_id || '-m' || i, mv, now());
    moves := moves || mv;
    mids := mids || to_jsonb(p_sale_id || '-m' || i);
  end loop;

  cash := jsonb_build_object('id', p_sale_id || '-c', 'kind', 'in', 'category', 'Ventes', 'amount_ar', total, 'date', p_date,
    'note', 'Vente ' || sale_no || ' · ' || (case when cnt = trunc(cnt) then trunc(cnt)::text else rtrim(cnt::text, '0') end) || ' article' || case when cnt > 1 then 's' else '' end || dtxt,
    'client_name', '', 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_cash (id, data, updated_at) values (p_sale_id || '-c', cash, now());

  sale := jsonb_build_object('id', p_sale_id, 'no', sale_no, 'date', p_date, 'time', hhmm, 'lines', (select coalesce(jsonb_agg(e - 'cost'), '[]'::jsonb) from jsonb_array_elements(lines) e), 'total', total, 'discount', disc, 'gross', gross, 'received', p_received, 'change', p_received - total,
    'count', cnt, 'by', p_by, 'state', 'ok', 'returns', '[]'::jsonb, 'move_ids', mids, 'cash_id', p_sale_id || '-c', 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_sales (id, data, updated_at) values (p_sale_id, sale, now());
  return jsonb_build_object('sale', sale, 'moves', moves, 'cash', cash, 'duplicate', false);
end $$;

create or replace function public.df_return_sale(p_return_id text, p_sale_id text, p_kind text, p_picks jsonb, p_date text, p_by text, p_reason text default '', p_restock boolean default true, p_only_by text default null, p_max_amount numeric default null, p_max_hours numeric default null) returns jsonb
language plpgsql as $$
declare
  s public.df_sales%rowtype; sd jsonb; rets jsonb; ex jsonb; d date; l record; ln jsonb; now_txt text; word text;
  returned numeric; rem numeric; q numeric; price numeric; paid numeric; amount numeric := 0; sdisc numeric := 0; stotal numeric := 0; sgross numeric := 0; k int := 0; idx int := 0; rem_after numeric := 0; any_back boolean := false;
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
    price := (l.v ->> 'price')::numeric; paid := nullif(l.v ->> 'paid', '')::numeric;
    if p_kind = 'cancel' then q := rem;
    else select coalesce(round(sum((x ->> 'qty')::numeric), 2), 0) into q from jsonb_array_elements(p_picks) x where x ->> 'product_id' = l.v ->> 'product_id' and (x ->> 'qty')::numeric > 0; end if;
    if q > 0 then
      if rem <= 0 then raise exception 'already'; end if;
      if q > rem then raise exception 'qty'; end if;
      idx := idx + 1; k := k + 1;
      amount := amount + case when paid is not null then round(q * paid) when sdisc > 0 and sgross > 0 then round(q * price * stotal / sgross) else round(q * price) end;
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
