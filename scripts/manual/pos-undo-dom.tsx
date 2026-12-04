// ESSAI MANUEL de « Annuler cette vente » (C11.1) sur la VRAIE page Caisse (jsdom) : vente, bouton, confirmation, stock et argent exactement revenus, bouton qui disparaît au bout de 10 minutes (horloge et minuterie simulées), et la page n'est pas redessinée par ce bouton.
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-undo
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window.matchMedia = g.window.matchMedia || (() => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }));
g.matchMedia = g.window.matchMedia;
g.window.scrollTo = () => {}; g.scrollTo = () => {};
let net = 0; g.fetch = async () => { net++; throw new Error('RESEAU'); };
// horloge et minuteries simulées (on garde les vraies pour React, on capture seulement les longues : celle du bouton)
const T0 = 1_800_000_000_000; let fake = T0; Date.now = () => fake;
const realSetTimeout = g.setTimeout.bind(g); const long: { fn: () => void; ms: number; id: number; live: boolean }[] = []; let seq = 1000;
g.setTimeout = (fn: () => void, ms?: number, ...a: any[]) => { if ((ms ?? 0) > 60_000) { const o = { fn, ms: ms!, id: ++seq, live: true }; long.push(o); return o.id; } return realSetTimeout(fn, ms, ...a); };
const realClear = g.clearTimeout.bind(g); g.clearTimeout = (id: number) => { const o = long.find(x => x.id === id); if (o) { o.live = false; return; } realClear(id); };
localStorage.clear();

const { db } = await import('../../src/db/store');
const { AppProvider } = await import('../../src/context/AppContext');
const { ConfirmHost } = await import('../../src/components/ConfirmModal');
const { PosPage } = await import('../../src/views/admin/PosPage');
const S = await import('../../src/utils/stock');
const P = await import('../../src/utils/pos');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const norm = (s: string | null | undefined) => (s || '').replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();

db.enterDemo('admin');
let reads = 0;
const origP = db.getProducts.bind(db), origM = db.getStockMoves.bind(db);
(db as any).getProducts = () => { reads++; return origP(); };
(db as any).getStockMoves = () => origM(); // pas compté : le bouton lit les mouvements lui-même

const el = document.createElement('div'); document.body.appendChild(el);
const root = createRoot(el);
await act(async () => { root.render(<AppProvider><ConfirmHost /><PosPage /></AppProvider>); });
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const click = async (e: Element | null | undefined) => { if (!e) throw new Error('élément introuvable'); await act(async () => { (e as HTMLElement).click(); }); };
const btn = (re: RegExp) => [...document.querySelectorAll('button')].find(b => re.test(norm(b.textContent))) as HTMLElement | undefined;
const qty = (id: string) => S.quantities(origP(), origM()).get(id) || 0;
const netCash = () => db.getCash().reduce((t, c) => t + (c.kind === 'in' ? c.amount_ar : -c.amount_ar), 0);

// --- une vente ---
const card = document.querySelector('[data-pos-product]:not([disabled])') as HTMLElement;
const pid = card.getAttribute('data-pos-product')!;
const stock0 = qty(pid), cash0 = netCash(), moves0 = origM().length;
await click(card);
await click(btn(/^Encaisser/));
await click(q('[data-pos-exact]'));
await click(btn(/Valider la vente/));
ok(!!q('[data-pos-done]') && !!q('[data-pos-undo]'), 'après la vente : la bannière verte et le bouton « Annuler cette vente »');
const no1 = norm(q('[data-pos-done] b')?.textContent).replace('Vente ', '');
ok(qty(pid) === stock0 - 1 && netCash() > cash0, 'la vente a baissé le stock de 1 et fait entrer de l\'argent');
ok(long.filter(o => o.live).length === 1 && long[long.length - 1].ms > 590_000 && long[long.length - 1].ms <= 600_100, `UNE seule minuterie longue pour le bouton (${long.filter(o => o.live).length}, ~${Math.round(long[long.length - 1].ms / 1000)} s)`);

