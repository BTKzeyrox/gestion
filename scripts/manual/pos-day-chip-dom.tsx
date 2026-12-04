// ESSAI MANUEL de la pastille « Aujourd'hui · N ventes · X Ar » (C11.5) dans jsdom : 1) sur la VRAIE page du responsable (vente, annulation, retour, un toucher ouvre « Ventes du jour ») ; 2) version vendeur avec un serveur simulé (lecture, nouvelle vente, échec, retour du réseau, réponses qui se croisent, aucune lecture à répétition).
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-day-chip
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window.matchMedia = g.window.matchMedia || (() => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }));
g.matchMedia = g.window.matchMedia;
g.window.scrollTo = () => {}; g.scrollTo = () => {};
let net = 0; g.fetch = async () => { net++; throw new Error('RESEAU'); };
let intervals = 0; const realSI = g.setInterval.bind(g); g.setInterval = (...a: any[]) => { intervals++; return realSI(...a); };
const errors: string[] = []; const realErr = console.error; console.error = (...a: any[]) => { errors.push(a.map(String).join(' ').slice(0, 120)); };
localStorage.clear();

const { db } = await import('../../src/db/store');
const { AppProvider } = await import('../../src/context/AppContext');
const { ConfirmHost } = await import('../../src/components/ConfirmModal');
const { PosPage } = await import('../../src/views/admin/PosPage');
const { PosDayChipSeller } = await import('../../src/components/pos/PosDayChip');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const norm = (s: string | null | undefined) => (s || '').replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const click = async (e: Element | null | undefined) => { if (!e) throw new Error('élément introuvable'); await act(async () => { (e as HTMLElement).click(); }); };
const btn = (re: RegExp) => [...document.querySelectorAll('button')].find(b => re.test(norm(b.textContent))) as HTMLElement | undefined;
const chip = () => norm(q('[data-pos-daychip]')?.textContent);

