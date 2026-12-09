// Contrôle de la pastille « Aujourd'hui · N ventes · X Ar » (C11.5) : règles (net des retours, annulées non comptées, jamais de marge), texte FR/EN, rendu, câblage dans les deux écrans. Lancer : npm run check:pos-day-chip
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { adminDayChip, dayChipText, sellerDayChip } from '../src/utils/posDayChip';
import { sellerDayTotal } from '../src/utils/posSeller';
import { DayChip } from '../src/components/pos/PosDayChip';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const tFr = (fr: string, _en: string) => fr, tEn = (_fr: string, en: string) => en;
const norm = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ').replace(/<!-- -->/g, '').replace(/&#x27;/g, "'"); // le rendu serveur écrit l'apostrophe en entité
const A = (date: string, total: number, returnedAmount = 0, state = 'ok') => ({ date, total, returnedAmount, state: state as any });
const S = (total: number, returned = 0, state = 'ok') => ({ total, returned, state });

// --- responsable ---
const today = '2026-12-03';
let d = adminDayChip([A(today, 10000), A(today, 5000)], today);
ok(d.count === 2 && d.net === 15000, '2 ventes de 10 000 et 5 000 : 2 ventes, 15 000 Ar');
d = adminDayChip([A(today, 10000), A('2026-12-02', 99999)], today);
ok(d.count === 1 && d.net === 10000, 'une vente d\'hier n\'entre pas dans « Aujourd\'hui »');
d = adminDayChip([A(today, 10000, 3000, 'partial')], today);
ok(d.count === 1 && d.net === 7000, 'retour partiel (3 000 rendus) : toujours 1 vente, net 7 000 (D4 : net des retours)');
d = adminDayChip([A(today, 10000, 10000, 'cancelled'), A(today, 4000)], today);
ok(d.count === 1 && d.net === 4000, 'vente annulée : ne compte pas dans le nombre, son argent rendu est déduit');
d = adminDayChip([A(today, 6000, 6000, 'returned')], today);
ok(d.count === 0 && d.net === 0, 'vente entièrement retournée : 0 vente, 0 Ar');
d = adminDayChip([A(today, 2500, 0, 'ok')], today);
ok(d.count === 1 && d.net === 2500, 'une vente à crédit compte comme une vente (son total) : le crédit n\'est pas perdu de vue');
ok(adminDayChip([], today).count === 0 && adminDayChip([], today).net === 0, 'aucune vente : 0 et 0');
ok(adminDayChip([{ date: today, total: NaN as any, returnedAmount: undefined as any, state: 'ok' }], today).net === 0, 'chiffres faux (NaN, absent) : 0, jamais NaN');
ok(adminDayChip([A(today, 1000, 5000)], today).net === 0, 'argent rendu supérieur au total (données bizarres) : jamais négatif');
// --- vendeur ---
const sl = [S(10000), S(5000, 5000, 'cancelled'), S(8000, 3000, 'partial')];
d = sellerDayChip(sl);
ok(d.count === 2 && d.net === 15000, 'vendeur : 3 ventes dont 1 annulée → 2 ventes, net 15 000 Ar (10 000 + 8 000 − 3 000)');
ok(sellerDayChip(sl).net === sellerDayTotal(sl as any).net, 'même net que l\'onglet « Mes ventes du jour » (sellerDayTotal)');
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
let bad = '';
for (let i = 0; i < 2000 && !bad; i++) {
  const list = Array.from({ length: Math.floor(rnd() * 8) }, () => { const total = Math.round(rnd() * 50000); const ret = rnd() < 0.3 ? Math.round(rnd() * total) : 0; return S(total, ret, ret === total && total > 0 ? 'cancelled' : ret ? 'partial' : 'ok'); });
  const x = sellerDayChip(list), want = Math.max(0, list.reduce((t, s) => t + s.total - s.returned, 0));
  if (x.net !== want || x.count > list.length || x.count < 0 || !Number.isFinite(x.net)) bad = JSON.stringify(list);
}
ok(!bad, `2000 listes au hasard : net = ventes − retours (jamais négatif), nombre ≤ nombre de ventes (${bad || 'rien d\'anormal'})`);
ok(JSON.stringify(Object.keys(sellerDayChip(sl)).sort()) === '["count","net"]' && JSON.stringify(Object.keys(adminDayChip([], today)).sort()) === '["count","net"]', 'la pastille ne porte que le nombre et le net : JAMAIS de marge ni de prix d\'achat');
// --- texte ---
ok(norm(dayChipText({ count: 12, net: 184500 }, tFr)) === 'Aujourd\'hui · 12 ventes · 184 500 Ar', 'texte FR : « Aujourd\'hui · 12 ventes · 184 500 Ar »');
ok(norm(dayChipText({ count: 12, net: 184500 }, tEn)) === 'Today · 12 sales · 184 500 Ar'.replace('184 500', norm((184500).toLocaleString('fr-FR'))), 'texte EN : « Today · 12 sales · … Ar »');
ok(norm(dayChipText({ count: 1, net: 2500 }, tFr)).includes('1 vente ·') && !norm(dayChipText({ count: 1, net: 2500 }, tFr)).includes('ventes'), '1 vente : au singulier');
ok(norm(dayChipText({ count: 0, net: 0 }, tFr)) === 'Aujourd\'hui · aucune vente' && norm(dayChipText({ count: 0, net: 0 }, tEn)) === 'Today · no sale yet', 'aucune vente : « aucune vente » / « no sale yet »');
ok(!/NaN|undefined|Infinity/.test(dayChipText({ count: NaN, net: NaN } as any, tFr) + dayChipText({ count: 3, net: 1e15 }, tFr)), 'aucun NaN dans le texte');
// --- rendu ---
const html = norm(renderToString(<DayChip data={{ count: 3, net: 25000 }} onOpen={() => {}} t={tFr} />)), off = norm(renderToString(<DayChip data={{ count: 3, net: 25000 }} offline onOpen={() => {}} t={tFr} />)), en = norm(renderToString(<DayChip data={{ count: 3, net: 25000 }} onOpen={() => {}} t={tEn} />));
ok(html.includes('data-pos-daychip') && html.includes('Aujourd\'hui · 3 ventes · 25 000 Ar') && /<button[^>]*type="button"/.test(html) && html.includes('min-h-[44px]'), 'la pastille est un vrai bouton de 44 px au moins');
ok(/aria-label="Voir les ventes du jour : Aujourd'hui · 3 ventes · 25 000 Ar"/.test(html), 'lisible par un lecteur d\'écran : « Voir les ventes du jour : … »');
ok(off.includes('(hors ligne)') && !html.includes('hors ligne') && en.includes('Today') && !en.includes('Aujourd'), 'hors ligne : la mention s\'ajoute ; anglais sans français');
// --- câblage ---
const comp = fs.readFileSync('src/components/pos/PosDayChip.tsx', 'utf8'), page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8'), seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(!/PosDayChip/.test(page) && !/PosDayChip/.test(seller) && /Total de mes ventes d.{1,2}aujourd.{1,2}hui/.test(fs.readFileSync('src/components/pos/PosSellerSales.tsx', 'utf8')) && /Ventes du jour|clôture/i.test(fs.readFileSync('src/components/pos/PosSales.tsx', 'utf8')), 'les deux écrans : plus de bandeau « Aujourd\'hui » sur la page de vente ; le total du jour est dans l\'onglet Mes ventes / Ventes du jour');
ok(/useMemo\(\(\) => adminDayChip\(listSales\(moves\), today\), \[moves, today\]\)/.test(comp) && /db\.subscribe\(/.test(comp), 'responsable : calcul mémorisé (refait seulement si les mouvements changent), la pastille s\'abonne seule');
ok(/db\.posSellerSales\(\)/.test(comp) && /window\.addEventListener\('online'/.test(comp) && /mine !== seq\.current/.test(comp) && !/setInterval/.test(comp), 'vendeur : lecture au chargement, après chaque vente et au retour du réseau ; réponse périmée ignorée ; AUCUNE lecture à répétition (pas de setInterval)');
const noComments = (x: string) => x.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
ok(/useEffect\(\(\) => \{ void load\(\); \}, \[load, refreshKey\]\)/.test(comp), 'vendeur : la lecture dépend de la clé de la dernière vente (relue après CHAQUE vente)');
ok(!/marge|buy_price|margin/i.test(noComments(comp) + noComments(fs.readFileSync('src/utils/posDayChip.ts', 'utf8'))), 'aucune marge ni prix d\'achat dans le code de la pastille');
console.log(`\n${n - fails}/${n} contrôles OK`);
process.exit(fails ? 1 : 0);
