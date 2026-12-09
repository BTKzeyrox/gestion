-- Coût du jour sur chaque vente : la sortie de stock garde « cost_ar » (prix d'achat par pièce à ce moment), pour que le bénéfice ne change pas quand le prix d'achat change.
-- Le coût reste sur les mouvements (admin) : il n'est JAMAIS écrit dans la vente que voit le vendeur.
-- Retour en arrière : réappliquer supabase/migrations/20261207_sale_discount.sql (même signature, sans le coût).

create or replace function public.df_make_sale(p_sale_id text, p_date text, p_lines jsonb, p_received numeric, p_by text, p_allow_below_zero boolean default false, p_discount numeric default 0, p_max_pct numeric default null) returns jsonb
language plpgsql as $$
declare
  ex public.df_sales%rowtype; d date; ymd text; l record; r record; prod public.df_products%rowtype; cost numeric;
  have numeric; price numeric; q numeric; unit text; total numeric := 0; cnt numeric := 0; n bigint; sale_no text;
  now_txt text; hhmm text; lines jsonb := '[]'::jsonb; moves jsonb := '[]'::jsonb; mids jsonb := '[]'::jsonb;
  i int := 0; mv jsonb; cash jsonb; sale jsonb; ln jsonb; disc numeric := 0; gross numeric; dtxt text := '';
begin
  if p_sale_id is null or length(p_sale_id) < 1 or length(p_sale_id) > 80 then raise exception 'bad_id'; end if;
  select * into ex from public.df_sales where id = p_sale_id;
  if found then return jsonb_build_object('sale', ex.data, 'duplicate', true); end if;

  begin d := p_date::date; exception when others then raise exception 'bad_date'; end;
  if to_char(d, 'YYYY-MM-DD') <> p_date then raise exception 'bad_date'; end if;
  ymd := to_char(d, 'YYYYMMDD');
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'empty'; end if;
  if jsonb_array_length(p_lines) > 200 then raise exception 'too_many'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'product_id', '') = '' or jsonb_typeof(x -> 'qty') <> 'number') then raise exception 'bad_line'; end if;
  if p_received is null or p_received < 0 or p_received <> trunc(p_received) or p_received > 1000000000000 then raise exception 'bad_received'; end if;

  -- Un produit ne compte qu'une fois (les lignes du même produit s'additionnent). Verrou dans l'ordre des identifiants : pas d'interblocage.
  for l in select x ->> 'product_id' as pid, round(sum((x ->> 'qty')::numeric), 2) as qty from jsonb_array_elements(p_lines) x group by 1 order by 1 loop
    q := l.qty;
    if q <= 0 or q > 1000000000 then raise exception 'bad_qty:%', l.pid; end if;
    select * into prod from public.df_products where id = l.pid for update;
    if not found then raise exception 'product_missing:%', l.pid; end if;
    price := coalesce((prod.data ->> 'sell_price_ar')::numeric, 0);
    cost := round(coalesce(nullif(prod.data ->> 'buy_price_ar', '')::numeric, 0));
    if price <= 0 then raise exception 'price_missing:%', l.pid; end if;
    unit := lower(translate(coalesce(prod.data ->> 'unit', 'unité'), 'éèêëÉÈÊË', 'eeeeeeee'));
    if q <> trunc(q) and unit not in ('kg', 'g', 'l', 'litre', 'litres', 'liter', 'liters', 'ml', 'cl', 'm', 'metre', 'metres', 'meter', 'meters', 'cm') then raise exception 'qty_decimal:%', l.pid; end if;
    select coalesce(sum(case m.data ->> 'type' when 'in' then abs((m.data ->> 'qty')::numeric) when 'out' then -abs((m.data ->> 'qty')::numeric) else (m.data ->> 'qty')::numeric end), 0)
      into have from public.df_stock_moves m where m.data ->> 'product_id' = l.pid;
    if not p_allow_below_zero and have - q < 0 then raise exception 'stock:%:%', l.pid, have; end if;
    lines := lines || jsonb_build_object('product_id', l.pid, 'name', coalesce(prod.data ->> 'name', ''), 'qty', q, 'price', price, 'total', round(q * price), 'cost', cost);
    total := total + round(q * price);
    cnt := cnt + q;
  end loop;
  if total < 1 then raise exception 'total'; end if;
  -- Remise sur toute la vente (Ar entiers). Le serveur donne p_max_pct seulement si le réglage « Remises » est allumé ; sinon toute remise est refusée.
  gross := total; disc := coalesce(p_discount, 0);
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
      'note', 'Vente ' || sale_no || ' · prix ' || ((r.v ->> 'price')::numeric)::bigint || dtxt, 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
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
