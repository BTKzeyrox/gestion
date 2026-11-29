// Contrôle de la migration SQL de la Caisse (C8, base de données) : lecture du fichier, sans réseau. Les essais « en vrai » (vente, doublon, refus, retour, annulation) ont été joués
// dans la base du site avec annulation à la fin ; ce contrôle garde les règles écrites dans le fichier (retour en arrière, sécurité, atomicité, formats de notes compatibles avec utils/pos.ts).
// Lancer : npm run check:pos-sql
import fs from 'node:fs';
import { parseSaleNote } from '../src/utils/pos';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const sql = fs.readFileSync('supabase/migrations/20261129_create_df_sales.sql', 'utf8');
const body = sql.replace(/^--.*$/gm, '');

ok(/^-- Retour en arrière[^\n]*\n--\s+drop function if exists public\.df_make_sale, public\.df_return_sale;\n--\s+drop table public\.df_sales;/m.test(sql), 'le retour en arrière est écrit en haut du fichier');
ok(/create table if not exists public\.df_sales \(\s*id text primary key,\s*data jsonb not null default '\{\}'::jsonb,\s*updated_at timestamptz not null default now\(\)/.test(body), 'table df_sales : id + data (JSON) + updated_at, comme les autres tables df_*');
ok(/alter table public\.df_sales enable row level security;/.test(body) && /revoke all on table public\.df_sales from public, anon, authenticated;/.test(body), 'sécurité au niveau des lignes + aucun droit pour le navigateur');
ok(/create unique index if not exists df_sales_no_uq on public\.df_sales \(\(data ->> 'no'\)\)/.test(body), 'un index unique interdit deux ventes avec le même numéro');
ok(/revoke all on function public\.df_make_sale\(text, text, jsonb, numeric, text, boolean\) from public, anon, authenticated;/.test(body) && /revoke all on function public\.df_return_sale\(text, text, text, jsonb, text, text\) from public, anon, authenticated;/.test(body), 'les deux fonctions ne sont appelables que par le serveur');
ok(!/\bcommit\b|\brollback\b|\bsavepoint\b/i.test(body), 'les fonctions n\'ouvrent ni ne ferment de transaction : tout est dans celle de l\'appelant (tout ou rien)');
ok(/df_next_counter\('sale:' \|\| ymd\)/.test(body) && /'V-' \|\| ymd \|\| '-' \|\| lpad\(n::text, 3, '0'\)/.test(body), 'numéro V-AAAAMMJJ-NNN pris dans le compteur existant, dans la même transaction');
ok(/from public\.df_products where id = l\.pid for update/.test(body) && /group by 1 order by 1 loop/.test(body), 'produits verrouillés dans l\'ordre des identifiants (pas de double vente du dernier article, pas d\'interblocage)');
ok(/select \* into s from public\.df_sales where id = p_sale_id for update/.test(body), 'une vente est verrouillée pendant un retour (deux retours en même temps ne dépassent pas le reste)');
ok(/if found then return jsonb_build_object\('sale', ex\.data, 'duplicate', true\)/.test(body) && /if ex is not null then return jsonb_build_object\('sale', sd, 'duplicate', true\)/.test(body), 'même vente ou même retour renvoyé après une coupure : jamais écrit deux fois');
ok(/price_missing/.test(body) && /qty_decimal/.test(body) && /raise exception 'stock:%:%'/.test(body) && /raise exception 'short:%'/.test(body), 'refus écrits : prix manquant, quantité décimale, stock, montant reçu trop petit');
ok(!/delete from|truncate|drop table|update public\.df_stock_moves|update public\.df_cash/i.test(body.replace(/--.*$/gm, '')), 'jamais de suppression ni de modification d\'un mouvement ou d\'une écriture d\'argent : une correction s\'ajoute');
// les notes écrites par le SQL se lisent avec utils/pos.ts (les ventes d'avant et d'après se reconnaissent)
const notes = [
  parseSaleNote('Vente V-20261129-001 · prix 3500'), parseSaleNote('Retour V-20261129-001 · prix 3500'), parseSaleNote('Annulation V-20261129-001 · prix 2800'),
  parseSaleNote('Vente V-20261129-001 · 3.5 articles'), parseSaleNote('Retour V-20261129-001 · 2 lignes'),
];
ok(notes.every(Boolean) && notes[0]?.price === 3500 && notes[1]?.kind === 'return' && notes[2]?.kind === 'cancel' && notes[3]?.no === 'V-20261129-001', 'les notes écrites par le SQL (« Vente V-… · prix 3500 », « Retour… », « Annulation… ») sont lues par le site');
ok(/'note', 'Vente ' \|\| sale_no \|\| ' · prix '/.test(body) && /'note', word \|\| ' ' \|\| sale_no \|\| ' · prix '/.test(body) && /'category', 'Ventes'/.test(body) && /'category', 'Retour client'/.test(body), 'le SQL écrit les mêmes notes et catégories que le site (Ventes, Retour client)');

console.log(`\n${n - fails}/${n} contrôles OK`);
process.exit(fails ? 1 : 0);
