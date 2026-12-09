// ESSAI MANUEL « Changer de compte » (admin) sur les VRAIS écrans dans jsdom, avec un faux serveur : carte des Réglages → confirmation → écran plein du Vendeur avec sa barre → « Revenir à mon compte admin ».
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:switch-account
import React, { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window.matchMedia = g.window.matchMedia || (() => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }));
g.matchMedia = g.window.matchMedia; g.window.scrollTo = () => {}; g.scrollTo = () => {};
localStorage.clear();
const adminUser = { id: 'adm', name: 'Chef', username: 'chef', role: 'admin', status: 'active', shift: 'day' };
const sellerUser = { id: 'v1', name: 'Rina', username: 'rina', role: 'seller', status: 'active', shift: 'day' };
const empUser = { id: 'e1', name: 'Jo', username: 'jo', role: 'employee', status: 'active', shift: 'day' };
const blocked = { id: 'bl', name: 'Bloque', username: 'bloque', role: 'seller', status: 'blocked', shift: 'day' };
const other = { id: 'ad2', name: 'Chef2', username: 'chef2', role: 'admin', status: 'active', shift: 'day' };
const logouts: string[] = []; let actingAs: any = sellerUser;
g.fetch = async (url: string, init?: any) => {
  const route = String(url).split('/').pop()!.split('?')[0];
  const auth = String(init?.headers?.Authorization || '').replace('Bearer ', '');
  const json = (status: number, data: any) => ({ ok: status < 400, status, json: async () => data });
  if (route === 'login') return json(200, { token: 'TOK-ADM', user: adminUser });
  if (route === 'logout') { logouts.push(auth); return json(200, { ok: true }); }
  if (route === 'switch-account') { actingAs = JSON.parse(init.body).user_id === 'e1' ? empUser : sellerUser; return json(200, { token: 'TOK-ACT', user: actingAs, by: 'adm', expires_ms: 12 * 3600_000 }); }
  if (route === 'state') { const who = auth === 'TOK-ADM' ? adminUser : auth === 'TOK-ACT' ? actingAs : null; if (!who) return json(401, { error: 'x' }); return json(200, { collections: who.role === 'admin' ? { users: { changed: [adminUser, sellerUser, empUser, blocked, other], ids: ['adm', 'v1', 'e1', 'bl', 'ad2'] } } : {}, serverTime: new Date().toISOString(), me: who }); }
  if (route === 'pos-products') return json(200, { products: [] });
  if (route === 'pos-sales') return json(200, { sales: [], date: '2026-12-07' });
  return json(404, { error: 'inconnu' });
};
const { db } = await import('../../src/db/store');
const { AppProvider } = await import('../../src/context/AppContext');
const { ConfirmHost } = await import('../../src/components/ConfirmModal');
const { SwitchAccountCard } = await import('../../src/components/SwitchAccountCard');
const { ActingPill } = await import('../../src/components/ActingBar');
const { SellerApp } = await import('../../src/views/SellerApp');
const { isSellerRole } = await import('../../src/utils/posSeller');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const norm = (s: string | null | undefined) => (s || '').replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const wait = async (ms = 50) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const click = async (e: Element | null | undefined) => { if (!e) throw new Error('élément introuvable'); await act(async () => { (e as HTMLElement).click(); }); await wait(60); };
// Comme Root : l'écran plein du Vendeur, ou l'application (ici : la carte des Réglages), plus la pastille
const Harness: React.FC = () => { const [, f] = useState(0); useEffect(() => db.subscribe(() => f(x => x + 1)), []); return <AppProvider>{isSellerRole(db.getCurrentUser()) ? <SellerApp /> : <><ConfirmHost /><SwitchAccountCard /></>}<ActingPill /></AppProvider>; }; // comme Root : chaque écran monte SA boîte de confirmation

await db.login('chef', 'x'); await wait(80);
const el = document.createElement('div'); document.body.appendChild(el);
await act(async () => { createRoot(el).render(<Harness />); }); await wait(80);

const rows = [...document.querySelectorAll('[data-switch-user]')].map(r => (r as HTMLElement).dataset.switchUser);
ok(!!q('[data-switch-account]') && rows.join() === 'v1,e1', 'admin : la carte « Changer de compte » liste le vendeur et l\'opérateur (ni autre admin, ni compte bloqué, ni soi)');
ok(!q('[data-acting-pill]') && !q('[data-acting-bar]'), 'sur son propre compte : ni barre ni pastille');
await click(q('[data-switch-user="v1"] button'));
ok(!!document.querySelector('[role="dialog"]') && /au nom de ce compte/.test(norm(document.querySelector('[role="dialog"]')?.textContent)) && /journal d'audit/.test(norm(document.querySelector('[role="dialog"]')?.textContent)) && db.getCurrentUser()?.id === 'adm', 'un clic ouvre une confirmation claire (au nom de ce compte, journal d\'audit) : rien n\'est changé avant de confirmer');
await click([...document.querySelectorAll('[role="dialog"] button')].find(b => /Passer sur ce compte/.test(norm(b.textContent))));
await wait(150);
ok(db.getCurrentUser()?.id === 'v1' && !!q('[data-seller-app]'), 'confirmé : l\'écran plein du Vendeur s\'ouvre, sans mot de passe ni déconnexion');
ok(!!q('[data-acting-bar]') && /Rina/.test(norm(q('[data-acting-bar]')?.textContent)) && /Revenir à mon compte admin/.test(norm(q('[data-acting-bar]')?.textContent)) && !q('[data-acting-pill]'), 'le Vendeur voit « Vous êtes sur le compte de Rina » et « Revenir à mon compte admin » (la pastille laisse la place à la barre)');
ok(logouts.length === 0, 'aucune déconnexion envoyée au serveur');
await click(q('[data-acting-bar] [data-acting-return]')); await wait(150);
ok(db.getCurrentUser()?.id === 'adm' && !!q('[data-switch-account]') && !q('[data-seller-app]') && !q('[data-acting-bar]'), 'un clic sur « Revenir à mon compte admin » : l\'admin est de retour sur la carte des Réglages');

// compte opérateur : l'application complète (ici la carte), avec la pastille flottante
await click(q('[data-switch-user="e1"] button')); await click([...document.querySelectorAll('[role="dialog"] button')].find(b => /Passer sur ce compte/.test(norm(b.textContent)))); await wait(150);
ok(db.getCurrentUser()?.id === 'e1' && !q('[data-seller-app]') && !q('[data-switch-account]') && !!q('[data-acting-pill]') && /Jo/.test(norm(q('[data-acting-pill]')?.textContent)), 'sur un compte opérateur : pas de carte « Changer de compte », une pastille « Admin · Jo » reste visible');
await click(q('[data-acting-pill]')); await wait(150);
ok(db.getCurrentUser()?.id === 'adm' && !!q('[data-switch-account]') && !q('[data-acting-pill]'), 'un clic sur la pastille : retour à l\'admin');
// déconnexion pendant un passage
await click(q('[data-switch-user="v1"] button')); await click([...document.querySelectorAll('[role="dialog"] button')].find(b => /Passer sur ce compte/.test(norm(b.textContent)))); await wait(150);
await act(async () => { db.logout(); }); await wait(100);
ok(logouts[logouts.length - 1] === 'TOK-ADM' && db.getCurrentUser() === null && !q('[data-acting-bar]') && !q('[data-acting-pill]'), 'déconnexion pendant un passage : le serveur reçoit celle de l\'ADMIN, plus rien d\'« emprunté » à l\'écran');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
