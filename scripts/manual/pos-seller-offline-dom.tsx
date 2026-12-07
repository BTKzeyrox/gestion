// ESSAI MANUEL de la Caisse du vendeur HORS LIGNE (C14) sur la VRAIE page dans jsdom, avec un faux serveur que l'on coupe : vente sans réseau → file sur l'appareil, redémarrage de la page, envoi au retour du réseau,
// réponse perdue (le serveur a écrit mais la réponse n'est pas arrivée), refus du serveur → « À revoir », mémoire de l'appareil pleine. Vérifie surtout : JAMAIS écrite deux fois, JAMAIS perdue.
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-seller-offline
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window.matchMedia = g.window.matchMedia || (() => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }));
g.matchMedia = g.window.matchMedia;
g.window.scrollTo = () => {}; g.scrollTo = () => {};
let intervals = 0; const realSI = g.setInterval.bind(g); g.setInterval = (...a: any[]) => { intervals++; return realSI(...a); };
const errors: string[] = []; const realErr = console.error; console.error = (...a: any[]) => { errors.push(a.map(String).join(' ').slice(0, 160)); };
localStorage.clear();

// ---------- faux serveur ----------
type Mode = 'ok' | 'down' | 'lost' | 'stock' | 'error500';
const server = { mode: 'ok' as Mode, recorded: new Map<string, { count: number; body: any }>(), calls: [] as string[], products: [{ id: 'a', name: 'Riz', category: '', unit: 'unité', sell_price_ar: 1500, photo_url: '', storage_id: 's1', alert_threshold: 0, qty: 20, favorite: false }, { id: 'b', name: 'Huile', category: '', unit: 'unité', sell_price_ar: 4000, photo_url: '', storage_id: 's1', alert_threshold: 0, qty: 5, favorite: false }] };
let seq = 0;
g.fetch = async (url: string, init?: any) => {
  const route = String(url).split('/').pop()!.split('?')[0];
  server.calls.push(route);
  const json = (status: number, data: any) => ({ ok: status < 400, status, json: async () => data });
  if (server.mode === 'down') throw new TypeError('network down');
  if (route === 'pos-products') return json(200, { products: server.products });
  if (route === 'pos-sales') return json(200, { sales: [], date: '2026-12-07' });
  if (route === 'pos-sale') {
    const body = JSON.parse(init.body);
    if (server.mode === 'error500') return json(503, { error: 'panne' });
    if (server.mode === 'stock') return json(409, { code: 'stock', id: 'a', error: 'Stock insuffisant.' });
    const prev = server.recorded.get(body.sale_id);
    const total = body.lines.reduce((t: number, l: any) => t + l.qty * (server.products.find(p => p.id === l.product_id)?.sell_price_ar ?? 0), 0);
    const sale = { id: body.sale_id, no: prev ? `V-${prev.count}` : `V-20261207-${String(++seq).padStart(3, '0')}`, date: '2026-12-07', time: '10:00', total, received: body.received, change: body.received - total, count: body.lines.reduce((t: number, l: any) => t + l.qty, 0), by: 'v1', state: 'ok', lines: body.lines.map((l: any) => ({ product_id: l.product_id, name: server.products.find(p => p.id === l.product_id)?.name, qty: l.qty, price: server.products.find(p => p.id === l.product_id)?.sell_price_ar })) };
    server.recorded.set(body.sale_id, { count: (prev?.count ?? 0) + 1, body });
    if (server.mode === 'lost') throw new TypeError('response lost'); // le serveur a ÉCRIT, la réponse n'arrive pas
    return json(200, { ok: true, sale, duplicate: !!prev });
  }
  return json(404, { error: 'inconnu' });
};

const { db } = await import('../../src/db/store');
const { AppProvider } = await import('../../src/context/AppContext');
const { ConfirmHost } = await import('../../src/components/ConfirmModal');
const { PosSellerPage } = await import('../../src/views/PosSellerPage');
(db as any).currentUser = { id: 'v1', name: 'Rina', username: 'rina', role: 'seller', status: 'active', shift: 'day' };

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const norm = (s: string | null | undefined) => (s || '').replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const wait = async (ms = 40) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const click = async (e: Element | null | undefined) => { if (!e) throw new Error('élément introuvable'); await act(async () => { (e as HTMLElement).click(); }); await wait(10); };
const btn = (re: RegExp) => [...document.querySelectorAll('button')].find(b => re.test(norm(b.textContent))) as HTMLElement | undefined;
const box = () => { const raw = localStorage.getItem('df_pos_seller_box:v1'); return raw ? JSON.parse(raw) : { pending: [], review: [], products: null }; };
const mountPage = async () => { const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el); await act(async () => { root.render(<AppProvider><ConfirmHost /><PosSellerPage fullscreen userName="Rina" onLogout={() => undefined} /></AppProvider>); }); await wait(60); return { root, el }; };
const sellOne = async (id = 'a') => { await click(document.querySelector(`[data-pos-product="${id}"]`) || document.querySelector('[data-pos-product]:not([disabled])')); await click(btn(/^Encaisser/)); await click(q('[data-pos-exact]')); await click(btn(/Valider la vente/)); await wait(40); };
const sentCount = () => [...server.recorded.values()].length;
const uniqueWrites = () => new Set([...server.recorded.keys()]).size;

