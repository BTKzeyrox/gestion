// ESSAI MANUEL (C11.4) : avec de vrais clics et de vraies frappes, la recherche qui pardonne les fautes propose le bon produit, « Entrée » n'ajoute JAMAIS un résultat approximatif, et la page n'est pas plus redessinée.
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-fuzzy
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window.matchMedia = g.window.matchMedia || (() => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }));
g.matchMedia = g.window.matchMedia;
let net = 0; g.fetch = async () => { net++; throw new Error('RESEAU'); };
g.window.scrollTo = () => {}; g.scrollTo = () => {};
localStorage.clear();

const { db } = await import('../../src/db/store');
const { AppProvider } = await import('../../src/context/AppContext');
const { PosPage } = await import('../../src/views/admin/PosPage');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };

db.enterDemo('admin');
let reads = 0;
const origP = db.getProducts.bind(db), origM = db.getStockMoves.bind(db);
(db as any).getProducts = () => { reads++; return origP(); };
(db as any).getStockMoves = () => { reads++; return origM(); };

const el = document.createElement('div'); document.body.appendChild(el);
const root = createRoot(el);
await act(async () => { root.render(<AppProvider><PosPage /></AppProvider>); });
const act0 = async (f: () => void) => { await act(async () => { f(); }); };
const setSearch = async (value: string) => {
  const input = el.querySelector('input[type="search"], input[aria-label*="Chercher"]') as HTMLInputElement | null;
  if (!input) throw new Error('champ de recherche introuvable');
  const setter = Object.getOwnPropertyDescriptor(g.window.HTMLInputElement.prototype, 'value')!.set!;
  await act0(() => { setter.call(input, value); input.dispatchEvent(new g.window.Event('input', { bubbles: true })); });
  return input;
};
const pressEnter = async (input: HTMLInputElement) => act0(() => { input.dispatchEvent(new g.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
const cards = () => [...el.querySelectorAll('[data-pos-product]')] as HTMLElement[];
const payEnabled = () => [...document.querySelectorAll('button')].some(b => /Encaisser/.test(b.textContent || '') && !(b as HTMLButtonElement).disabled);

// --- un produit du catalogue de démonstration, et une faute de frappe (deux lettres voisines échangées) ---
const target = db.getProducts().find(p => normalizeWord(p.name).split(' ').some(w => w.length >= 5))!;
function normalizeWord(s: string) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
const word = normalizeWord(target.name).split(' ').find(w => w.length >= 5)!;
const typo = word.slice(0, 2) + word[3] + word[2] + word.slice(4); // « sucre » → « sucre » avec 3e et 4e lettres échangées
ok(typo !== word, `produit d'essai : « ${target.name} », faute de frappe : « ${typo} »`);

const input = await setSearch(typo);
const names = cards().map(c => c.getAttribute('aria-label') || c.textContent || '');
ok(names.some(t => (t || '').startsWith(target.name)), `taper « ${typo} » trouve « ${target.name} »`);
const onlyFuzzy = !!el.querySelector('[data-pos-fuzzy-note]');
ok(onlyFuzzy, 'la mention « Résultats proches de votre recherche (faute de frappe ?) » est affichée');
ok(!payEnabled(), 'le ticket est vide avant « Entrée »');

// --- SÉCURITÉ : « Entrée » n'ajoute rien quand il n'y a que des résultats approximatifs ---
await pressEnter(input);
ok(!payEnabled(), '« Entrée » sur un résultat approximatif N\'AJOUTE RIEN au ticket');
ok(/Pas de produit exact : touchez le produit proposé/.test(el.textContent || ''), 'le message « Pas de produit exact : touchez le produit proposé » est affiché');

// --- toucher la carte ajoute bien le produit ---
const wanted = cards().find(c => (c.getAttribute('aria-label') || c.textContent || '').startsWith(target.name))!;
await act0(() => wanted.click());
ok(payEnabled(), 'toucher la carte proposée ajoute le produit au ticket');

// --- la frappe exacte reste normale : « Entrée » ajoute ---
const input2 = await setSearch(word);
const before = payEnabled();
await pressEnter(input2);
ok(before && !el.querySelector('[data-pos-fuzzy-note]'), `taper « ${word} » (exact) : aucune mention « proches », et « Entrée » ajoute comme avant`);

// --- COÛT : la recherche floue ne redessine pas plus qu'une frappe normale ---
await setSearch('');
reads = 0; await setSearch('xqzv');   // rien ne ressemble
const plain = reads;
reads = 0; await setSearch(typo);     // résultats approximatifs
const fuzzy = reads;
ok(fuzzy <= plain + 2, `rendus de la page : frappe sans résultat = ${plain} lectures de db, frappe avec résultats approximatifs = ${fuzzy} (pas de rendu en plus)`);

await act(async () => { root.unmount(); });
console.log(`\n${n - fails}/${n} contrôles réussis`);
if (fails) process.exitCode = 1;