// --- annuler ---
await click(q('[data-pos-undo]'));
ok(!!document.querySelector('[role="dialog"]') && /Annuler la vente V-/.test(norm(document.querySelector('[role="dialog"]')!.textContent)), 'un toucher ouvre la confirmation « Annuler la vente V-… ? »');
ok(/sortent de la caisse/.test(norm(document.querySelector('[role="dialog"]')!.textContent)), 'la confirmation dit combien sortent de la caisse');
ok(qty(pid) === stock0 - 1, 'tant qu\'on n\'a pas confirmé : rien n\'est annulé');
await click([...document.querySelectorAll('[role="dialog"] button')].find(b => norm(b.textContent) === 'Annuler la vente'));
ok(qty(pid) === stock0, `confirmé : le stock est EXACTEMENT revenu (${qty(pid)} = ${stock0})`);
ok(netCash() === cash0, `l'argent aussi : la caisse est revenue au départ (${netCash()} = ${cash0})`);
ok(!q('[data-pos-undo]') && /annulée/.test(norm(q('[data-pos-undo-msg]')?.textContent)), 'le bouton est remplacé par « Vente … annulée · À rendre au client … »');
ok(P.listSales(origM()).find(s => s.no === no1)?.state === 'cancelled', 'la vente est « annulée » dans l\'historique (rien n\'est supprimé : les lignes de vente sont toujours là)');
ok(origM().length === moves0 + 2 && origM().some(m => m.type === 'out' && String(m.note).startsWith('Vente ' + no1)), 'l\'historique garde la vente ET son annulation (2 mouvements)');
const mv = origM().length; const again = db.returnSale(no1, [], 'cancel');
ok(!again.success && again.error === 'already' && origM().length === mv, 'annuler une 2e fois : refusé, rien d\'écrit');

// --- 2e vente : la fenêtre de 10 minutes ---
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await click(document.querySelector('[data-pos-product]:not([disabled])'));
await click(btn(/^Encaisser/)); await click(q('[data-pos-exact]')); await click(btn(/Valider la vente/));
const no2 = norm(q('[data-pos-done] b')?.textContent).replace('Vente ', '');
ok(no2 !== no1 && !!q('[data-pos-undo]'), 'deuxième vente : nouveau numéro, le bouton revient (pour CETTE vente)');
const timer = long.filter(o => o.live).pop()!;
fake = T0 + 9 * 60_000 + 59_000; await act(async () => {});
ok(!!q('[data-pos-undo]'), 'à 9 min 59 s : le bouton est encore là');
reads = 0; fake = T0 + 10 * 60_000 + 1000;
await act(async () => { timer.fn(); });
ok(!q('[data-pos-undo]'), 'à 10 minutes : la minuterie fait disparaître le bouton');
ok(reads === 0, `et la page Caisse n'a PAS été redessinée par cette minuterie (${reads} lecture de produits)`);
ok(!!q('[data-pos-done]'), 'la bannière de la vente reste (seul le bouton part)');
fake = T0;

// --- 3e vente : retournée en partie ailleurs ---
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await click(document.querySelector('[data-pos-product]:not([disabled])'));
await click(btn(/^Encaisser/)); await click(q('[data-pos-exact]')); await click(btn(/Valider la vente/));
const no3 = norm(q('[data-pos-done] b')?.textContent).replace('Vente ', '');
ok(!!q('[data-pos-undo]'), 'troisième vente : le bouton est là');
const line = P.listSales(origM()).find(s => s.no === no3)!.lines[0];
await act(async () => { db.returnSale(no3, [{ product_id: line.product_id, qty: 1 }], 'return'); });
ok(!q('[data-pos-undo]'), 'la vente est retournée ailleurs (Ventes du jour) : le bouton disparaît tout seul');

// --- fermer la bannière ---
await act(async () => { root.unmount(); });
ok(long.filter(o => o.live).length === 0, 'page fermée : plus aucune minuterie en attente (pas de fuite)');
ok(net === 0, `aucun appel réseau (${net})`);
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