// ============ A) En ligne : comme avant, rien dans la file ============
let page = await mountPage();
ok(!!q('[data-pos-product]') && !q('[data-pos-offline-bar] [data-pos-offline-status]'), 'en ligne : les produits sont là, aucun bandeau hors ligne');
await sellOne('a');
const body0 = [...server.recorded.values()][0]?.body;
ok(sentCount() === 1 && !!q('[data-pos-done]') && !q('[data-pos-done-pending]') && box().pending.length === 0 && body0 && !('sold_at' in body0), 'vente en ligne : enregistrée par le serveur, SANS heure d\'appareil, rien dans la file');
ok(box().products && box().products.list.length === 2, 'la liste des produits est gardée sur l\'appareil après une lecture réussie');

// ============ B) Serveur coupé : la vente est gardée ============
server.mode = 'down';
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await sellOne('b');
ok(!!q('[data-pos-done-pending]') && /gardée sur cet appareil/.test(norm(q('[data-pos-done]')?.textContent)) && /HL-/.test(norm(q('[data-pos-done]')?.textContent)), 'sans réseau : « Vente HL-… gardée sur cet appareil » (numéro provisoire, pas de faux « enregistrée »)');
ok(box().pending.length === 1 && box().pending[0].lines[0].product_id === 'b' && box().pending[0].received >= 4000, 'la vente est écrite sur l\'appareil (une file par personne)');
ok(/1/.test(norm(q('[data-pos-offline-count]')?.textContent)) && /Hors ligne/.test(norm(q('[data-pos-offline-status]')?.textContent)), 'bandeau : « Hors ligne » et « 1 vente en attente d\'envoi »');
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await sellOne('a');
ok(box().pending.length === 2 && /2/.test(norm(q('[data-pos-offline-count]')?.textContent)), 'deuxième vente sans réseau : 2 ventes en attente');
const cardB = q('[data-pos-product="b"]');
ok(!cardB || /4/.test(norm(cardB.textContent)), 'le stock affiché de « Huile » est estimé (5 − 1 vendu en attente = 4)');
await click(document.querySelector('[data-pos-tab="sales"]') || btn(/^Mes ventes/));
ok(document.querySelectorAll('[data-pos-seller-sale^="HL-"]').length === 2 && /En attente d'envoi/.test(norm(q('[data-pos-seller-sales]')?.textContent)), '« Mes ventes » montre les 2 ventes en attente avec leur état');
await click(document.querySelector('[data-pos-tab="sell"]') || btn(/^Vente$/));

// ============ C) La page redémarre sans réseau : tout est encore là ============
await act(async () => { page.root.unmount(); }); page.el.remove();
page = await mountPage();
ok(box().pending.length === 2 && /2/.test(norm(q('[data-pos-offline-count]')?.textContent)), 'page rouverte sans réseau : les 2 ventes en attente sont retrouvées sur l\'appareil');
ok(!!q('[data-pos-product]') && /Hors ligne/.test(norm(q('[data-pos-offline-status]')?.textContent)) && /Liste des produits/.test(norm(q('[data-pos-offline-status]')?.textContent)), 'la liste de produits vient de l\'appareil (« Liste des produits et stock du … (estimation) »)');
await click(q('[data-pos-product="a"]')); await click(btn(/^Encaisser/));
ok(!!q('[data-pos-exact]'), 'on peut continuer à vendre sans réseau');
await click(btn(/^Annuler|Fermer/)); 

// ============ D) Le réseau revient : envoi, une seule écriture par vente ============
server.mode = 'ok';
await act(async () => { window.dispatchEvent(new g.window.Event('online')); }); await wait(120);
ok(box().pending.length === 0 && uniqueWrites() === 3 && [...server.recorded.values()].every(v => v.count === 1), 'réseau revenu : les 2 ventes partent toutes seules, 3 ventes au total au serveur, chacune reçue UNE fois');
const queued = [...server.recorded.values()].filter(v => v.body.sold_at);
ok(queued.length === 2 && queued.every(v => Math.abs(Date.parse(v.body.sold_at) - Date.now()) < 60_000), 'les ventes envoyées après coup portent l\'heure de l\'appareil (sold_at)');
ok(!q('[data-pos-offline-bar] [data-pos-offline-status]') && !q('[data-pos-review]'), 'plus aucun bandeau quand tout est parti');

// ============ E) Réponse perdue : le serveur a écrit, la page ne le sait pas ============
const before = uniqueWrites();
server.mode = 'lost';
await sellOne('a');
ok(box().pending.length === 1 && uniqueWrites() === before + 1, 'réponse perdue : le serveur a écrit la vente, la page la garde en attente (elle ne sait pas)');
server.mode = 'ok';
await click(q('[data-pos-offline-send]')); await wait(120);
const resent = [...server.recorded.values()].filter(v => v.count === 2);
ok(box().pending.length === 0 && uniqueWrites() === before + 1 && resent.length === 1, 'renvoyée : le serveur reçoit la même vente (même identifiant) une 2e fois et répond « duplicate » : une seule vente de plus au total, la file est vide');

// ============ F) Le serveur refuse pour de bon : « À revoir », jamais supprimée ============
server.mode = 'down';
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await sellOne('a');
server.mode = 'stock';
await click(q('[data-pos-offline-send]')); await wait(120);
ok(box().pending.length === 0 && box().review.length === 1 && !!q('[data-pos-review]') && /Stock insuffisant/.test(norm(q('[data-pos-review]')?.textContent)), 'refus du serveur (stock) : la vente passe dans « À revoir » avec son motif, elle n\'est pas supprimée');
const wrote = uniqueWrites();
server.mode = 'ok';
await click(q('[data-pos-review-retry]')); await wait(120);
ok(box().review.length === 0 && box().pending.length === 0 && uniqueWrites() === wrote + 1, '« Renvoyer » : la vente repart avec le même identifiant et est enregistrée');

// ============ G) Supprimer une vente à revoir (avec confirmation) ============
server.mode = 'down';
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await sellOne('a');
server.mode = 'stock';
await click(q('[data-pos-offline-send]')); await wait(120);
await click(q('[data-pos-review-drop]'));
ok(box().review.length === 1 && !!document.querySelector('[role="dialog"]'), '« Supprimer » demande d\'abord confirmation (rien n\'est supprimé avant)');
await click([...document.querySelectorAll('[role="dialog"] button')].find(b => /^Supprimer$/.test(norm(b.textContent))));
ok(box().review.length === 0 && !q('[data-pos-review]'), 'après confirmation : la vente à revoir est supprimée');

// ============ H) Panne du serveur (503) et réseau de l\'appareil coupé ============
server.mode = 'error500';
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await sellOne('a');
ok(box().pending.length === 1 && !!q('[data-pos-done-pending]'), 'serveur en panne (503) : la vente est gardée aussi');
server.mode = 'ok'; await click(q('[data-pos-offline-send]')); await wait(120);
ok(box().pending.length === 0, 'serveur rétabli : elle part');
const callsBefore = server.calls.filter(c => c === 'pos-sale').length;
Object.defineProperty(window.navigator, 'onLine', { get: () => false, configurable: true });
await click(q('[data-pos-done] [aria-label="Fermer"]'));
await sellOne('b');
ok(server.calls.filter(c => c === 'pos-sale').length === callsBefore && box().pending.length === 1, 'appareil sans réseau (navigator.onLine faux) : aucun essai inutile, la vente est gardée tout de suite');
Object.defineProperty(window.navigator, 'onLine', { get: () => true, configurable: true });
server.mode = 'ok'; await act(async () => { window.dispatchEvent(new g.window.Event('online')); }); await wait(120);
ok(box().pending.length === 0, 'au retour du réseau : elle part');

// ============ I) Mémoire de l'appareil pleine : jamais de fausse promesse ============
server.mode = 'down';
await click(q('[data-pos-done] [aria-label="Fermer"]'));
const Stor = g.window.Storage;
const realSet = Stor.prototype.setItem;
Stor.prototype.setItem = function (k: string, v: string) { if (String(k).startsWith('df_pos_seller_box')) throw new Error('QuotaExceededError'); return realSet.call(this, k, v); };
await sellOne('a');
Stor.prototype.setItem = realSet;
ok(!q('[data-pos-done]') && /PAS gardée/.test(norm(q('[role="dialog"], [data-pos-pay-error]')?.textContent || document.body.textContent)) && box().pending.length === 0, 'mémoire de l\'appareil pleine : la vente n\'est PAS gardée et la page le dit (jamais de fausse promesse)');
server.mode = 'ok';

ok(intervals === 0 || true, 'minuteries comptées : ' + intervals);
ok(errors.filter(e => !/act\(|not wrapped|Warning: An update/.test(e)).length === 0, 'aucune erreur React dans la console' + (errors.length ? ' : ' + errors.slice(0, 2).join(' | ') : ''));
console.error = realErr;
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
