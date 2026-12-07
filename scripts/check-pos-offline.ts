// Contrôle C14 : Caisse du vendeur HORS LIGNE, sans réseau réel. Règles pures (file, stock estimé, verdicts), envoi sans doublon ni perte sous coupures aléatoires
// (faux serveur qui perd des réponses, tombe en panne, refuse), stockage sur l'appareil (une file par personne, mémoire pleine) et garde-fous du code (une seule porte vers le stockage).
import fs from 'node:fs';
import { cleanBox, dropReview, emptyBox, enqueue, expireOld, flushPending, makePending, madaDate, pendingAsSales, pendingBody, pendingQty, retryReview, reviewReason, settle, stockAfterPending, tempNo, verdictOf, withProducts, OFFLINE_LIMITS, type OfflineBox, type PendingSale, type SendResult } from '../src/utils/posSellerOffline';
import { soldAtInfo, type SellerProduct } from '../src/utils/posSeller';

const mem: Record<string, string> = {};
let quota = false;
(globalThis as any).localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { if (quota) throw new Error('QuotaExceeded'); mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
const D = await import('../src/utils/posSellerDevice');

let n = 0, failures = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { failures++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const read = (p: string) => fs.readFileSync(p, 'utf8');
const t = (fr: string, _en: string) => fr;

const prod = (id: string, price: number, qty = 10, unit = 'unité'): SellerProduct => ({ id, name: `P-${id}`, category: '', unit, sell_price_ar: price, photo_url: '', storage_id: '', alert_threshold: 0, qty, favorite: false });
const asProducts = (l: SellerProduct[]) => l.map(p => ({ id: p.id, name: p.name, category: p.category, unit: p.unit, buy_price_ar: 0, sell_price_ar: p.sell_price_ar, alert_threshold: 0, photo_url: '', storage_id: '', favorite: false }));
const list = [prod('a', 1500), prod('b', 2000), prod('c', 500, 3)];
const AT = '2026-12-07T08:30:00.000Z';
const mk = (id: string, cart: { product_id: string; qty: number }[], received: number, at = AT) => { const r = makePending(id, cart, asProducts(list) as any, received, at); if (!r.ok) throw new Error('makePending ' + r.error); return r.sale; };

// ---------- 1) Fabrication de la vente en attente ----------
const s1 = mk('sale-1', [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }], 10000);
ok(s1.total === 5000 && s1.change === 5000 && s1.count === 3 && s1.received === 10000, 'vente en attente : total 5000, monnaie 5000, 3 articles, reçu 10000');
ok(s1.lines.length === 2 && s1.lines[0].price === 1500 && s1.lines[0].name === 'P-a', 'lignes avec nom et prix (pour le reçu et « Mes ventes »)');
ok(s1.no === tempNo('sale-1') && /^HL-[A-Z0-9]{4}$/.test(s1.no), 'numéro provisoire HL-XXXX (jamais un vrai numéro de vente V-…)');
ok(!makePending('x', [], asProducts(list) as any, 100, AT).ok, 'ticket vide refusé');
ok(!makePending('x', [{ product_id: 'a', qty: 1 }], asProducts(list) as any, 100, AT).ok, 'montant reçu trop petit refusé');
ok(!makePending('x', [{ product_id: 'a', qty: 1 }], asProducts(list) as any, '12,5', AT).ok, 'montant reçu non entier refusé');
const body = pendingBody(s1);
ok(JSON.stringify(Object.keys(body).sort()) === JSON.stringify(['lines', 'received', 'sale_id', 'sold_at']) && body.lines.every(l => Object.keys(l).sort().join() === 'product_id,qty'), 'corps envoyé : identifiant, lignes (produit + quantité), reçu, heure ; JAMAIS de prix, total ni auteur');
ok(body.sold_at === AT && body.sale_id === 'sale-1', 'le corps garde l\'identifiant et l\'heure de la vente');

// ---------- 1 bis) Remise du vendeur (gardée avec la vente, revérifiée par le serveur à l'envoi) ----------
const sd = (() => { const r = makePending('sale-d', [{ product_id: 'a', qty: 2 }], asProducts(list) as any, 3000, AT, 500); if (!r.ok) throw new Error('remise'); return r.sale; })();
ok(sd.discount === 500 && sd.total === 2500 && sd.change === 500 && sd.received === 3000, 'vente avec remise 500 Ar : total net 2500, monnaie 500');
ok(pendingBody(sd).discount === 500 && pendingBody(s1).discount === undefined && !('discount' in pendingBody(s1)), 'la remise part au serveur seulement quand il y en a une (le serveur revérifie réglage et plafond)');
ok(!makePending('x', [{ product_id: 'a', qty: 1 }], asProducts(list) as any, 3000, AT, 1500).ok && !makePending('x', [{ product_id: 'a', qty: 1 }], asProducts(list) as any, 3000, AT, 2000).ok && !makePending('x', [{ product_id: 'a', qty: 1 }], asProducts(list) as any, 3000, AT, 12.5).ok, 'remise égale ou plus grande que la vente, ou non entière : refusée');
ok(cleanBox(JSON.parse(JSON.stringify({ ...emptyBox('u1'), pending: [sd] })), 'u1').pending[0].discount === 500 && cleanBox({ v: 1, owner: 'u1', pending: [{ sale_id: 'old', at: AT, lines: [{ product_id: 'a', qty: 1 }] }] }, 'u1').pending[0].discount === 0, 'la remise est relue sur l\'appareil ; une vente sans remise (ancien format) = 0');
const cfgBox = withProducts(emptyBox('u1'), list, AT, { on: true, max_pct: 30 });
ok(cleanBox(JSON.parse(JSON.stringify(cfgBox)), 'u1').products?.discount?.max_pct === 30 && cleanBox({ ...JSON.parse(JSON.stringify(cfgBox)), products: { at: AT, list: [], discount: { on: 'oui', max_pct: 500 } } }, 'u1').products?.discount?.on === false && cleanBox({ ...JSON.parse(JSON.stringify(cfgBox)), products: { at: AT, list: [], discount: { on: true, max_pct: 500 } } }, 'u1').products?.discount?.max_pct === 20, 'réglage des remises gardé avec la liste de produits ; valeurs absurdes = valeurs sûres (non, 20 %)');
ok(/La remise|remise/i.test(reviewReason({ code: 'discount_cap', status: 422 }, [], t)) && /changé/.test(reviewReason({ code: 'discount_off', status: 403 }, [], t)), 'remise refusée au renvoi (réglage changé) : motif en clair dans « À revoir »');

// ---------- 2) File : doublons, limites ----------
let box = emptyBox('u1');
const e1 = enqueue(box, s1); ok(e1.ok && !e1.duplicate && e1.box.pending.length === 1, 'enqueue : une vente ajoutée');
const e2 = e1.ok ? enqueue(e1.box, s1) : e1; ok(e2.ok && e2.duplicate && e2.ok && e2.box.pending.length === 1, 'le même identifiant deux fois (double toucher) ne compte qu\'une fois');
let big = emptyBox('u1'); let refused = false;
for (let i = 0; i < OFFLINE_LIMITS.maxPending + 5; i++) { const r = enqueue(big, mk(`s-${i}`, [{ product_id: 'c', qty: 1 }], 500)); if (r.ok) big = r.box; else refused = true; }
ok(refused && big.pending.length === OFFLINE_LIMITS.maxPending, `file pleine : refus à ${OFFLINE_LIMITS.maxPending} ventes (jamais de perte silencieuse)`);
const hugeSale = { ...s1, sale_id: 'huge', lines: Array.from({ length: 30000 }, (_, i) => ({ product_id: `p${i}`, name: 'x'.repeat(40), qty: 1, price: 100 })) };
ok(!enqueue(emptyBox('u1'), hugeSale).ok, 'file trop lourde pour l\'appareil : refusée');

// ---------- 3) Stock estimé ----------
const afterOne = stockAfterPending(list, [s1]);
ok(afterOne.find(p => p.id === 'a')!.qty === 8 && afterOne.find(p => p.id === 'b')!.qty === 9 && afterOne.find(p => p.id === 'c')!.qty === 3, 'stock affiché = dernier stock − ventes en attente');
const over = stockAfterPending(list, [mk('o1', [{ product_id: 'c', qty: 3 }], 1500), { ...mk('o2', [{ product_id: 'c', qty: 1 }], 500), sale_id: 'o2' }]);
ok(over.find(p => p.id === 'c')!.qty === 0, 'le stock estimé ne descend jamais sous 0');
ok(stockAfterPending(list, []) === list, 'sans vente en attente : la même liste (rien n\'est recalculé)');
ok(pendingQty([s1, mk('s-2', [{ product_id: 'a', qty: 1.5 }], 3000)]).get('a') === 3.5, 'quantités décimales additionnées sans erreur d\'arrondi');
const cached = withProducts(emptyBox('u1'), [{ ...prod('a', 100), photo_url: 'data:image/png;base64,AAAA' }, { ...prod('b', 100), photo_url: 'https://x/y.jpg' }], AT);
ok(cached.products!.list[0].photo_url === '' && cached.products!.list[1].photo_url === 'https://x/y.jpg', 'liste gardée : images en données retirées, adresses gardées');

// ---------- 4) Vieilles ventes ----------
const NOW = Date.parse('2026-12-20T00:00:00Z');
const oldSale = mk('old-1', [{ product_id: 'a', qty: 1 }], 1500, '2026-12-01T08:00:00.000Z'), freshSale = mk('new-1', [{ product_id: 'a', qty: 1 }], 1500, '2026-12-19T08:00:00.000Z');
const ex = expireOld({ ...emptyBox('u1'), pending: [oldSale, freshSale] }, NOW);
ok(ex.pending.length === 1 && ex.pending[0].sale_id === 'new-1' && ex.review.length === 1 && ex.review[0].code === 'old', 'vente de plus de 7 jours : passe dans « À revoir » (gardée, jamais supprimée)');
ok(expireOld({ ...emptyBox('u1'), pending: [freshSale] }, NOW).pending.length === 1, 'vente récente : reste en attente');

// ---------- 5) Verdicts ----------
const V = (ok_: boolean, status: number) => verdictOf({ ok: ok_, status });
ok(V(true, 200) === 'sent' && V(true, 201) === 'sent', 'réponse OK (ou « duplicate ») = envoyée');
ok([0, 500, 502, 503, 504, 408, 429, 401].every(s => V(false, s) === 'retry'), 'réseau coupé, panne du serveur, trop de demandes, session expirée = on garde et on réessaie');
ok([400, 403, 404, 409, 422].every(s => V(false, s) === 'review'), 'refus clair du serveur (stock, produit supprimé, droit retiré…) = « À revoir »');

// ---------- 6) settle / retryReview / dropReview ----------
const base: OfflineBox = { ...emptyBox('u1'), pending: [s1, mk('s-2', [{ product_id: 'b', qty: 1 }], 2000)] };
ok(settle(base, 'sale-1', 'sent').pending.map(p => p.sale_id).join() === 's-2', 'envoyée : retirée de la file');
ok(settle(base, 'sale-1', 'retry').pending.find(p => p.sale_id === 'sale-1')!.tries === 1 && settle(base, 'sale-1', 'retry').pending.length === 2, 'à réessayer : gardée, un essai de plus');
const rv = settle(base, 'sale-1', 'review', 'stock', 409);
ok(rv.pending.length === 1 && rv.review.length === 1 && rv.review[0].code === 'stock' && rv.review[0].status === 409, 'refusée : passe dans « À revoir » avec son motif');
ok(settle(base, 'inconnue', 'sent') === base, 'identifiant inconnu : rien ne change');
const rr = retryReview(rv, 'sale-1'); ok(rr.review.length === 0 && rr.pending.length === 2 && rr.pending[1].sale_id === 'sale-1' && rr.pending[1].tries === 0 && !('code' in rr.pending[1]), 'renvoyer une vente à revoir : repart avec le MÊME identifiant, sans le motif');
ok(dropReview(rv, 'sale-1').review.length === 0 && dropReview(rv, 'sale-1').pending.length === 1, 'supprimer une vente à revoir : seulement celle-là');
ok(/Stock insuffisant/.test(reviewReason({ code: 'stock', status: 409 }, ['Riz'], t)) && /7 jours/.test(reviewReason({ code: 'old', status: 0 }, [], t)), 'motifs en clair (stock, trop vieille)');

// ---------- 7) Envoi sous coupures ALÉATOIRES : jamais de doublon, jamais de perte ----------
function rng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
async function run(seed: number): Promise<string> {
  const r = rng(seed);
  const total = 1 + Math.floor(r() * 12);
  const recorded = new Map<string, number>();
  const refusing = new Set<string>();
  let cur: OfflineBox = emptyBox('u1');
  const all: string[] = [];
  for (let i = 0; i < total; i++) { const s = mk(`s${seed}-${i}`, [{ product_id: 'a', qty: 1 + Math.floor(r() * 3) }], 10000); const e = enqueue(cur, s); if (e.ok) { cur = e.box; all.push(s.sale_id); if (r() < 0.15) refusing.add(s.sale_id); } }
  let lateAdded = false; const lateId = `s${seed}-late`;
  const send = async (s: PendingSale): Promise<SendResult> => {
    if (!lateAdded && r() < 0.3) { lateAdded = true; const e = enqueue(cur, mk(lateId, [{ product_id: 'b', qty: 1 }], 2000)); if (e.ok) { cur = e.box; all.push(lateId); } }
    const x = r();
    if (x < 0.2) return { ok: false, status: 0 };
    if (refusing.has(s.sale_id) && !recorded.has(s.sale_id)) return x < 0.3 ? { ok: false, status: 0 } : { ok: false, status: 409, code: 'stock' };
    recorded.set(s.sale_id, (recorded.get(s.sale_id) ?? 0) + 1);
    if (x < 0.4) return { ok: false, status: 0 };
    if (x < 0.5) return { ok: false, status: 503 };
    return { ok: true, status: 200 };
  };
  for (let round = 0; round < 200 && cur.pending.length; round++) await flushPending(() => cur, f => { cur = f(cur); }, send);
  if (cur.pending.length) return `seed ${seed} : il reste ${cur.pending.length} vente(s) en attente après 200 tours`;
  for (const id of all) {
    const inRev = cur.review.some(x => x.sale_id === id);
    const rec = recorded.get(id) ?? 0;
    if (inRev && rec > 0) return `seed ${seed} : ${id} est « à revoir » ALORS que le serveur l'a écrite`;
    if (!inRev && rec === 0) return `seed ${seed} : ${id} perdue (ni écrite, ni à revoir)`;
    if (refusing.has(id) && !inRev) return `seed ${seed} : ${id} aurait dû être refusée`;
  }
  if (cur.review.length !== all.filter(id => refusing.has(id)).length) return `seed ${seed} : le nombre de ventes « à revoir » est faux`;
  return '';
}
let bad = '';
for (let seed = 1; seed <= 500 && !bad; seed++) bad = await run(seed);
ok(bad === '', `500 scénarios au hasard (réponses perdues, pannes, refus, vente ajoutée pendant l'envoi) : aucune vente perdue, aucune écrite deux fois${bad ? ' — ' + bad : ''}`);
// L'envoi s'arrête au premier réseau coupé et ne tourne pas dans le vide
{
  let cur: OfflineBox = { ...emptyBox('u1'), pending: [mk('q1', [{ product_id: 'a', qty: 1 }], 1500), mk('q2', [{ product_id: 'a', qty: 1 }], 1500), mk('q3', [{ product_id: 'a', qty: 1 }], 1500)] };
  let calls = 0; const st = await flushPending(() => cur, f => { cur = f(cur); }, async () => { calls++; return { ok: false, status: 0 }; });
  ok(calls === 1 && st.stopped && cur.pending.length === 3 && cur.pending.every(p => p.tries === (p.sale_id === 'q1' ? 1 : 0)), 'réseau coupé : UN seul essai, tout est gardé, l\'ordre est conservé');
  let order: string[] = []; cur = { ...emptyBox('u1'), pending: [mk('q1', [{ product_id: 'a', qty: 1 }], 1500), mk('q2', [{ product_id: 'a', qty: 1 }], 1500)] };
  await flushPending(() => cur, f => { cur = f(cur); }, async s => { order.push(s.sale_id); return { ok: true, status: 200 }; });
  ok(order.join() === 'q1,q2' && cur.pending.length === 0, 'envoi dans l\'ordre des ventes, la plus ancienne d\'abord');
  let thrown = emptyBox('u1'); thrown = { ...thrown, pending: [mk('q1', [{ product_id: 'a', qty: 1 }], 1500)] };
  const st2 = await flushPending(() => thrown, f => { thrown = f(thrown); }, async () => { throw new Error('boom'); });
  ok(st2.stopped && thrown.pending.length === 1, 'une exception pendant l\'envoi = comme une coupure : rien n\'est perdu');
}

// ---------- 8) « Mes ventes » : les ventes en attente d'aujourd'hui ----------
const today = madaDate(AT);
const pa = pendingAsSales([s1, mk('s-9', [{ product_id: 'a', qty: 1 }], 1500, '2026-12-06T10:00:00.000Z')], today);
ok(pa.length === 1 && pa[0].state === 'pending' && pa[0].no === s1.no && pa[0].total === 5000 && pa[0].time === '11:30', 'seules les ventes en attente d\'AUJOURD\'HUI (jour de Madagascar), état « pending », heure de Madagascar');

// ---------- 9) Heure de vente plausible (copie du serveur) ----------
const NOWI = Date.parse('2026-12-07T10:00:00Z');
ok(soldAtInfo('2026-12-07T08:30:00.000Z', NOWI)?.date === '2026-12-07' && soldAtInfo('2026-12-07T08:30:00.000Z', NOWI)?.time === '11:30', 'heure de vente lisible : date et heure de Madagascar (UTC+3)');
ok(soldAtInfo('2026-12-06T22:30:00.000Z', NOWI)?.date === '2026-12-07', 'après 21 h UTC, le jour de Madagascar est déjà le suivant');
ok(soldAtInfo('2026-12-07T10:09:00.000Z', NOWI) !== null && soldAtInfo('2026-12-07T10:11:00.000Z', NOWI) === null, 'dans le futur : 10 minutes de tolérance, pas plus');
ok(soldAtInfo('2026-11-29T10:01:00.000Z', NOWI) !== null && soldAtInfo('2026-11-29T09:59:00.000Z', NOWI) === null, 'plus vieille que 8 jours : ignorée (le serveur garde son heure)');
ok([undefined, null, 123, '', 'hier', '2026-12-07', {}, [], 'x'.repeat(50)].every(v => soldAtInfo(v, NOWI) === null), 'valeurs absurdes : ignorées');

// ---------- 10) Lecture prudente de ce qui est gardé ----------
ok(cleanBox('x', 'u1').pending.length === 0 && cleanBox(null, 'u1').pending.length === 0 && cleanBox([], 'u1').pending.length === 0, 'contenu absurde : file vide, aucune erreur');
ok(cleanBox({ ...base, owner: 'autre' }, 'u1').pending.length === 0, 'la file d\'une AUTRE personne n\'est jamais lue');
const dirty = cleanBox({ v: 1, owner: 'u1', products: { at: 'pas une date', list: [] }, pending: [{ sale_id: 'ok-1', at: AT, lines: [{ product_id: 'a', name: 'A', qty: 1, price: 100 }], received: 100, total: 100, change: 0, count: 1 }, { sale_id: 'mauvais id!', at: AT, lines: [{ product_id: 'a', qty: 1 }] }, { sale_id: 'ok-1', at: AT, lines: [{ product_id: 'a', qty: 1 }] }, { sale_id: 'sans-ligne', at: AT, lines: [] }, null, 7], review: 'oups' }, 'u1');
ok(dirty.pending.length === 1 && dirty.pending[0].sale_id === 'ok-1' && dirty.pending[0].no === tempNo('ok-1') && dirty.products === null && dirty.review.length === 0, 'données abîmées : on garde ce qui est valide (identifiant lisible, lignes, date), le reste est ignoré, pas de doublon');
ok(!JSON.stringify(dirty).includes('NaN'), 'jamais de NaN');

// ---------- 11) Appareil : une file par personne, mémoire pleine ----------
const b1: OfflineBox = { ...emptyBox('u1'), pending: [s1] };
ok(D.saveBox(b1) && D.loadBox('u1').pending.length === 1 && D.loadBox('u1').pending[0].sale_id === 'sale-1', 'écrire puis relire la file : identique');
ok(D.loadBox('u2').pending.length === 0 && D.pendingCount('u1') === 1 && D.pendingCount('u2') === 0, 'une file PAR personne : u2 ne voit pas celle de u1');
ok(Object.keys(mem).filter(k => k.startsWith('df_pos_seller_box')).join() === 'df_pos_seller_box:u1', 'clé de stockage : df_pos_seller_box:<id>');
mem['df_pos_seller_box:u3'] = '{pas du json'; ok(D.loadBox('u3').pending.length === 0, 'fichier abîmé sur l\'appareil : file vide, pas d\'erreur');
quota = true; ok(D.saveBox(b1) === false, 'mémoire pleine ou refusée : saveBox le dit (la vente n\'est jamais annoncée « gardée » à tort)'); quota = false;
ok(D.saveBox(emptyBox('')) === false, 'sans identifiant de personne : rien n\'est écrit');
D.saveSellerMe({ id: 'v1', role: 'seller', name: 'Rina' }); ok(D.loadSellerMe()?.name === 'Rina', 'identité du Vendeur gardée pour rouvrir sans réseau');
D.clearSellerMe(); ok(D.loadSellerMe() === null, 'identité effacée à la déconnexion');
D.saveSellerMe({ id: 'e1', role: 'admin', name: 'X' }); ok(D.loadSellerMe() === null, 'l\'identité d\'un responsable n\'est JAMAIS gardée par ce chemin');
mem['df_pos_seller_me'] = '{cassé'; ok(D.loadSellerMe() === null, 'identité abîmée : ignorée');

// ---------- 12) Garde-fous du code ----------
const off = read('src/utils/posSellerOffline.ts');
ok(!/localStorage|sessionStorage|indexedDB|fetch\(|from '\.\.\/db\//.test(off), 'règles pures : ni stockage, ni réseau, ni accès à la base');
const users: string[] = [];
const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = `${d}/${f.name}`; if (f.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f.name) && /df_pos_seller_box|df_pos_seller_me/.test(read(p))) users.push(p); } };
walk('src');
ok(users.join() === 'src/utils/posSellerDevice.ts', `seule porte vers le stockage local pour la file et l'identité : utils/posSellerDevice.ts (trouvé : ${users.join(', ')})`);
ok(!/pos-products|pos-sale|pos-sales/.test(read('src/utils/posSellerDevice.ts')), 'la porte du stockage ne fait aucun appel réseau');

console.log(`\n${n - failures}/${n} contrôles réussis`);
if (failures) process.exit(1);
