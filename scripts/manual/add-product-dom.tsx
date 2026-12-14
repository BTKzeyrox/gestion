// ESSAI MANUEL du formulaire « Nouveau produit » de la Caisse sur téléphone, dans un DOM simulé (jsdom) : le VRAI composant, un faux `visualViewport` (clavier qui s'ouvre et se ferme).
// Pas dans `check:all` : jsdom n'est pas une dépendance du projet. Lancer : npm run test:dom:add-product   (installe jsdom sans l'ajouter au projet).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { db } from '../../src/db/store';
import { PosSellerAddProduct } from '../../src/components/pos/PosSellerAddProduct';
import { cleanGrid } from '../../src/utils/zonePlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(db as any).posSellerZones = async () => ({ ok: true, status: 200, version: 1, grid: cleanGrid({ cols: 2, rows: 1, slots: ['home', 'zb'], zones: [{ id: 'home', name: 'Accueil' }, { id: 'zb', name: 'Cave' }] }) });
const sent: any[] = [];
(db as any).posProductAdd = async (b: any) => { sent.push(b); return { ok: true, status: 200 }; };

// téléphone : pas de souris (curseur « grossier »), donc finePointer() = faux
let fine = false; Object.defineProperty(window, 'matchMedia', { value: (q: string) => ({ matches: q.includes('pointer: fine') ? fine : false, media: q, addEventListener() {}, removeEventListener() {} }), configurable: true });

// faux visualViewport : le « clavier » réduit la zone visible
const listeners: Record<string, Array<() => void>> = {};
const vv: any = { height: 800, offsetTop: 0, addEventListener: (e: string, f: () => void) => { (listeners[e] ||= []).push(f); }, removeEventListener: (e: string, f: () => void) => { listeners[e] = (listeners[e] || []).filter(x => x !== f); } };
Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
let focused: Element | null = null; const origFocus = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function () { focused = this; origFocus.call(this); };
const scrolled: Element[] = []; (HTMLElement.prototype as any).scrollIntoView = function () { scrolled.push(this); };

const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
await act(async () => { root.render(<PosSellerAddProduct spaceName="Stockage 1" storageId="main" zoneProducts={[{ name: 'Sucre', zone_id: 'zb', zone_order: 2 }, { name: 'Sel', zone_id: 'zb', zone_order: 2 }, { name: 'Café', zone_id: 'zb' }, { name: 'Thé' }, { name: 'Huile', zone_id: 'zb', zone_order: 5 }]} onAdded={() => {}} onClose={() => {}} t={(fr: string) => fr} />); });
const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise(r => setTimeout(r, 5)); }); };
await flush();
const q = (s: string) => el.querySelector(s) as HTMLElement | null;
const box = () => q('[data-pos-add-product]') as HTMLElement;

ok(box().style.top === '0px' && box().style.height === '800px', 'sans clavier : la fenêtre occupe tout l\'écran visible');
ok(box().className.includes('items-start') && !box().className.includes('items-end'), 'la fenêtre est en HAUT (plus collée en bas)');
ok(focused === null, 'le clavier ne s\'ouvre pas tout seul : aucun champ n\'a le curseur à l\'ouverture');

// le clavier s'ouvre : la zone visible passe à 420 px
await act(async () => { vv.height = 420; vv.offsetTop = 0; (listeners.resize || []).forEach(f => f()); });
ok(box().style.height === '420px' && box().style.top === '0px', 'clavier ouvert : la fenêtre se réduit à la zone visible au-dessus du clavier (420 px)');
ok(!!q('[data-pos-add-footer]') && !!q('[data-pos-add-footer] [data-pos-add-save]') && !q('[data-pos-add-scroll]')!.contains(q('[data-pos-add-save]')), 'les boutons sont dans le pied de la fenêtre, hors de la partie qui défile : toujours visibles');
ok(q('[data-pos-add-scroll]')!.className.includes('overflow-y-auto') && q('[data-pos-add-sheet]')!.className.includes('max-h-full'), 'le contenu défile à l\'intérieur de la zone visible');
// iOS : la zone visible peut glisser
await act(async () => { vv.height = 420; vv.offsetTop = 64; (listeners.scroll || []).forEach(f => f()); });
ok(box().style.top === '64px', 'zone visible décalée (iOS) : la fenêtre suit');

