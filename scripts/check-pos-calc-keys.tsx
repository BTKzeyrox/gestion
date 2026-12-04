// Calculatrice de la Caisse : touches du clavier d'ordinateur (chiffres, opérations, Entrée, Retour arrière). Lancer : npm run check:pos-calc-keys
import fs from 'node:fs';
import { calcInitial, type CalcKey } from '../src/utils/pos';
import { calcKeyFromEvent, calcLive, calcPressX, type CalcXState } from '../src/utils/posCalc';
let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const ev = (key: string, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) => ({ key, ...mods });
const typed = (keys: string[]): CalcXState => keys.reduce((st, key) => { const k = calcKeyFromEvent(ev(key)); return k === null ? st : calcPressX(st, k as CalcKey); }, calcInitial() as CalcXState);

// 1) la table
for (const d of '0123456789') ok(calcKeyFromEvent(ev(d)) === d, `touche « ${d} » → ${d}`);
ok(calcKeyFromEvent(ev(',')) === ',' && calcKeyFromEvent(ev('.')) === ',', 'virgule et point → virgule');
ok(calcKeyFromEvent(ev('+')) === '+' && calcKeyFromEvent(ev('-')) === '-', '+ et - → plus et moins');
ok(calcKeyFromEvent(ev('*')) === '×' && calcKeyFromEvent(ev('x')) === '×' && calcKeyFromEvent(ev('X')) === '×', '*, x et X → ×');
ok(calcKeyFromEvent(ev('/')) === '÷' && calcKeyFromEvent(ev('%')) === '%', '/ → ÷ ; % → %');
ok(calcKeyFromEvent(ev('Enter')) === '=' && calcKeyFromEvent(ev('=')) === '=', 'Entrée et = → égal');
ok(calcKeyFromEvent(ev('Backspace')) === '⌫', 'Retour arrière → effacer un chiffre');
ok(calcKeyFromEvent(ev('Delete')) === 'C' && calcKeyFromEvent(ev('c')) === 'C' && calcKeyFromEvent(ev('C')) === 'C', 'Suppr, c et C → tout effacer');
for (const other of ['a', 'Escape', 'Tab', ' ', 'ArrowUp', 'ArrowLeft', 'F5', 'Shift', 'Control', 'é', '', '10', 'Dead']) ok(calcKeyFromEvent(ev(other)) === null, `touche « ${other || '(vide)'} » : ignorée`);
for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) { ok(calcKeyFromEvent(ev('c', mod)) === null && calcKeyFromEvent(ev('5', mod)) === null && calcKeyFromEvent(ev('Backspace', mod)) === null, `avec ${Object.keys(mod)[0]} : jamais (Ctrl+C, Ctrl+5… restent au navigateur)`); }
ok(calcKeyFromEvent(ev('Escape')) === null, 'Échap n\'est pas pris : il ferme les fenêtres comme avant');

// 2) des calculs tapés au clavier
let v = calcLive(typed(['1', '2', '+', '3', 'Enter']));
ok(v.value === '15', '12 + 3 Entrée = 15');
v = calcLive(typed(['2', '+', '3', '*', '4', 'Enter']));
ok(v.value === '20', '2 + 3 * 4 Entrée = 20 (de gauche à droite, comme la calculatrice à l\'écran)');
v = calcLive(typed(['1', '0', '/', '4', '=']));
ok(v.value === '2,5', '10 / 4 = 2,5');
v = calcLive(typed(['2', '.', '5', '+', '1', 'Enter']));
ok(v.value === '3,5', '« . » tapé = virgule : 2,5 + 1 = 3,5');
v = calcLive(typed(['1', '2', '3', 'Backspace']));
ok(v.value === '12', '123 puis Retour arrière = 12');
v = calcLive(typed(['9', '9', '+', '1', 'Delete', '5']));
ok(v.value === '5', 'Suppr efface tout : puis 5 = 5');
v = calcLive(typed(['5', '0', '%']));
ok(v.value === '0,5', '50 % = 0,5');
const same = (a: string[], b: CalcKey[]) => JSON.stringify(calcLive(typed(a))) === JSON.stringify(calcLive(b.reduce((st, k) => calcPressX(st, k), calcInitial() as CalcXState)));
ok(same(['7', '+', '8', 'Enter'], ['7', '+', '8', '=']), 'taper au clavier = appuyer sur les touches de l\'écran (même résultat)');
ok(typed(['a', 'b', 'Tab']).display === '0', 'des touches inutiles ne changent rien');

// 3) le composant
const src = fs.readFileSync('src/components/pos/PosCalculator.tsx', 'utf8');
ok(/tabIndex=\{0\} onKeyDown=\{onKey\}/.test(src) && /data-pos-calc-keys/.test(src), 'calculatrice : le clavier marche quand le focus est dans la calculatrice');
ok(/const k = calcKeyFromEvent\(e\);\s*if \(k === null\) return;\s*e\.preventDefault\(\);[^\n]*\s*e\.stopPropagation\(\);\s*press\(k\);/.test(src), 'touche de calcul : pas de double clic sur le bouton qui a le focus, pas de fuite vers la page');
ok(!/window\.addEventListener\('keydown'|document\.addEventListener\('keydown'/.test(src), 'aucun écouteur global : la recherche, les champs de montant et les fenêtres ne sont jamais gênés');
ok(/focus-visible:ring-2/.test(src) && /data-pos-calc-keys-hint/.test(src) && /hidden md:block/.test(src), 'le focus se voit ; l\'aide du clavier n\'apparaît que sur ordinateur');
const rule = fs.readFileSync('src/utils/posCalc.ts', 'utf8');
ok(!/setTimeout|setInterval|Date\.now|fetch\(|document\.|window\./.test(rule.slice(rule.indexOf('export function calcKeyFromEvent'))), 'règle du clavier : pure (ni horloge, ni réseau, ni page)');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
