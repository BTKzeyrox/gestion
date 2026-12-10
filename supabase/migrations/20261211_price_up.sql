-- Prix plus haut que le prix normal (réglage « Prix plus haut que le prix normal », hausse maximale en %).
-- df_make_sale reçoit p_max_up_pct (null = réglage éteint : tout prix payé au-dessus du prix normal est refusé, bad_paid).
-- Le total de la vente = catalogue − baisses + hausses ; « discount » = les baisses seulement (le plafond des remises ne regarde que les baisses) ; « surcharge » = les hausses.
-- Retour en arrière : réappliquer 20261210_sale_line_prices.sql (après avoir supprimé cette fonction à 9 arguments : drop function public.df_make_sale(text, text, jsonb, numeric, text, boolean, numeric, numeric, numeric)).
drop function if exists public.df_make_sale(text, text, jsonb, numeric, text, boolean, numeric, numeric);

create or replace function public.df_make_sale(p_sale_id text, p_date text, p_lines jsonb, p_received numeric, p_by text, p_allow_below_zero boolean default false, p_discount numeric default 0, p_max_pct numeric default null, p_max_up_pct numeric default null) returns jsonb
language plpgsql as $$
declare
  ex public.df_sales%rowtype; d date; ymd text; l record; r record; prod public.df_products%rowtype; cost numeric;
  have numeric; price numeric; q numeric; unit text; total numeric := 0; cnt numeric := 0; n bigint; sale_no text;
  now_txt text; hhmm text; lines jsonb := '[]'::jsonb; moves jsonb := '[]'::jsonb; mids jsonb := '[]'::jsonb;
  i int := 0; mv jsonb; cash jsonb; sale jsonb; ln jsonb; disc numeric := 0; gross numeric; dtxt text := '';
  pd numeric; item_mode boolean := false; down_disc numeric := 0; up_amt numeric := 0; ptxt text;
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
      if pd < 1 or pd <> trunc(pd) then raise exception 'bad_paid:%', l.pid; end if;
      if pd > price and (p_max_up_pct is null or pd > floor(price * (1 + least(500, greatest(0, p_max_up_pct)) / 100))) then raise exception 'bad_paid:%', l.pid; end if; -- plus cher que le prix normal : seulement si le réglage est allumé, jusqu'à la hausse maximale
    end if;
    unit := lower(translate(coalesce(prod.data ->> 'unit', 'unité'), 'éèêëÉÈÊË', 'eeeeeeee'));
    if q <> trunc(q) and unit not in ('kg', 'g', 'l', 'litre', 'litres', 'liter', 'liters', 'ml', 'cl', 'm', 'metre', 'metres', 'meter', 'meters', 'cm') then raise exception 'qty_decimal:%', l.pid; end if;
    select coalesce(sum(case m.data ->> 'type' when 'in' then abs((m.data ->> 'qty')::numeric) when 'out' then -abs((m.data ->> 'qty')::numeric) else (m.data ->> 'qty')::numeric end), 0)
      into have from public.df_stock_moves m where m.data ->> 'product_id' = l.pid;
    if not p_allow_below_zero and have - q < 0 then raise exception 'stock:%:%', l.pid, have; end if;
    lines := lines || (jsonb_build_object('product_id', l.pid, 'name', coalesce(prod.data ->> 'name', ''), 'qty', q, 'price', price, 'total', round(q * price), 'cost', cost) || (case when item_mode then jsonb_build_object('paid', pd) else '{}'::jsonb end));
    down_disc := down_disc + greatest(0, round(q * price) - round(q * pd));
    up_amt := up_amt + greatest(0, round(q * pd) - round(q * price));
    total := total + round(q * price);
    cnt := cnt + q;
  end loop;
  if total < 1 then raise exception 'total'; end if;
  -- Remise sur toute la vente (Ar entiers). Le serveur donne p_max_pct seulement si le réglage « Remises » est allumé ; sinon toute remise est refusée.
  gross := total; disc := coalesce(p_discount, 0);
  if item_mode then -- avec des prix par article, la remise vient des prix : on n'accepte pas une remise en plus
    if disc <> 0 then raise exception 'bad_discount'; end if;
    disc := down_disc;
  end if;
  if disc < 0 or disc <> trunc(disc) then raise exception 'bad_discount'; end if;
  if disc > 0 then
    if p_max_pct is null then raise exception 'discount_off'; end if;
    if disc >= gross or disc > floor(gross * least(100, greatest(0, p_max_pct)) / 100) then raise exception 'discount_cap'; end if;
    total := gross - disc; dtxt := ' · remise ' || disc::bigint;
  end if;
  total := total + up_amt; -- les hausses s'ajoutent au total à payer (0 hors prix par article)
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

  sale := jsonb_build_object('id', p_sale_id, 'no', sale_no, 'date', p_date, 'time', hhmm, 'lines', (select coalesce(jsonb_agg(e - 'cost'), '[]'::jsonb) from jsonb_array_elements(lines) e), 'total', total, 'discount', disc, 'gross', gross, 'surcharge', up_amt, 'received', p_received, 'change', p_received - total,
    'count', cnt, 'by', p_by, 'state', 'ok', 'returns', '[]'::jsonb, 'move_ids', mids, 'cash_id', p_sale_id || '-c', 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_sales (id, data, updated_at) values (p_sale_id, sale, now());
  return jsonb_build_object('sale', sale, 'moves', moves, 'cash', cash, 'duplicate', false);
end $$;
