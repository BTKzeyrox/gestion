-- Caisse (étape C8, partie « base de données ») : table des ventes et deux fonctions atomiques (vendre, retourner / annuler).
-- À appliquer APRÈS une sauvegarde (select public.df_take_backup();). Accord de BTK : « exécute la tâche avec la base » (29/11/2026), plan : TODO_CAISSE.md § 5bis.
-- Retour en arrière (la table est vide au départ) :
--   drop function if exists public.df_make_sale, public.df_return_sale;
--   drop table public.df_sales;
-- Sauvegarde de nuit : df_take_backup() prend toutes les tables df_* : df_sales est prise toute seule. La remise à zéro (df-restore) ne la touche pas, comme df_cash, df_products et df_stock_moves.
--
-- Règles :
--  • UNE vente = UNE transaction : la ligne df_sales, les mouvements « sortie » de df_stock_moves et l'entrée d'argent « Ventes » de df_cash sont écrits ensemble, ou RIEN (une erreur annule tout) ;
--  • le serveur recalcule TOUT : prix lus dans df_products, total, monnaie ; le stock est recontrôlé sous verrou (deux ventes en même temps ne peuvent pas vendre le dernier article deux fois) ;
--  • le numéro V-AAAAMMJJ-NNN vient de df_next_counter('sale:AAAAMMJJ') (déjà là) dans la même transaction : pas de doublon, pas de trou ;
--  • l'identifiant de la vente (p_sale_id) est choisi par l'appareil : si le réseau coupe et que l'appareil renvoie la même vente, il reçoit la même vente (`duplicate: true`), jamais une deuxième ;
--  • une vente n'est jamais supprimée ni modifiée : un retour ou une annulation s'ajoute (mouvements « entrée » + sortie d'argent « Retour client ») et la vente garde la liste de ses retours ;
--  • les notes des mouvements et de l'argent gardent le format du site (« Vente V-… · prix 1500 », « Retour V-… », « Annulation V-… »), donc les ventes d'avant restent lisibles avec celles d'après.

create table if not exists public.df_sales (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists df_sales_updated_at_idx on public.df_sales (updated_at);
create index if not exists df_sales_date_idx on public.df_sales ((data ->> 'date'));
create unique index if not exists df_sales_no_uq on public.df_sales ((data ->> 'no'));
alter table public.df_sales enable row level security;
revoke all on table public.df_sales from public, anon, authenticated;

-- Vendre : p_lines = [{"product_id": "...", "qty": 2}, ...]. Renvoie { sale, moves, cash, duplicate }.
-- Erreurs (texte de l'exception, le serveur les traduit) : bad_id, bad_date, empty, too_many, bad_line, bad_received, bad_qty:<id>, product_missing:<id>, price_missing:<id>, qty_decimal:<id>, stock:<id>:<reste>, total, short:<total>.
create or replace function public.df_make_sale(p_sale_id text, p_date text, p_lines jsonb, p_received numeric, p_by text, p_allow_below_zero boolean default false) returns jsonb
language plpgsql as $$
declare
  ex public.df_sales%rowtype; d date; ymd text; l record; r record; prod public.df_products%rowtype;
  have numeric; price numeric; q numeric; unit text; total numeric := 0; cnt numeric := 0; n bigint; sale_no text;
  now_txt text; hhmm text; lines jsonb := '[]'::jsonb; moves jsonb := '[]'::jsonb; mids jsonb := '[]'::jsonb;
  i int := 0; mv jsonb; cash jsonb; sale jsonb; ln jsonb;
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
    if price <= 0 then raise exception 'price_missing:%', l.pid; end if;
    unit := lower(translate(coalesce(prod.data ->> 'unit', 'unité'), 'éèêëÉÈÊË', 'eeeeeeee'));
    if q <> trunc(q) and unit not in ('kg', 'g', 'l', 'litre', 'litres', 'liter', 'liters', 'ml', 'cl', 'm', 'metre', 'metres', 'meter', 'meters', 'cm') then raise exception 'qty_decimal:%', l.pid; end if;
    select coalesce(sum(case m.data ->> 'type' when 'in' then abs((m.data ->> 'qty')::numeric) when 'out' then -abs((m.data ->> 'qty')::numeric) else (m.data ->> 'qty')::numeric end), 0)
      into have from public.df_stock_moves m where m.data ->> 'product_id' = l.pid;
    if not p_allow_below_zero and have - q < 0 then raise exception 'stock:%:%', l.pid, have; end if;
    lines := lines || jsonb_build_object('product_id', l.pid, 'name', coalesce(prod.data ->> 'name', ''), 'qty', q, 'price', price, 'total', round(q * price));
    total := total + round(q * price);
    cnt := cnt + q;
  end loop;
  if total < 1 then raise exception 'total'; end if;
  if p_received < total then raise exception 'short:%', total; end if;

  n := public.df_next_counter('sale:' || ymd);
  sale_no := 'V-' || ymd || '-' || lpad(n::text, 3, '0');
  now_txt := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  hhmm := to_char(now() at time zone 'Indian/Antananarivo', 'HH24:MI');

  for r in select value as v from jsonb_array_elements(lines) loop
    i := i + 1;
    mv := jsonb_build_object('id', p_sale_id || '-m' || i, 'product_id', r.v ->> 'product_id', 'type', 'out', 'qty', (r.v ->> 'qty')::numeric, 'date', p_date,
      'note', 'Vente ' || sale_no || ' · prix ' || ((r.v ->> 'price')::numeric)::bigint, 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
    insert into public.df_stock_moves (id, data, updated_at) values (p_sale_id || '-m' || i, mv, now());
    moves := moves || mv;
    mids := mids || to_jsonb(p_sale_id || '-m' || i);
  end loop;

  cash := jsonb_build_object('id', p_sale_id || '-c', 'kind', 'in', 'category', 'Ventes', 'amount_ar', total, 'date', p_date,
    'note', 'Vente ' || sale_no || ' · ' || (case when cnt = trunc(cnt) then trunc(cnt)::text else rtrim(cnt::text, '0') end) || ' article' || case when cnt > 1 then 's' else '' end,
    'client_name', '', 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_cash (id, data, updated_at) values (p_sale_id || '-c', cash, now());

  sale := jsonb_build_object('id', p_sale_id, 'no', sale_no, 'date', p_date, 'time', hhmm, 'lines', lines, 'total', total, 'received', p_received, 'change', p_received - total,
    'count', cnt, 'by', p_by, 'state', 'ok', 'returns', '[]'::jsonb, 'move_ids', mids, 'cash_id', p_sale_id || '-c', 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_sales (id, data, updated_at) values (p_sale_id, sale, now());
  return jsonb_build_object('sale', sale, 'moves', moves, 'cash', cash, 'duplicate', false);
end $$;

-- Retour (p_kind = 'return', p_picks = [{"product_id": "...", "qty": 1}]) ou annulation de TOUT ce qui reste (p_kind = 'cancel', p_picks ignoré).
-- Refuse de rendre plus que le « reste retournable » d'une ligne. Renvoie { sale, moves, cash, duplicate }.
-- Erreurs : bad_id, bad_kind, bad_date, sale_missing, bad_line, empty, sale, qty, already.
create or replace function public.df_return_sale(p_return_id text, p_sale_id text, p_kind text, p_picks jsonb, p_date text, p_by text) returns jsonb
language plpgsql as $$
declare
  s public.df_sales%rowtype; sd jsonb; rets jsonb; ex jsonb; d date; l record; ln jsonb; now_txt text; word text;
  returned numeric; rem numeric; q numeric; price numeric; amount numeric := 0; k int := 0; idx int := 0; rem_after numeric := 0; any_back boolean := false;
  mv jsonb; moves jsonb := '[]'::jsonb; elines jsonb := '[]'::jsonb; cash jsonb; entry jsonb; st text; had_cancel boolean; sale_no text;
begin
  if p_return_id is null or length(p_return_id) < 1 or length(p_return_id) > 80 or p_sale_id is null then raise exception 'bad_id'; end if;
  if p_kind is null or p_kind not in ('return', 'cancel') then raise exception 'bad_kind'; end if;
  begin d := p_date::date; exception when others then raise exception 'bad_date'; end;
  if to_char(d, 'YYYY-MM-DD') <> p_date then raise exception 'bad_date'; end if;

  select * into s from public.df_sales where id = p_sale_id for update;
  if not found then raise exception 'sale_missing'; end if;
  sd := s.data; rets := coalesce(sd -> 'returns', '[]'::jsonb); sale_no := sd ->> 'no';
  select e into ex from jsonb_array_elements(rets) e where e ->> 'id' = p_return_id;
  if ex is not null then return jsonb_build_object('sale', sd, 'duplicate', true); end if; -- même retour renvoyé après une coupure : rien de plus n'est écrit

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
      amount := amount + round(q * price);
      mv := jsonb_build_object('id', p_return_id || '-m' || idx, 'product_id', l.v ->> 'product_id', 'type', 'in', 'qty', q, 'date', p_date,
        'note', word || ' ' || sale_no || ' · prix ' || price::bigint, 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
      insert into public.df_stock_moves (id, data, updated_at) values (p_return_id || '-m' || idx, mv, now());
      moves := moves || mv;
      elines := elines || jsonb_build_object('product_id', l.v ->> 'product_id', 'qty', q);
      rem := rem - q; returned := returned + q;
    end if;
    rem_after := rem_after + rem;
    if returned > 0 then any_back := true; end if;
  end loop;
  if k = 0 then raise exception '%', case when p_kind = 'cancel' then 'already' else 'empty' end; end if;
  if amount < 1 then raise exception 'qty'; end if;

  cash := jsonb_build_object('id', p_return_id || '-c', 'kind', 'out', 'category', 'Retour client', 'amount_ar', amount, 'date', p_date,
    'note', word || ' ' || sale_no || ' · ' || k || ' ligne' || case when k > 1 then 's' else '' end, 'client_name', '', 'created_by', p_by, 'created_at', now_txt, 'updated_at', now_txt);
  insert into public.df_cash (id, data, updated_at) values (p_return_id || '-c', cash, now());

  entry := jsonb_build_object('id', p_return_id, 'kind', p_kind, 'date', p_date, 'by', p_by, 'amount', amount, 'lines', elines, 'cash_id', p_return_id || '-c', 'created_at', now_txt);
  st := case when rem_after = 0 then (case when p_kind = 'cancel' or had_cancel then 'cancelled' else 'returned' end) when any_back then 'partial' else 'ok' end;
  sd := sd || jsonb_build_object('returns', rets || entry, 'state', st, 'updated_at', now_txt);
  update public.df_sales set data = sd, updated_at = now() where id = p_sale_id;
  return jsonb_build_object('sale', sd, 'moves', moves, 'cash', cash, 'duplicate', false);
end $$;

-- Ces fonctions ne sont appelables que par le serveur (clé de service), jamais par le navigateur.
revoke all on function public.df_make_sale(text, text, jsonb, numeric, text, boolean) from public, anon, authenticated;
revoke all on function public.df_return_sale(text, text, text, jsonb, text, text) from public, anon, authenticated;
