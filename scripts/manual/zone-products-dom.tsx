// ESSAI MANUEL de « Produits de la zone » (Réglages → Zones → Modifier) dans un DOM simulé (jsdom) : le VRAI composant PosZonePlanEditor, de VRAIS clics.
// Le serveur est simulé (route pos-zone-assign : tout ou rien, réseau coupé). Pas dans `check:all` : jsdom n'est pas une dépendance du projet.
// Lancer : npm run test:dom:zone-products   (installe jsdom sans l'ajouter au projet).
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { db } from '../../src/db/store';
import { PosZonePlanEditor } from '../../src/components/pos/PosZonePlanEditor';
import { cleanGrid } from '../../src/utils/zonePlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
localStorage.clear();

const grid = cleanGrid({ cols: 2, rows: 1, slots: ['home', 'z1'], zones: [{ id: 'home', name: 'Accueil', color: '#F4D35E', status: 'active' }, { id: 'z1', name: 'Cave', color: '#C8B6FF', status: 'active' }] });
let online = true; const calls: any[][] = [];
const srv: any[] = [{ id: 'p1', name: 'Riz', zone_id: 'z1' }, { id: 'p2', name: 'Huile', zone_id: 'z1', zone_order: 2 }, { id: 'p3', name: 'Sucre', zone_id: 'z1' }, { id: 'p4', name: 'Pain' }];
(db as any).posSellerZones = async () => ({ ok: true, status: 200, grid, version: 1 });
(db as any).posZoneAssign = async (_s: string, items: any[]) => {
  calls.push(items);
  if (!online) return { ok: false, status: 0, count: 0 };
  for (const it of items) {
    const p = srv.find(x => x.id === it.product_id)!;
    if (it.zone_id !== undefined) { if (it.zone_id === null || it.zone_id === 'home') delete p.zone_id; else p.zone_id = it.zone_id; }
    if (it.order !== undefined) { if (!it.order) delete p.zone_order; else p.zone_order = it.order; }
  }
  return { ok: true, status: 200, count: items.length };
};
let reloads = 0;
function Host() {
  const [list, setList] = useState(srv.map(p => ({ ...p })));
  return <PosZonePlanEditor storageId="s2" storageName="Gargotte" products={list} onOpenZone={() => undefined} onAssigned={() => { reloads++; setList(srv.map(p => ({ ...p }))); }} t={(fr: string) => fr} />;
}
const el = document.createElement('div'); document.body.appendChild(el);
await act(async () => { createRoot(el).render(<Host />); });
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 5)); }); };
const q = (s: string) => el.querySelector(s) as HTMLElement | null;
const qa = (s: string) => Array.from(el.querySelectorAll(s)) as HTMLElement[];
const click = async (e: HTMLElement | null) => { if (!e) throw new Error('élément introuvable'); await act(async () => { e.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); await flush(); };
const type = async (e: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(e, v); }); };
const blur = async (e: HTMLElement) => { await act(async () => { e.dispatchEvent(new window.FocusEvent('blur', { bubbles: false })); e.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })); }); await flush(); };
const choose = async (s: HTMLSelectElement, v: string) => { await act(async () => { s.value = v; s.dispatchEvent(new window.Event('change', { bubbles: true })); }); await flush(); };
const rows = () => qa('[data-pos-zone-product]').map(r => r.getAttribute('data-pos-zone-product'));
const row = (id: string) => q(`[data-pos-zone-product="${id}"]`)!;
const numberOf = (id: string) => row(id).querySelector('[data-pos-zone-order]') as HTMLInputElement;
const setNumber = async (id: string, v: string) => { await type(numberOf(id), v); await blur(numberOf(id)); };
const last = () => calls[calls.length - 1];
await flush();

// ---- ouvrir la liste ----
await click(q('[data-pos-zone-mode="edit"]'));
ok(q('[data-pos-zone-products]') === null, 'avant de choisir une zone : pas de « Produits de la zone »');
await click(q('[data-pos-zone-tile="z1"]'));
ok(q('[data-pos-zone-products]') !== null && qa('[data-pos-zone-product]').length === 0, 'zone choisie : le panneau est là, la liste est fermée');
await click(q('[data-pos-zone-products-toggle]'));
ok(rows().join() === 'p2,p1,p3', 'liste : les numérotés d\'abord (Huile n°2), puis les autres par nom (Riz, Sucre) ; « Pain » (Accueil) n\'est pas là');

// ---- numéroter ----
await setNumber('p3', '1');
ok(calls.length === 1 && JSON.stringify(last()) === JSON.stringify([{ product_id: 'p3', order: 1 }]) && reloads === 1, 'numéro 1 sur « Sucre » : envoyé au serveur, la page recharge ses produits');
ok(rows().join() === 'p3,p2,p1', 'liste : « Sucre » n°1 passe en tête (1, 2, puis Riz sans numéro)');
for (const bad of ['0', '10000', 'abc', '1.5']) { const before = calls.length; await setNumber('p1', bad); ok(calls.length === before && q('[data-pos-zone-products-msg]') !== null, `numéro « ${bad} » : refusé avec un message, rien n'est envoyé`); }
await setNumber('p2', '2');
ok(calls.length === 1, 'même numéro qu\'avant : rien n\'est envoyé');
await setNumber('p2', '');
ok(JSON.stringify(last()) === JSON.stringify([{ product_id: 'p2', order: null }]) && rows().join() === 'p3,p2,p1', 'numéro effacé : envoyé (null) ; « Huile » retombe parmi les non numérotés (Huile avant Riz par nom)');

// ---- réseau coupé ----
online = false; const beforeOff = calls.length;
await setNumber('p1', '7');
ok(calls.length === beforeOff + 1 && q('[data-pos-zone-products-msg]')!.textContent!.includes('rien n\'a changé') && srv.find(p => p.id === 'p1')!.zone_order === undefined && reloads === 2, 'sans réseau : message « rien n\'a changé », rien n\'est modifié, pas de rechargement');
online = true;

// ---- déplacer un produit ----
const sel = (id: string) => row(id).querySelector('select') as HTMLSelectElement;
await choose(sel('p1'), 'home');
ok(JSON.stringify(last()) === JSON.stringify([{ product_id: 'p1', zone_id: 'home' }]) && rows().join() === 'p3,p2', 'zone changée sur « Riz » : envoyée, le produit quitte la liste de la zone');

// ---- plusieurs d'un coup ----
const bulk = () => q('[data-pos-zone-bulk] select') as HTMLSelectElement;
ok(bulk().disabled, 'plusieurs d\'un coup : le choix de zone est grisé tant que rien n\'est coché');
await click(row('p3').querySelector('input[type=checkbox]') as HTMLElement); await click(row('p2').querySelector('input[type=checkbox]') as HTMLElement);
ok(!bulk().disabled, 'deux produits cochés : le choix de zone est actif');
await choose(bulk(), 'home');
ok(JSON.stringify(last()) === JSON.stringify([{ product_id: 'p2', zone_id: 'home' }, { product_id: 'p3', zone_id: 'home' }]) || JSON.stringify(last()) === JSON.stringify([{ product_id: 'p3', zone_id: 'home' }, { product_id: 'p2', zone_id: 'home' }]), 'déplacer les cochés vers « Accueil » : UNE seule demande avec les deux produits');
ok(rows().length === 0 && q('[data-pos-zone-products]')!.textContent!.includes('Aucun produit'), 'la zone est maintenant vide : le message le dit');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