// toucher un champ le ramène dans la zone visible
const price = q('[data-pos-add-price]') as HTMLInputElement;
scrolled.length = 0;
await act(async () => { price.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true })); });
await act(async () => { await new Promise(r => setTimeout(r, 350)); });
ok(scrolled.includes(price), 'toucher un champ : il est ramené dans la zone visible');

// une erreur ne force PAS le clavier
focused = null; scrolled.length = 0;
await act(async () => { (q('[data-pos-add-save]') as HTMLElement).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); await flush();
ok(!!q('[data-pos-add-error]') && focused === null && scrolled.includes(q('[data-pos-add-name]')!), 'nom vide : message, le champ est montré mais le curseur n\'y va pas (pas de clavier forcé)');

// remplir et enregistrer avec une zone
const set = async (e: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(e, v); e.dispatchEvent(new window.Event('input', { bubbles: true })); }); };
await set(q('[data-pos-add-name]') as HTMLInputElement, 'Riz'); await set(price, '2500'); await set(q('[data-pos-add-qty]') as HTMLInputElement, '12');
const sel = q('[data-zone-picker] select') as HTMLSelectElement;
ok(!!sel, 'le champ « Zone » est là (deux zones)');
const ordSel = q('[data-zone-order-select] select') as HTMLSelectElement;
ok(!!ordSel && !!q('[data-pos-add-zone-row]')?.contains(ordSel) && !!q('[data-pos-add-zone-row]')?.contains(sel), 'le choix du numéro est à côté de « Zone », sur la même rangée');
ok(Array.from(ordSel.options).map(o => o.textContent).join('|') === 'À la fin|1|2' && ordSel.value === '', 'numéros de la zone « Accueil » (1 produit) : « À la fin » choisi au départ, puis 1 et 2 (nombre de produits + 1)');
await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!.call(ordSel, '2'); ordSel.dispatchEvent(new window.Event('change', { bubbles: true })); });
ok(ordSel.value === '2', 'choisir un numéro');
await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'zb'); sel.dispatchEvent(new window.Event('change', { bubbles: true })); });
ok((q('[data-zone-order-select] select') as HTMLSelectElement).value === '' && Array.from((q('[data-zone-order-select] select') as HTMLSelectElement).options).map(o => o.textContent).join('|') === 'À la fin|1|2 · Sucre +1|3|4|5 · Huile', 'changer de zone : le numéro revient à « À la fin » et la liste est celle de la nouvelle zone (4 produits, numéros pris 2, 2 et 5 : on va jusqu\'à 5, le numéro 2 montre « Sucre » et +1 autre)');
await act(async () => { const o = q('[data-zone-order-select] select') as HTMLSelectElement; Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!.call(o, '1'); o.dispatchEvent(new window.Event('change', { bubbles: true })); });
await act(async () => { (q('[data-pos-add-another]') as HTMLElement).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); await flush();
ok(sent.length === 1 && sent[0].name === 'Riz' && sent[0].sell_price_ar === 2500 && sent[0].qty === 12 && sent[0].zone_id === 'zb' && sent[0].zone_order === 1, 'enregistrer : le produit part avec son prix, sa quantité, sa zone et son numéro');
ok((q('[data-zone-order-select] select') as HTMLSelectElement).value === '' && (q('[data-zone-picker] select') as HTMLSelectElement).value === 'zb', '« Enregistrer et ajouter un autre » : la zone reste, le numéro revient à « À la fin »');
ok(focused === null && (q('[data-pos-add-name]') as HTMLInputElement).value === '', '« Enregistrer et ajouter un autre » : champs vidés, le clavier ne se rouvre pas tout seul sur téléphone');

// le clavier se ferme
await act(async () => { vv.height = 800; vv.offsetTop = 0; (listeners.resize || []).forEach(f => f()); });
ok(box().style.height === '800px', 'clavier fermé : la fenêtre reprend tout l\'écran');

// ordinateur (souris) : le curseur va dans le champ en erreur, comme avant
fine = true; focused = null;
await act(async () => { (q('[data-pos-add-save]') as HTMLElement).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); await flush();
ok(focused === q('[data-pos-add-name]'), 'ordinateur avec souris : nom vide, le curseur va dans le champ (comportement inchangé)');
fine = false;

root.unmount();
ok((listeners.resize || []).length === 0 && (listeners.scroll || []).length === 0, 'fermer la fenêtre : les écouteurs de l\'écran sont retirés');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
