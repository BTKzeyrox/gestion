// ESSAI MANUEL : appuyer sur les touches de la calculatrice NE REDESSINE PLUS la page Caisse (tablette de 2 Go), et l'état de la calculatrice reste partagé entre le panneau et la fenêtre « Encaisser ».
// Méthode : la page lit `db.getProducts()` et `db.getStockMoves()` à CHAQUE rendu ; on compte ces lectures pendant qu'on tape sur la calculatrice (0 = la page n'est pas redessinée) et, comme TÉMOIN, pendant qu'on ajoute un produit au ticket (> 0 = le compteur détecte bien un rendu de la page).
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-page-perf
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
const { calcSession } = await import('../../src/utils/posCalcSession');
const { calcInitial } = await import('../../src/utils/pos');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };

db.enterDemo('admin');
let reads = 0;
const origP = db.getProducts.bind(db), origM = db.getStockMoves.bind(db);
(db as any).getProducts = () => { reads++; return origP(); };
(db as any).getStockMoves = () => { reads++; return origM(); };

const el = document.createElement('div'); document.body.appendChild(el);
let root = createRoot(el);
const mount = async () => { await act(async () => { root.render(<AppProvider><PosPage /></AppProvider>); }); };
const LABEL: Record<string, string> = { '+': 'Plus', '-': 'Moins', '×': 'Multiplier', '÷': 'Diviser', '=': 'Égale', '%': 'Pourcentage', ',': 'Virgule', C: 'Tout effacer', '⌫': 'Effacer un chiffre' };
const press = async (scope: ParentNode, keys: string) => { for (const k of keys) { const b = scope.querySelector(`button[aria-label="${LABEL[k] || k}"]`) as HTMLElement; if (!b) throw new Error(`touche introuvable : ${k}`); await act(async () => { b.click(); }); } };
const display = (scope: ParentNode) => (scope.querySelector('[data-pos-calc-display]')?.textContent ?? '').trim();
const click = async (e: Element | null) => { if (!e) throw new Error('élément introuvable'); await act(async () => { (e as HTMLElement).click(); }); };
const panel = () => el.querySelector('[data-pos-calc-panel]') as HTMLElement | null;
const byText = (txt: RegExp) => [...document.querySelectorAll('button')].find(b => txt.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || ''))) as HTMLElement | undefined;

await mount();
ok(!!el.querySelector('[data-pos-product]') && !panel(), 'la page Caisse s\'affiche avec ses produits, calculatrice masquée');
await click(el.querySelector('[data-pos-calc-toggle]'));
ok(!!panel() && display(panel()!) === '0', 'bouton « Calculatrice » : le panneau s\'ouvre à 0');

// --- TÉMOIN : un vrai rendu de la page est bien compté ---
reads = 0;
await click(el.querySelector('[data-pos-product]:not([disabled])'));
const witness = reads;
ok(witness > 0, `témoin : ajouter un produit au ticket redessine la page (${witness} lectures) : le compteur fonctionne`);

// --- LE TEST : taper sur la calculatrice ---
reads = 0;
await press(panel()!, '2+3×4');
ok(display(panel()!) === '20', 'je tape 2 + 3 × 4 : 20 en direct');
await press(panel()!, '=C7×8÷2=');
ok(display(panel()!) === '28', 'puis 7 × 8 ÷ 2 = : 28');
ok(reads === 0, `26 touches pressées : la page Caisse n'a PAS été redessinée (${reads} lecture de db, témoin = ${witness})`);

// --- l'état reste partagé et retenu ---
await press(panel()!, 'C7');
await click(el.querySelector('[aria-label="Masquer la calculatrice"]'));
ok(!panel(), 'je masque la calculatrice');
await click(el.querySelector('[data-pos-calc-toggle]'));
ok(display(panel()!) === '7', 'je la réaffiche : le 7 est toujours là (état conservé)');

// --- partagé avec la fenêtre « Encaisser » ---
await press(panel()!, 'C2500+500');
const payBtn = [...document.querySelectorAll('button')].find(b => /Encaisser/.test(b.textContent || '') && !(b as HTMLButtonElement).disabled) as HTMLElement;
await click(payBtn);
const sheet = document.querySelector('[data-pos-pay]') as HTMLElement | null; // la fenêtre est un portail : hors de la page
ok(!!sheet && !panel(), 'fenêtre « Encaisser » ouverte ; le panneau flottant est masqué pendant ce temps');
const calcToggle = [...sheet!.querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') !== null && /alculat/i.test((b.textContent || '') + (b.getAttribute('aria-label') || '')));
await click(calcToggle || null);
ok(display(sheet!) === '3000', `la calculatrice de « Encaisser » montre 3000 : le calcul du panneau (2500 + 500) est repris, sans « = » (affiché : « ${display(sheet!)} »)`);
reads = 0;
await press(sheet!, '+1000');
ok(display(sheet!) === '4000' && reads === 0, 'dans « Encaisser » : + 1000 donne 4000 en direct, sans redessiner la page non plus');
await click(byText(/Utiliser comme montant reçu/) ?? null);
ok(!sheet!.querySelector('[data-pos-calc]'), '« Utiliser comme montant reçu » ferme la calculatrice de la fenêtre');
await click([...sheet!.querySelectorAll('button')].find(b => /Retour au ticket/.test(b.textContent || '')) || null);
ok(!document.querySelector('[data-pos-pay]'), '« Retour au ticket » ferme la fenêtre');
ok(!!panel(), 'le panneau flottant réapparaît tout seul (il était ouvert avant « Encaisser »)');
ok(!!panel() && display(panel()!) === '4000', 'retour au panneau : il montre le même état (4000) que la fenêtre');

// --- historique intact ---
await press(panel()!, 'C2+3=');
ok(/Historique \(\d+\)/.test(panel()!.querySelector('[data-pos-calc-history-toggle]')!.textContent || ''), 'l\'historique continue de se remplir avec « = »');

// --- quitter la Caisse remet à 0 ---
await act(async () => { root.unmount(); });
ok(JSON.stringify(calcSession.get()) === JSON.stringify(calcInitial()), 'quitter la page Caisse : la calculatrice est remise à 0 (comme avant)');
root = createRoot(el);
await mount();
await click(el.querySelector('[data-pos-calc-toggle]'));
ok(display(panel()!) === '0', 'revenir sur la Caisse : calculatrice à 0');
await act(async () => { root.unmount(); });
ok(net === 0, `aucun appel réseau (${net})`);
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
