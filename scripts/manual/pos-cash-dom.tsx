// ESSAI MANUEL de la fenêtre « Encaisser » (espèces) dans un DOM simulé (jsdom) : vrais clics sur les coupures, « Exact », « Effacer », montant tapé, bouton « Valider la vente ». Reprend les exemples de BTK.
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-cash   (installe jsdom sans l'ajouter au projet).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PosPaySheet } from '../../src/components/pos/PosPaySheet';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window.matchMedia = g.window.matchMedia || (() => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } })); // jsdom n'a pas matchMedia
g.matchMedia = g.window.matchMedia;
g.window.scrollTo = () => {}; g.scrollTo = () => {}; // jsdom ne sait pas défiler : on évite le bruit
const norm = (s: string | null | undefined) => (s || '').replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();

let confirmed: unknown[][] = [];
const mount = async (total: number) => {
  document.body.innerHTML = '';
  confirmed = [];
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(<PosPaySheet total={total} busy={false} error="" onClose={() => {}} onConfirm={(...a) => { confirmed.push(a); }} t={(fr: string) => fr} />); });
  return root;
};
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const input = () => q('input[aria-label="Montant reçu"]') as HTMLInputElement;
const note = async (v: number) => { await act(async () => { q(`[data-pos-note="${v}"]`)!.click(); }); };
const click = async (sel: string) => { await act(async () => { q(sel)!.click(); }); };
const type = async (v: string) => { await act(async () => { const set = Object.getOwnPropertyDescriptor(g.window.HTMLInputElement.prototype, 'value')!.set!; set.call(input(), v); input().dispatchEvent(new g.window.Event('input', { bubbles: true })); }); };
const change = () => norm(q('[data-pos-change]')?.textContent);
const missing = () => norm(q('[data-pos-missing]')?.textContent);
const validate = () => [...document.querySelectorAll('button')].find(b => /Valider la vente/.test(b.textContent || '')) as HTMLButtonElement;
const label = () => norm(q('[data-pos-cash-box] > div')?.textContent);

let root = await mount(38500);
// --- les boutons qui existent ---
const values = [...document.querySelectorAll('[data-pos-note]')].map(b => Number(b.getAttribute('data-pos-note')));
ok(JSON.stringify(values) === '[100,200,500,1000,2000,5000,10000,20000]', 'les 8 coupures, dans l\'ordre : 100, 200, 500, 1 000, 2 000, 5 000, 10 000, 20 000');
ok(!q('[data-pos-note="50000"]') && !q('[data-pos-note="100000"]'), 'aucun bouton 50 000 ni 100 000');
ok(norm(q('[data-pos-note="20000"]')!.textContent) === '+20 000' && /Ajouter 20 000 Ar/.test(norm(q('[data-pos-note="20000"]')!.getAttribute('aria-label'))), 'bouton « +20 000 », lisible par un lecteur d\'écran : « Ajouter 20 000 Ar »');
ok(norm(q('[data-pos-exact]')!.textContent) === 'Exact (38 500)' && !!q('[data-pos-clear]'), '« Exact (38 500) » et « Effacer » sont là');
ok(input().value === '' && change() === '—' && validate().disabled, 'au départ : rien reçu, « — », « Valider la vente » grisé');
ok(![...document.querySelectorAll('button')].some(b => /39 000|39000|40 000|50 000/.test(norm(b.textContent))), 'les anciens boutons 39 000 / 40 000 / 50 000 ne sont plus là');

// --- exemple 1 : 20 000 + 20 000 ---
await note(20000);
ok(input().value === '20000' && missing() === 'Il manque 18 500 Ar' && label() === 'Pas assez' && validate().disabled, '38 500 : après 20 000 → « Il manque 18 500 Ar », Valider reste grisé');
await note(20000);
ok(input().value === '40000' && change() === '1 500 Ar' && label() === 'À rendre' && !validate().disabled, '38 500 : après 20 000 + 20 000 → reçu 40 000, À rendre 1 500 Ar, Valider devient actif');
ok(!/ \+ |= *1 ?000|20 ?000 \+ 20 ?000/.test(norm(q('[data-pos-cash-box]')!.textContent)), 'aucun détail des billets : la boîte ne montre que « À rendre 1 500 Ar »');
await act(async () => { validate().click(); });
ok(confirmed.length === 1 && confirmed[0][0] === '40000' && confirmed[0][1] === undefined, 'Valider la vente envoie le reçu 40000 (espèces)');

