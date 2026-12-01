// ESSAI MANUEL de la calculatrice dans un DOM simulé (jsdom) : vrais clics sur les touches, résultat en direct, historique, et le TEMPS qui passe (horloge et minuterie simulées) pour prouver l'effacement après 1 h.
// Pas dans `check:all` (jsdom n'est pas une dépendance du projet). Lancer : npm run test:dom:pos-calc   (installe jsdom sans l'ajouter au projet).
// Le contrôle toujours actif est `npm run check:pos-calc` (règles, magasin, rendu).
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PosCalculator } from '../../src/components/pos/PosCalculator';
import { calcInitial, type CalcState } from '../../src/utils/pos';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;

// Temps et minuterie simulés (avant tout abonnement du magasin d'historique)
const T0 = 1_700_000_000_000; let fake = T0;
Date.now = () => fake;
let tick: (() => void) | null = null, setCount = 0, clearCount = 0;
g.setInterval = (fn: () => void) => { tick = fn; setCount++; return 7; };
g.clearInterval = () => { clearCount++; };
const MIN = 60_000;
const KEY = 'delta_pos_calc_history';
localStorage.clear();

let usedAmount: string | null = null;
const App: React.FC<{ withUse?: boolean }> = ({ withUse }) => {
  const [calc, setCalc] = useState<CalcState>(calcInitial);
  return <PosCalculator state={calc} onChange={setCalc} onUse={withUse ? a => { usedAmount = a; } : undefined} t={(fr: string) => fr} />;
};
const mount = async (withUse = false) => { const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el); await act(async () => { root.render(<App withUse={withUse} />); }); return { el, root }; };
const LABEL: Record<string, string> = { '+': 'Plus', '-': 'Moins', '×': 'Multiplier', '÷': 'Diviser', '=': 'Égale', '%': 'Pourcentage', ',': 'Virgule', C: 'Tout effacer', '⌫': 'Effacer un chiffre' };
const press = async (el: HTMLElement, keys: string) => { for (const k of keys) { const b = el.querySelector(`button[aria-label="${LABEL[k] || k}"]`) as HTMLElement; if (!b) throw new Error(`touche introuvable : ${k}`); await act(async () => { b.click(); }); } };
const text = (el: HTMLElement, sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
const display = (el: HTMLElement) => text(el, '[data-pos-calc-display]');
const expr = (el: HTMLElement) => text(el, '[data-pos-calc-expr]');
const toggle = (el: HTMLElement) => text(el, '[data-pos-calc-history-toggle]');
const preview = (el: HTMLElement) => !!el.querySelector('[data-pos-calc-result] > span[aria-hidden="true"]');
const openHistory = async (el: HTMLElement) => { if (!el.querySelector('[data-pos-calc-history]')) await act(async () => { (el.querySelector('[data-pos-calc-history-toggle]') as HTMLElement).click(); }); };
const items = (el: HTMLElement) => [...el.querySelectorAll('[data-pos-calc-history-item]')].map(b => (b.textContent || '').replace(/\s+/g, ' ').trim());

const A = await mount();
ok(setCount === 1 && display(A.el) === '0' && expr(A.el) === '' && !preview(A.el), 'au départ : 0, expression vide ; la minuterie de nettoyage démarre une fois');

// --- direct ---
await press(A.el, '2+3');
ok(display(A.el) === '5' && expr(A.el) === '2 + 3' && preview(A.el), 'je tape 2 + 3 : 5 est DÉJÀ affiché (avec le petit « = »), sans avoir touché « = »');
await press(A.el, '×4');
ok(display(A.el) === '20' && expr(A.el) === '2 + 3 × 4', 'puis × 4 : 20 en direct, expression « 2 + 3 × 4 »');
ok(toggle(A.el) === 'Historique' && localStorage.getItem(KEY) === null, 'rien dans l\'historique tant que « = » n\'est pas touché');
await press(A.el, '÷0');
ok(display(A.el) === '0' && !A.el.querySelector('.text-red-300'), '÷ 0 pendant la frappe : pas d\'erreur affichée');
await press(A.el, '⌫5');
ok(display(A.el) === '4' && expr(A.el) === '2 + 3 × 4 ÷ 5', 'je corrige : ⌫ puis 5 : l\'expression devient « 2 + 3 × 4 ÷ 5 » et (2+3)×4÷5 = 4 en direct');
await press(A.el, 'C');
ok(display(A.el) === '0' && expr(A.el) === '', '« C » efface tout');

// --- « = » : dans l'historique ---
await press(A.el, '2+3×4=');
ok(display(A.el) === '20' && expr(A.el) === '' && !preview(A.el), '« = » : 20, plus d\'expression');
ok(toggle(A.el) === 'Historique (1)', 'le calcul est entré dans l\'historique : « Historique (1) »');
const saved = JSON.parse(localStorage.getItem(KEY)!);
ok(saved.length === 1 && saved[0].expr === '2 + 3 × 4' && saved[0].result === '20' && saved[0].at === T0, 'il est retenu sur l\'appareil, avec son heure');
await press(A.el, '=');
ok(toggle(A.el) === 'Historique (1)', 'toucher « = » une seconde fois ne crée pas de doublon');
await openHistory(A.el);
ok(items(A.el).length === 1 && /2 \+ 3 × 4/.test(items(A.el)[0]) && /= 20/.test(items(A.el)[0]), 'historique ouvert : « 2 + 3 × 4 = 20 »');
ok(text(A.el, '[data-pos-calc-history]').includes('Effacé automatiquement après 1 h'), 'la liste indique « Effacé automatiquement après 1 h »');

// --- reprendre un résultat ---
await press(A.el, 'C7');
await act(async () => { (A.el.querySelector('[data-pos-calc-history-item]') as HTMLElement).click(); });
ok(display(A.el) === '20' && expr(A.el) === '', 'toucher la ligne reprend son résultat (20) comme nombre de départ');
await press(A.el, '×2');
ok(display(A.el) === '40' && expr(A.el) === '20 × 2', 'on enchaîne : 20 × 2 = 40 en direct');
await press(A.el, '=');
ok(toggle(A.el) === 'Historique (2)' && items(A.el)[0].includes('20 × 2') && items(A.el)[1].includes('2 + 3 × 4'), 'deuxième calcul en tête de liste, le plus récent d\'abord');

// --- partagé entre deux calculatrices (panneau + fenêtre « Encaisser ») ---
const B = await mount(true);
ok(setCount === 1 && toggle(B.el) === 'Historique (2)', 'une seconde calculatrice voit le même historique, avec la même minuterie (une seule)');
await press(B.el, '2500+500');
const useBtn = [...B.el.querySelectorAll('button')].find(b => /Utiliser ce résultat/.test(b.textContent || ''))!;
ok(/3 000 Ar/.test((useBtn.textContent || '').replace(/[\u202f\u00a0]/g, ' ')) && !(useBtn as HTMLButtonElement).disabled, '« Utiliser ce résultat (3 000 Ar) » dès 2500 + 500, sans « = »');
await act(async () => { (useBtn as HTMLElement).click(); });
ok(usedAmount === '3000', 'cliquer dessus envoie bien 3000 (le résultat en direct)');
await press(B.el, '=');
ok(toggle(A.el) === 'Historique (3)' && toggle(B.el) === 'Historique (3)', 'un calcul fait dans l\'une apparaît dans l\'autre');
await press(B.el, 'C5÷0=');
ok(display(B.el) === 'Erreur' && toggle(B.el) === 'Historique (3)' && (useBtn as HTMLButtonElement).disabled, 'division par zéro validée : « Erreur », rien dans l\'historique, « Utiliser » désactivé');
await press(B.el, 'C');

// --- le temps passe ---
const idsBefore = items(A.el).length;
fake = T0 + 59 * MIN; await act(async () => { tick!(); });
ok(items(A.el).length === idsBefore && toggle(A.el) === 'Historique (3)', 'à 59 minutes : les 3 calculs sont encore là');
fake = T0 + 61 * MIN; await act(async () => { tick!(); });
const left = items(A.el);
ok(left.length === 0 || left.every(x => !x.includes('2 + 3 × 4')), 'à 61 minutes : le calcul du début (2 + 3 × 4) s\'est effacé tout seul');
ok(JSON.parse(localStorage.getItem(KEY) || '[]').every((e: any) => e.at !== T0), 'et il a aussi disparu du stockage de l\'appareil');
const keptAt = JSON.parse(localStorage.getItem(KEY) || '[]').length;
ok(toggle(A.el) === (keptAt ? `Historique (${keptAt})` : 'Historique') && toggle(B.el) === toggle(A.el), 'le compteur « Historique (n) » est à jour dans les deux calculatrices');
fake = T0 + 130 * MIN; await act(async () => { tick!(); });
ok(items(A.el).length === 0 && localStorage.getItem(KEY) === null && !!A.el.querySelector('[data-pos-calc-history-empty]'), 'à 2 h 10 : tout est effacé, « Aucun calcul pour l\'instant. », la clé de stockage est supprimée');
ok(toggle(A.el) === 'Historique', 'compteur : « Historique » sans nombre');

// --- vider à la main ---
await press(A.el, 'C9×9=');
ok(items(A.el).length === 1 && JSON.parse(localStorage.getItem(KEY)!)[0].at === fake, 'un calcul tout neuf (à l\'heure actuelle) est bien gardé');
await act(async () => { (A.el.querySelector('[data-pos-calc-history-clear]') as HTMLElement).click(); });
ok(items(A.el).length === 0 && localStorage.getItem(KEY) === null && toggle(B.el) === 'Historique', '« Vider l\'historique » : vide partout et dans le stockage');

// --- nettoyage ---
await act(async () => { A.root.unmount(); });
ok(clearCount === 0, 'une calculatrice fermée, l\'autre encore ouverte : la minuterie continue');
await act(async () => { B.root.unmount(); });
ok(clearCount === 1, 'toutes fermées : la minuterie est arrêtée (pas de fuite)');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