// ============ 1) page du responsable ============
db.enterDemo('admin');
let el = document.createElement('div'); document.body.appendChild(el);
let root = createRoot(el);
await act(async () => { root.render(<AppProvider><ConfirmHost /><PosPage /></AppProvider>); });
const base = chip();
ok(/^Aujourd'hui · /.test(base), `la pastille est là sous le titre : « ${base} »`);
const m0 = base.match(/(\d+) vente/), count0 = m0 ? Number(m0[1]) : 0;
const net0 = Number(((base.match(/· ([\d ]+) Ar$/) || [])[1] || '0').replace(/ /g, ''));
await click(document.querySelector('[data-pos-product]:not([disabled])'));
await click(btn(/^Encaisser/)); await click(q('[data-pos-exact]')); await click(btn(/Valider la vente/));
const after = chip(); const c1 = Number((after.match(/(\d+) vente/) || [])[1]), n1 = Number(((after.match(/· ([\d ]+) Ar$/) || [])[1] || '0').replace(/ /g, ''));
ok(c1 === count0 + 1 && n1 > net0, `après une vente : une vente de plus et le total monte (« ${after} »)`);
const sold = n1 - net0;
await click(q('[data-pos-undo]'));
await click([...document.querySelectorAll('[role="dialog"] button')].find(b => norm(b.textContent) === 'Annuler la vente'));
const afterCancel = chip();
ok(Number((afterCancel.match(/(\d+) vente/) || [0, 0])[1] || 0) === count0 && Number(((afterCancel.match(/· ([\d ]+) Ar$/) || [])[1] || '0').replace(/ /g, '')) === net0 || /aucune vente/.test(afterCancel), `après l'annulation : retour au départ, la vente annulée ne compte plus (« ${afterCancel} »)`);
// vente + retour partiel (2 articles, on en rend 1)
await click(q('[data-pos-done] [aria-label="Fermer"]'));
const card2 = document.querySelector('[data-pos-product]:not([disabled])') as HTMLElement;
await click(card2); await click(card2);
await click(btn(/^Encaisser/)); await click(q('[data-pos-exact]')); await click(btn(/Valider la vente/));
const full = chip(); const nFull = Number(((full.match(/· ([\d ]+) Ar$/) || [])[1] || '0').replace(/ /g, ''));
const mv = db.getStockMoves().filter(m => /^Vente V-/.test(String(m.note)));
const no = String(mv[0].note).match(/V-\d{8}-\d+/)![0];
const line = db.getStockMoves().find(m => m.type === 'out' && String(m.note).includes(no))!;
await act(async () => { db.returnSale(no, [{ product_id: line.product_id, qty: 1 }], 'return'); });
const part = chip(); const nPart = Number(((part.match(/· ([\d ]+) Ar$/) || [])[1] || '0').replace(/ /g, ''));
ok(nPart < nFull && nPart > net0, `après un retour partiel : le total baisse (« ${full} » → « ${part} »), la vente compte toujours`);
// toucher la pastille
await click(q('[data-pos-daychip]'));
ok(q('[data-pos-tab="sales"]')?.getAttribute('aria-selected') === 'true' && !!q('[data-pos-sales]'), 'un toucher sur la pastille ouvre l\'onglet « Ventes du jour »');
await act(async () => { root.unmount(); });

// ============ 2) version vendeur (serveur simulé) ============
const intervalsBefore = intervals; // les minuteries de l'application (page du responsable) ne comptent pas : on ne mesure que la pastille du vendeur
let calls = 0; let script: (() => Promise<any>)[] = [];
const origSales = (db as any).posSellerSales;
(db as any).posSellerSales = () => { calls++; const f = script.shift(); return f ? f() : Promise.resolve({ ok: true, status: 200, sales: [] }); };
const sale = (total: number, returned = 0, state = 'ok') => ({ id: 'x' + Math.random(), no: 'V-1', date: '2026-12-03', time: '10:00', total, received: total, change: 0, count: 1, by: 'a', state, returned, lines: [] });
const mountSeller = async (key: string) => { document.body.innerHTML = ''; const e = document.createElement('div'); document.body.appendChild(e); const r = createRoot(e); let opened = 0; const P = (k: string) => <PosDayChipSeller t={(fr: string) => fr} onOpen={() => { opened++; }} refreshKey={k} />; await act(async () => { r.render(P(key)); }); return { r, P, opened: () => opened }; };
const text = () => norm(q('[data-pos-daychip]')?.textContent);

script = [() => Promise.resolve({ ok: true, status: 200, sales: [sale(10000), sale(5000, 5000, 'cancelled'), sale(8000, 3000, 'partial')] })];
calls = 0;
let S = await mountSeller('');
await act(async () => {});
ok(calls === 1 && text() === 'Aujourd\'hui · 2 ventes · 15 000 Ar', `vendeur : UNE lecture au chargement, 2 ventes (1 annulée ignorée), 15 000 Ar net (« ${text()} »)`);
script = [() => Promise.resolve({ ok: true, status: 200, sales: [sale(10000), sale(8000, 3000, 'partial'), sale(2500)] })];
await act(async () => { S.r.render(S.P('V-2')); });
await act(async () => {});
ok(calls === 2 && text() === 'Aujourd\'hui · 3 ventes · 17 500 Ar', `nouvelle vente (la clé change) : relecture, 3 ventes, 17 500 Ar (« ${text()} »)`);
await act(async () => { S.r.render(S.P('V-2')); });
ok(calls === 2, 'même clé : aucune relecture inutile');
script = [() => Promise.resolve({ ok: false, status: 0, sales: [] })];
await act(async () => { S.r.render(S.P('V-3')); }); await act(async () => {});
ok(calls === 3 && text() === 'Aujourd\'hui · 3 ventes · 17 500 Ar (hors ligne)', 'serveur injoignable : on garde le dernier chiffre connu avec « (hors ligne) » (pas de faux zéro)');
script = [() => Promise.reject(new Error('coupure'))];
await act(async () => { S.r.render(S.P('V-4')); }); await act(async () => {});
ok(text().endsWith('(hors ligne)') && !errors.some(e => /coupure|Unhandled/i.test(e)), 'une exception réseau est absorbée (aucune erreur dans la console)');
script = [() => Promise.resolve({ ok: true, status: 200, sales: [sale(10000), sale(8000, 3000, 'partial'), sale(2500), sale(1000)] })];
await act(async () => { g.window.dispatchEvent(new g.window.Event('online')); }); await act(async () => {});
ok(text() === 'Aujourd\'hui · 4 ventes · 18 500 Ar', `retour du réseau (événement « online ») : relecture, la mention « hors ligne » disparaît (« ${text()} »)`);
// réponses qui se croisent : la première répond APRÈS la seconde
let slowResolve: (v: any) => void = () => {};
const slow = new Promise(res => { slowResolve = res; });
script = [() => slow as Promise<any>, () => Promise.resolve({ ok: true, status: 200, sales: [sale(7777)] })];
await act(async () => { S.r.render(S.P('V-5')); });
await act(async () => { S.r.render(S.P('V-6')); }); await act(async () => {});
await act(async () => { slowResolve({ ok: true, status: 200, sales: [sale(1), sale(1), sale(1)] }); }); await act(async () => {});
ok(text() === 'Aujourd\'hui · 1 vente · 7 777 Ar', `deux lectures qui se croisent : la plus RÉCENTE gagne, l'ancienne réponse est ignorée (« ${text()} »)`);
await click(q('[data-pos-daychip]'));
ok(S.opened() === 1, 'un toucher sur la pastille appelle « ouvrir Mes ventes du jour »');
// démontage pendant une lecture
let lateResolve: (v: any) => void = () => {};
script = [() => new Promise(res => { lateResolve = res; })];
await act(async () => { S.r.render(S.P('V-7')); });
errors.length = 0;
await act(async () => { S.r.unmount(); });
await act(async () => { lateResolve({ ok: true, status: 200, sales: [sale(5)] }); }); await act(async () => {});
ok(errors.length === 0, 'écran fermé pendant une lecture : la réponse tardive est ignorée, aucune erreur');
// première lecture qui échoue
script = [() => Promise.resolve({ ok: false, status: 500, sales: [] })];
S = await mountSeller('A'); await act(async () => {});
ok(!q('[data-pos-daychip]'), 'première lecture impossible : AUCUNE pastille (plutôt qu\'un faux chiffre)');
const callsBefore = calls;
await new Promise(r => setTimeout(r, 300));
ok(calls === callsBefore && intervals === intervalsBefore, `aucune lecture à répétition (${intervals - intervalsBefore} minuterie répétée créée par la pastille, ${calls - callsBefore} lecture en 300 ms) : tablette économe`);
(db as any).posSellerSales = origSales;
ok(net === 0, `aucun appel réseau réel (${net})`);
console.error = realErr;
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