// --- exemple 2 : 39 000 par plusieurs billets, ou tapé ---
await act(async () => { root.unmount(); }); root = await mount(38500);
for (const v of [20000, 10000, 5000, 2000, 2000]) await note(v);
ok(input().value === '39000' && change() === '500 Ar', '38 500 : 20 000 + 10 000 + 5 000 + 2 000 + 2 000 = 39 000, À rendre 500 Ar');
await click('[data-pos-clear]');
ok(input().value === '' && change() === '—' && validate().disabled, '« Effacer » : on repart à 0');
await type('39000');
ok(change() === '500 Ar', 'je tape 39 000 au clavier : À rendre 500 Ar');
await note(1000);
ok(input().value === '40000' && change() === '1 500 Ar', 'puis +1 000 : le billet s\'ajoute au montant tapé (40 000, à rendre 1 500)');
await type('abc');
ok(norm(q('[data-pos-change]')?.textContent) === 'Montant invalide' && validate().disabled, 'du texte dans le champ : « Montant invalide », Valider grisé');
await note(500);
ok(input().value === '500' && missing() === 'Il manque 38 000 Ar', 'puis un billet : le champ repart proprement de 0 + 500 (jamais NaN)');

// --- exemple 3 : exact ---
await click('[data-pos-exact]');
ok(input().value === '38500' && change() === '0 Ar' && !validate().disabled, '« Exact » : reçu 38 500, À rendre 0 Ar, Valider actif');
await click('[data-pos-clear]');

// --- exemple 4 : 67 300 ---
await act(async () => { root.unmount(); }); root = await mount(67300);
const expected: [number, string][] = [[20000, 'Il manque 47 300 Ar'], [20000, 'Il manque 27 300 Ar'], [20000, 'Il manque 7 300 Ar'], [5000, 'Il manque 2 300 Ar'], [2000, 'Il manque 300 Ar']];
let all = true;
for (const [b, txt] of expected) { await note(b); if (missing() !== txt || !validate().disabled) all = false; }
ok(all, '67 300 : il manque 47 300, 27 300, 7 300, 2 300, puis 300 (Valider grisé tout du long)');
await note(500);
ok(input().value === '67500' && change() === '200 Ar' && !validate().disabled, '67 300 : au billet de 500 → reçu 67 500, À rendre 200 Ar, Valider actif');

// --- autres exemples ---
for (const [total, notes, rendre] of [[12700, [10000, 2000, 1000], '300 Ar'], [24900, [20000, 5000], '100 Ar'], [3600, [2000, 1000, 500, 200], '100 Ar'], [4700, [5000], '300 Ar'], [138500, [20000, 20000, 20000, 20000, 20000, 20000, 20000], '1 500 Ar']] as [number, number[], string][]) {
  await act(async () => { root.unmount(); }); root = await mount(total);
  for (const b of notes) await note(b);
  ok(change() === rendre && !validate().disabled, `${total.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} : ${notes.length} billet(s) → À rendre ${rendre}`);
}
// --- touche Entrée ---
await act(async () => { root.unmount(); }); root = await mount(1000);
await act(async () => { input().dispatchEvent(new g.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
ok(confirmed.length === 0, 'Entrée avec rien reçu : ne valide pas');
await note(1000);
await act(async () => { input().dispatchEvent(new g.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
ok(confirmed.length === 1 && confirmed[0][0] === '1000', 'Entrée avec le compte juste : valide');
// --- grand nombre de billets de suite ---
await act(async () => { root.unmount(); }); root = await mount(5000);
for (let i = 0; i < 60; i++) await note(20000);
ok(input().value === '1200000' && change() === '1 195 000 Ar' && !/NaN|undefined/.test(document.body.textContent || ''), '60 billets de 20 000 de suite : 1 200 000, aucun NaN');
await act(async () => { root.unmount(); });
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
