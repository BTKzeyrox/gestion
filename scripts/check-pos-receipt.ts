// Caisse C9 : ticket de vente imprimable. Règles pures (texte 58 mm / A6, HTML échappé), branchement dans la Caisse, réglage « Ticket » éteint au départ. Lancer : npm run check:pos-receipt
import { readFileSync } from 'node:fs';
import type { CashEntry, Product, StockMove } from '../src/types';
import { buildReturn, buildSale, listSales, nextSaleNumber } from '../src/utils/pos';
import { buildReceipt, escapeHtml, receiptHtml, receiptText, RECEIPT_WIDTH } from '../src/utils/posReceipt';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));

const P = (id: string, name: string, sell: number, unit = 'unité'): Product => ({ id, name, category: '', unit, buy_price_ar: 0, sell_price_ar: sell, alert_threshold: 0 });
const products = [P('a', 'Riz', 2500, 'kg'), P('b', 'Huile de palme très très très longue désignation', 5200, 'litre'), P('c', '<img src=x onerror=alert(1)>', 900)];
const moves: StockMove[] = []; const cash: CashEntry[] = []; let seq = 0;
for (const p of products) moves.push({ id: `m${++seq}`, product_id: p.id, type: 'in', qty: 100, date: '2026-11-01', note: 'départ' } as StockMove);
const stock = () => { const q = new Map<string, number>(); for (const m of moves) q.set(m.product_id, (q.get(m.product_id) || 0) + (m.type === 'in' ? m.qty : -m.qty)); return q; };
const sell = (date: string, cart: { product_id: string; qty: number }[], received: number) => {
  const no = nextSaleNumber(date, moves, cash); const r = buildSale({ cart, products, qty: stock(), date, no, received });
  if (!r.ok) throw new Error('vente refusée'); for (const m of r.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
  cash.push({ id: `c${++seq}`, kind: 'in', category: r.cash.category, amount_ar: r.cash.amount, date: r.cash.date, note: r.cash.note } as unknown as CashEntry); return r;
};
const shop = { name: 'Boutique Ravo', address: 'Lot 12 Analakely, Antananarivo', phone: '034 00 000 00', tax_id: '1234567' };
const sold = sell('2026-11-29', [{ product_id: 'a', qty: 2.5 }, { product_id: 'b', qty: 1 }, { product_id: 'c', qty: 3 }], 20000);
let sale = listSales(moves).find(s => s.no === sold.no)!;
const del = 'Produit supprimé';
const rc = buildReceipt(sale, products, shop, del, { received: 20000, change: sold.change });

// 1) le contenu
eq([rc.no, rc.date, rc.total, rc.returned, rc.net], [sold.no, '2026-11-29', 6250 + 5200 + 2700, 0, 14150], 'ticket : numéro, date, total, rien rendu, net = total');
eq(rc.lines.map(l => [l.qty, l.price, l.total]), [[2.5, 2500, 6250], [1, 5200, 5200], [3, 900, 2700]], 'lignes : quantité, prix du jour de la vente, total de la ligne');
eq(rc.lines.reduce((t, l) => t + l.total, 0), rc.total, 'la somme des lignes = le total du ticket');
eq(buildReceipt(sale, [], shop, del).lines.map(l => l.name), [del, del, del], 'produit supprimé : un nom de remplacement, jamais « undefined »');
eq([rc.received, rc.change], [20000, 20000 - 14150], 'une vente qu\'on vient de faire garde le reçu et la monnaie');
ok(buildReceipt(sale, products, shop, del).received === undefined, 'une vente de la liste n\'invente ni reçu ni monnaie');

// 2) le texte : largeur, contenu, pas de valeur cassée
for (const size of ['58mm', 'a6'] as const) {
  const W = RECEIPT_WIDTH[size]; const lines = receiptText(rc, 'fr', W);
  ok(lines.every(l => l.length <= W), `texte ${size} : aucune ligne plus large que ${W} signes`);
  const all = lines.join('\n');
  ok(all.includes(sold.no) && all.includes('2026-11-29') && all.includes('Boutique Ravo') && all.includes('Lot 12 Analakely') && all.includes('034 00 000 00') && all.includes('NIF 1234567'), `texte ${size} : numéro, date et coordonnées de la boutique`);
  ok(all.includes('14 150 Ar') && all.includes('20 000 Ar') && all.includes('5 850 Ar'), `texte ${size} : total, reçu et monnaie (14 150, 20 000, 5 850) avec espaces de milliers`);
  ok(all.includes('2,5 kg x 2 500 Ar') || all.includes('2,5 kg x 2 500'), `texte ${size} : quantité à virgule et prix`);
  ok(!/undefined|NaN|\[object/.test(all), `texte ${size} : aucune valeur cassée`);
}
ok(receiptText(rc, 'fr', 32).some(l => l.includes('…')), 'un nom trop long est coupé avec « … » (sans casser la largeur)');
ok(receiptText(rc, 'en', 32).join('\n').includes('Change given') && receiptText(rc, 'en', 32).join('\n').includes('Sale ' + sold.no), 'version anglaise');
const bare = receiptText(buildReceipt(sale, products, { name: '', address: '', phone: '', tax_id: '' }, del), 'fr', 32);
ok(!bare.join('\n').includes('NIF') && bare[0].startsWith('Vente'), 'sans coordonnées de boutique : pas de ligne vide ni de « NIF » inventé');

// 3) après un retour et une annulation
const ret = buildReturn({ sale, picks: [{ product_id: 'a', qty: 1 }], date: '2026-11-29', kind: 'return' });
if (!ret.ok) throw new Error('retour refusé');
for (const m of ret.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
sale = listSales(moves).find(s => s.no === sold.no)!;
const r2 = buildReceipt(sale, products, shop, del, { received: 20000, change: 5850 });
eq([r2.total, r2.returned, r2.net], [14150, 2500, 11650], 'après un retour : total de la vente, rendu, net');
const t2 = receiptText(r2, 'fr', 42).join('\n');
ok(t2.includes('Rendu') && t2.includes('-2 500 Ar') && t2.includes('NET') && t2.includes('11 650 Ar'), 'ticket avec retour : Rendu et NET affichés');
ok(!t2.includes('Monnaie rendue'), 'ticket avec retour : la monnaie du jour de la vente n\'est plus affichée (elle ne dit plus la vérité)');
const can = buildReturn({ sale, picks: [], date: '2026-11-29', kind: 'cancel' });
if (!can.ok) throw new Error('annulation refusée');
for (const m of can.moves) moves.push({ id: `m${++seq}`, ...m } as unknown as StockMove);
sale = listSales(moves).find(s => s.no === sold.no)!;
const r3 = buildReceipt(sale, products, shop, del);
ok(receiptText(r3, 'fr', 32).join('\n').includes('VENTE ANNULÉE') && r3.net === 0, 'vente annulée : « VENTE ANNULÉE » et net à 0');

// 4) le HTML est échappé
const html = receiptHtml(rc, '58mm', 'fr');
ok(!html.includes('<img') && html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'HTML : un nom de produit ne peut jamais injecter de code');
ok(escapeHtml(`<a href="x">&'</a>`) === '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;', 'escapeHtml : < > & " \'');
ok(html.includes('@page{size:58mm auto;margin:2mm}') && receiptHtml(rc, 'a6', 'fr').includes('@page{size:A6;margin:6mm}'), 'HTML : taille de page 58 mm et A6');
ok(/^<!doctype html><html lang="fr"><head><meta charset="utf-8">/.test(html) && html.includes('<pre>'), 'HTML : page complète en UTF-8, texte à largeur fixe');
ok(!/<(script|link|img|iframe|a|style[^>]*src)\b/i.test(html.replace(/<style>[\s\S]*?<\/style>/, '')) && !/https?:/.test(html), 'HTML : aucune balise active (script, lien, image) et aucune adresse réseau');

// 5) l'écran
const pg = readFileSync('src/views/admin/PosPage.tsx', 'utf8'), sl = readFileSync('src/components/pos/PosSales.tsx', 'utf8');
ok(/posSet\.receipt && <button[\s\S]{0,200}data-pos-receipt-open/.test(pg) && /receiptOpen && done/.test(pg), 'Caisse : bouton « Ticket » après une vente, seulement si le réglage est allumé');
ok(/db\.getPosSettings\(\)\.receipt && <button[\s\S]{0,200}data-pos-receipt-open/.test(sl) && /receiptNo &&/.test(sl), 'Ventes du jour : bouton « Ticket de cette vente », seulement si le réglage est allumé');
const sheet = readFileSync('src/components/pos/PosReceiptSheet.tsx', 'utf8');
ok(/data-pos-print="58mm"/.test(sheet) && /data-pos-print="a6"/.test(sheet) && /data-pos-share/.test(sheet) && /min-h-\[48px\]/.test(sheet) && /role="dialog"/.test(sheet) && /Escape/.test(sheet), 'fenêtre Ticket : Imprimer 58 mm, Imprimer A6, Partager ; gros boutons ; Échap ferme');
const pr = readFileSync('src/utils/posPrint.ts', 'utf8');
ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/.test(pr) && !/fetch\(|XMLHttpRequest/.test(readFileSync('src/utils/posReceipt.ts', 'utf8')), 'impression et ticket : aucun envoi sur le réseau');
ok(!/setInterval|setTimeout|Date\.now\(\)|new Date\(/.test(readFileSync('src/utils/posReceipt.ts', 'utf8')), 'règles du ticket : ni horloge ni minuteur');
ok(/id: 'receipt'/.test(readFileSync('src/utils/posSettings.ts', 'utf8')), 'le réglage « Ticket imprimable » est dans l\'écran des réglages (éteint au départ)');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
