// Contrôle de la calculatrice DÉPLAÇABLE (panneau flottant de la Caisse) : règles de position, rendu, câblage. Le glissement réel (souris, doigt, clavier) est dans scripts/manual/pos-float-dom.tsx (npm run test:dom:pos-float).
// Lancer : npm run check:pos-float
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { clampPos, dragPos, stepPos, parsePos, serializePos, FLOAT_MARGIN } from '../src/utils/posFloat';
import { PosFloatingPanel } from '../src/components/pos/PosFloatingPanel';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const V = { w: 1366, h: 768 }, S = { w: 320, h: 400 }, TOP = 81;

// ---------- règles de position ----------
ok(JSON.stringify(clampPos({ x: 500, y: 300 }, S, V, TOP)) === JSON.stringify({ x: 500, y: 300 }), 'une position dans l\'écran ne change pas');
ok(JSON.stringify(clampPos({ x: -50, y: -50 }, S, V, TOP)) === JSON.stringify({ x: FLOAT_MARGIN, y: TOP }), 'trop à gauche / en haut : bloquée à la marge et SOUS la barre du site');
ok(JSON.stringify(clampPos({ x: 9999, y: 9999 }, S, V, TOP)) === JSON.stringify({ x: 1366 - 320 - 8, y: 768 - 400 - 8 }), 'trop à droite / en bas : reste entièrement visible');
ok(JSON.stringify(clampPos({ x: NaN, y: Infinity }, S, V, TOP)) === JSON.stringify({ x: 1366 - 320 - 8, y: 768 - 400 - 8 }), 'valeurs fausses (NaN, Infinity) : le coin en bas à droite, jamais d\'erreur');
ok(JSON.stringify(clampPos(undefined as any, S, V, TOP)) === JSON.stringify({ x: 1366 - 320 - 8, y: 768 - 400 - 8 }), 'position absente : le coin');
const tiny = clampPos({ x: 300, y: 300 }, { w: 500, h: 900 }, { w: 360, h: 640 }, 69);
ok(tiny.x === 8 && tiny.y === 69, 'panneau plus grand que l\'écran (téléphone) : collé en haut à gauche, jamais négatif');
const px = clampPos({ x: 100.7, y: 200.2 }, S, V, TOP);
ok(Number.isInteger(px.x) && Number.isInteger(px.y), 'positions en pixels entiers');
ok(JSON.stringify(dragPos({ x: 100, y: 100 }, { x: 50, y: 50 }, { x: 80, y: 20 })) === JSON.stringify({ x: 130, y: 70 }), 'glisser : départ + déplacement du doigt');
ok(stepPos({ x: 100, y: 100 }, 'ArrowLeft')!.x === 84 && stepPos({ x: 100, y: 100 }, 'ArrowDown', 64)!.y === 164 && stepPos({ x: 1, y: 1 }, 'ArrowUp')!.y === -15, 'flèches : 16 px, ou 64 px avec Maj (le panneau reste ensuite bloqué par clampPos)');
ok(stepPos({ x: 1, y: 1 }, 'Enter') === null && stepPos({ x: 1, y: 1 }, 'a') === null, 'autres touches : rien');
ok(JSON.stringify(parsePos(serializePos({ x: 300.4, y: 200.6 }))) === JSON.stringify({ x: 300, y: 201 }), 'mémoire : écrire puis relire (arrondi)');
const bad = ['', 'x', '[]', 'null', '{"x":"a","y":1}', '{"x":1}', '{"x":null,"y":2}', '{"x":1e9,"y":1}', '{"x":NaN,"y":1}'];
ok(bad.every(b => parsePos(b) === null) && parsePos(undefined) === null && parsePos(42) === null && parsePos({ x: 1, y: 2 }) === null, 'mémoire cassée, absente ou pas du texte : ignorée (null), jamais d\'erreur');

