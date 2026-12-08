// Contrôle de la migration SQL « retours avec raison, produit abîmé, limites du vendeur, échange » : lecture du fichier, sans réseau.
// Les essais « en vrai » (23 cas dans un vrai Postgres) sont dans scripts/manual/returns-sql-pg.mjs (npm run test:sql:returns, il faut PGlite).
// Lancer : npm run check:returns-sql
import fs from 'node:fs';
import { parseSaleNote } from '../src/utils/pos';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const sql = fs.readFileSync('supabase/migrations/20261208_returns_reason_exchange.sql', 'utf8');
const body = sql.replace(/^--.*$/gm, '');

ok(/^-- Annuler : drop function if exists public\.df_exchange_sale\(/m.test(sql) && /drop function if exists public\.df_return_sale\(text, text, text, jsonb, text, text, text, boolean, text, numeric, numeric\)/.test(sql), 'le retour en arrière est écrit en haut du fichier');
ok(/^drop function if exists public\.df_return_sale\(text, text, text, jsonb, text, text\);/m.test(body), 'l\'ancienne forme de df_return_sale est retirée avant (sinon deux fonctions du même nom, appel ambigu)');
ok(/p_reason text default ''/.test(body) && /p_restock boolean default true/.test(body) && /p_only_by text default null/.test(body) && /p_max_amount numeric default null/.test(body) && /p_max_hours numeric default null/.test(body), 'les nouvelles valeurs ont toutes une valeur par défaut : les anciens appels (responsable) marchent comme avant');
ok(/if \(sd ->> 'by'\) is distinct from p_only_by then raise exception 'not_yours'/.test(body), 'un vendeur ne rend que SES ventes (not_yours)');
ok(/if length\(reason\) < 3 then raise exception 'reason'/.test(body) && /left\(btrim\(coalesce\(p_reason, ''\)\), 120\)/.test(body), 'la raison est obligatoire pour un vendeur (3 lettres) et gardée à 120 caractères');
ok(/raise exception 'too_old'/.test(body) && /make_interval\(secs => p_max_hours \* 3600\)/.test(body), 'durée maximale après la vente (too_old)');
ok(/if p_max_amount is not null and amount > p_max_amount then raise exception 'over_limit'/.test(body), 'plafond du montant rendu (over_limit), vérifié APRÈS le calcul exact : rien n\'est écrit si refusé');
ok(/'reason', reason, 'restock', coalesce\(p_restock, true\)/.test(body), 'la raison et « remis en stock ou non » sont gardés dans le retour');
ok(/if not coalesce\(p_restock, true\) then/.test(body) && /'type', 'out'/.test(body) && /'note', 'Perte retour ' \|\| sale_no/.test(body), 'produit abîmé : une sortie « Perte retour V-… » est écrite (le stock ne remonte pas)');
ok(parseSaleNote('Perte retour V-20261208-001 · Défaut') === null && parseSaleNote('Retour V-20261208-001 · prix 1000')?.kind === 'return', 'la note « Perte retour » n\'est PAS une note de vente (elle compte comme perte), « Retour » reste un retour');
ok(/create or replace function public\.df_exchange_sale\(/.test(body) && /public\.df_return_sale\(p_exchange_id, p_sale_id, 'return'/.test(body) && /public\.df_make_sale\(p_new_sale_id/.test(body), 'l\'échange appelle le retour PUIS la vente dans la même fonction (une seule transaction : tout ou rien)');
ok(/p_paid \+ refund/.test(body) && /'refund', refund/.test(body), 'la nouvelle vente reçoit « payé + valeur rendue » (le client ne paie que la différence)');
ok(/coalesce\(\(r ->> 'duplicate'\)::boolean, false\)/.test(body) && /select \* into ex from public\.df_sales where id = p_new_sale_id/.test(body), 'même échange renvoyé après une coupure : rien de plus n\'est écrit, la nouvelle vente est retrouvée');
ok(/revoke all on function public\.df_return_sale\(text, text, text, jsonb, text, text, text, boolean, text, numeric, numeric\) from public, anon, authenticated;/.test(body) && /revoke all on function public\.df_exchange_sale\([^)]*\) from public, anon, authenticated;/.test(body), 'le navigateur ne peut appeler ni le retour ni l\'échange (seul le serveur le peut)');
ok(!/\bcommit\b|\bsavepoint\b/i.test(body) && !/\brollback\b/i.test(body), 'les fonctions n\'ouvrent ni ne ferment de transaction : tout est dans celle de l\'appelant');
ok(!/delete from|truncate|drop table|update public\.df_stock_moves|update public\.df_cash/i.test(body), 'jamais de suppression ni de modification d\'un mouvement ou d\'une écriture d\'argent : une correction s\'ajoute');
const pg = fs.existsSync('scripts/manual/returns-sql-pg.mjs') ? fs.readFileSync('scripts/manual/returns-sql-pg.mjs', 'utf8') : '';
ok(/not_yours/.test(pg) && /over_limit/.test(pg) && /too_old/.test(pg) && /Perte retour/.test(pg) && /E-short/.test(pg), 'l\'essai dans un vrai Postgres joue : autre vendeur, plafond, trop tard, produit abîmé, échange refusé sans rien écrire');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