// ---------- rendu ----------
const html = renderToString(<PosFloatingPanel title="Calculatrice" onClose={() => {}} closeLabel="Masquer la calculatrice" moveLabel="Déplacer la calculatrice" resetLabel="Remettre" extra={{ 'data-pos-calc-panel': true }}><p>contenu</p></PosFloatingPanel>);
ok(html.includes('data-pos-float') && html.includes('data-pos-calc-panel') && html.includes('contenu') && html.includes('Calculatrice'), 'le panneau s\'affiche avec son titre, son contenu et l\'attribut de test');
ok(/<button[^>]*aria-label="Déplacer la calculatrice"[^>]*data-pos-float-handle/.test(html) && /<div[^>]*touch-none[^>]*cursor-grab[^>]*data-pos-float-header/.test(html), 'TOUTE la barre du haut est la zone de déplacement (touch-none : le doigt ne fait pas défiler la page) ; le titre reste un bouton pour le clavier');
ok(!html.includes('data-pos-float-reset') && !html.includes('data-pos-float-moved'), 'avant tout déplacement : pas de bouton « remettre »');
ok(/left-2 right-2 sm:left-auto sm:w-80 sm:right-4 bottom-\[calc\(var\(--bnh,0px\)\+0\.5rem\)\]/.test(html), 'avant tout déplacement : mêmes classes de coin qu\'avant (rien ne change tant qu\'on ne la bouge pas)');
ok(/aria-label="Masquer la calculatrice"/.test(html), '« Masquer la calculatrice » conservé');
ok(!/NaN|undefined|\[object/.test(html), 'aucun NaN ni undefined');

// ---------- câblage ----------
const page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8'), panel = fs.readFileSync('src/components/pos/PosFloatingPanel.tsx', 'utf8');
ok(/<PosFloatingPanel[\s\S]*?data-pos-calc-panel[\s\S]*?<PosCalculator t=\{t\} history=\{false\} \/>/.test(page) && !/className="fixed z-\[60\] left-2 right-2/.test(page), 'PosPage : la calculatrice est dans le panneau déplaçable (plus de bloc fixe)');
ok(/calcOpen && !paying/.test(page) && /setCalcOpen\(false\)/.test(page), 'PosPage : la calculatrice se masque et se réaffiche comme avant (son état reste)');
ok(/data-pos-float-header/.test(panel) && /closest\('\[data-pos-float-actions\],\[data-pos-float-close\]'\)/.test(panel) && /setPointerCapture/.test(panel) && /onPointerCancel/.test(panel) && /stepPos\(/.test(panel) && /parsePos\(/.test(panel), 'panneau : glisser avec capture du doigt, geste interrompu géré, flèches, mémoire relue');
ok(/try \{[^}]*localStorage\.getItem/.test(panel) && /try \{ if \(p\) localStorage\.setItem/.test(panel), 'panneau : le stockage est toujours dans un try/catch (stockage refusé = pas d\'erreur)');
ok(/window\.addEventListener\('resize'/.test(panel) && /visualViewport\?\.addEventListener\('resize'/.test(panel), 'panneau : se remet dans l\'écran quand la fenêtre change de taille');
ok(/cssPx\('--hdr', 65\) \+ 4/.test(panel), 'panneau : ne passe jamais sous la barre du site (--hdr)');
// ---------- performance (tablette de 2 Go) ----------
const moveStart = panel.indexOf('onPointerMove={e => {'), moveEnd = panel.indexOf('onPointerUp={end}');
const moveHandler = panel.slice(moveStart, moveEnd);
ok(moveStart > 0 && moveEnd > moveStart, 'le gestionnaire de mouvement est trouvé');
ok(!/setPos|place\(|getBoundingClientRect|getComputedStyle|cssPx|localStorage|clampPos/.test(moveHandler), 'à CHAQUE mouvement du doigt : aucun rendu React, aucune mesure de la page, aucun stockage, aucun calcul lourd');
ok(/requestAnimationFrame\(\(\) => applyDrag\(d\)\)/.test(moveHandler) && /d\.raf === null/.test(moveHandler), 'le dessin est demandé au plus UNE fois par image (les autres mouvements ne font que noter le dernier point)');
ok(/translate3d\(/.test(panel) && /el\.style\.transform =/.test(panel), 'pendant le glissement : `transform` (le navigateur déplace sans refaire la mise en page)');
ok(/willChange = 'transform'/.test(panel) && /el\.style\.willChange = ''/.test(panel), 'couche graphique dédiée SEULEMENT pendant le glissement, rendue ensuite');
const downStart = panel.indexOf('onPointerDown={e => {'), downEnd = panel.indexOf('onPointerMove={e => {');
const downHandler = panel.slice(downStart, downEnd);
const startFn = panel.slice(panel.indexOf('const startDrag ='), panel.indexOf('const end ='));
ok((startFn.match(/getBoundingClientRect\(\)/g) || []).length === 1 && (startFn.match(/cssPx\(/g) || []).length === 1 && !/getBoundingClientRect|cssPx\(|setPos/.test(downHandler), 'les mesures (taille du panneau, de l\'écran, barre du haut) sont faites UNE seule fois, au début du glissement');
ok(/flushSync\(\(\) => setPos\(d\.cur\)\)/.test(panel) && /movedNow/.test(panel), 'au relâchement : UNE seule écriture de la position (et seulement si on a bougé : un simple appui ne fait rien)');
ok(/cancelAnimationFrame/.test(panel) && /useEffect\(\(\) => \(\) => \{ const d = drag\.current/.test(panel), 'image en attente annulée au relâchement et quand le panneau se ferme');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
