// ESSAI MANUEL du glissement de la calculatrice dans un DOM simulé (jsdom) : souris, doigt, clavier, écran redimensionné, mémoire de position, données cassées, stockage refusé.
// Pas dans `check:all` : il faut jsdom, qui n'est pas une dépendance du projet. Lancer : npm run test:dom:pos-float   (installe jsdom sans l'ajouter au projet : `npm i --no-save jsdom` est fait par le script)
// Le contrôle toujours actif est `npm run check:pos-float` (règles pures, rendu, câblage). Validé le 30/11 : 33/33, et le test échoue bien (5 échecs) quand on casse volontairement dragPos.
import React, { act, Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import { PosFloatingPanel } from '../../src/components/pos/PosFloatingPanel';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
const W = 1024, H = 768, PW = 320, PH = 400;
g.window.innerWidth = W; g.window.innerHeight = H;
// Pas de mise en page dans jsdom : on simule la taille et la place du panneau
(g.window.Element.prototype as any).getBoundingClientRect = function () {
  if (this.hasAttribute && this.hasAttribute('data-pos-float')) {
    const l = parseFloat(this.style.left), t = parseFloat(this.style.top), has = !isNaN(l) && !isNaN(t);
    const left = has ? l : W - PW - 16, top = has ? t : H - PH - 8;
    return { left, top, width: PW, height: PH, right: left + PW, bottom: top + PH, x: left, y: top, toJSON() {} };
  }
  return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} };
};
const KEY = 'delta_pos_calc_pos';
const el = document.createElement('div'); document.body.appendChild(el);
let closed = 0;
const mount = async () => { const root = createRoot(el); await act(async () => { root.render(<PosFloatingPanel title="Calculatrice" onClose={() => { closed++; }} closeLabel="Masquer" moveLabel="Déplacer" resetLabel="Remettre" extra={{ 'data-pos-calc-panel': true }}><p>contenu</p></PosFloatingPanel>); }); return root; };
const panel = () => el.querySelector('[data-pos-float]') as HTMLElement;
const handle = () => el.querySelector('[data-pos-float-handle]') as HTMLElement;
const header = () => el.querySelector('[data-pos-float-header]') as HTMLElement;
const pos = () => ({ x: parseFloat(panel().style.left), y: parseFloat(panel().style.top) });
const tf = (): number[] => ((panel().style.transform.match(/\(([^)]*)\)/) || [])[1] || '').split(',').slice(0, 2).map(v => parseFloat(v)); // translate3d(x, y, 0) : jsdom écrit « 0px », un navigateur « 0 »
const ptr = (type: string, o: any = {}) => new g.window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, ...o });
const fire = async (target: Element, ev: Event) => { await act(async () => { target.dispatchEvent(ev); }); };
const drag = async (from: [number, number], to: [number, number], o: any = {}) => {
  await fire(handle(), ptr('pointerdown', { clientX: from[0], clientY: from[1], ...o }));
  await fire(handle(), ptr('pointermove', { clientX: to[0], clientY: to[1], ...o }));
  await fire(handle(), ptr('pointerup', { clientX: to[0], clientY: to[1], ...o }));
};
const key = async (k: string, shift = false) => fire(handle(), new g.window.KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));

localStorage.clear();
let root = await mount();
ok(panel().hasAttribute('data-pos-calc-panel') && !panel().hasAttribute('data-pos-float-moved') && !el.querySelector('[data-pos-float-reset]'), 'au départ : à sa place par défaut (coin), pas de bouton « remettre », attribut de test présent');
ok(/left-2 right-2/.test(panel().className) && /bottom-\[calc/.test(panel().className) && panel().style.left === '', 'au départ : mêmes classes de coin qu\'avant (aucun changement visible tant qu\'on ne la bouge pas)');
ok(handle().getAttribute('aria-label') === 'Déplacer' && header().className.includes('touch-none') && header().className.includes('cursor-grab'), 'toute la barre du haut est la poignée (touch-none : le doigt ne fait pas défiler la page)');

// --- glisser à la souris ---
await drag([800, 400], [500, 300]);
let p = pos();
ok(p.x === (W - PW - 16) - 300 && p.y === (H - PH - 8) - 100, `glisser de (−300, −100) : la calculatrice suit (${p.x}, ${p.y})`);
ok(panel().hasAttribute('data-pos-float-moved') && !!el.querySelector('[data-pos-float-reset]') && !/left-2 right-2/.test(panel().className), 'après un déplacement : position libre et bouton « remettre » visible');
ok(JSON.parse(localStorage.getItem(KEY)!).x === p.x && JSON.parse(localStorage.getItem(KEY)!).y === p.y, 'la position est retenue sur l\'appareil');
ok(panel().style.width.includes('min(20rem'), 'largeur : 20 rem au plus, jamais plus large que l\'écran');

// --- toujours visible ---
await drag([100, 100], [-9000, -9000]);
p = pos(); ok(p.x === 8 && p.y === 69, `tirée très loin en haut à gauche : bloquée à la marge, sous la barre du site (${p.x}, ${p.y})`);
await drag([100, 100], [9000, 9000]);
p = pos(); ok(p.x === W - PW - 8 && p.y === H - PH - 8, `tirée très loin en bas à droite : reste entièrement visible (${p.x}, ${p.y})`);

// --- la bande vide au-dessus du titre (la barre elle-même) déplace aussi ---
{
  const b0 = pos();
  await fire(header(), ptr('pointerdown', { clientX: 400, clientY: 5 }));
  await fire(header(), ptr('pointermove', { clientX: 380, clientY: 5 }));
  await fire(header(), ptr('pointerup', { clientX: 380, clientY: 5 }));
  ok(pos().x === b0.x - 20 && pos().y === b0.y, 'saisir la barre ailleurs que sur le titre (bande du haut) : déplace aussi');
  const b1 = JSON.stringify(pos());
  const resetBtn = el.querySelector('[data-pos-float-reset]') as HTMLElement, closeBtn = el.querySelector('[data-pos-float-close]') as HTMLElement;
  await fire(closeBtn, ptr('pointerdown', { clientX: 400, clientY: 20 }));
  await fire(header(), ptr('pointermove', { clientX: 100, clientY: 20 }));
  await fire(header(), ptr('pointerup', { clientX: 100, clientY: 20 }));
  ok(JSON.stringify(pos()) === b1, 'appuyer sur ✕ ne déclenche pas de déplacement');
  await fire(resetBtn, ptr('pointerdown', { clientX: 380, clientY: 20 }));
  await fire(header(), ptr('pointermove', { clientX: 100, clientY: 20 }));
  await fire(header(), ptr('pointerup', { clientX: 100, clientY: 20 }));
  ok(JSON.stringify(pos()) === b1, 'appuyer sur ↺ ne déclenche pas de déplacement');
}
// --- PERFORMANCE : pendant le glissement, presque rien ne travaille ---
{
  // rAF à la main (pour compter et contrôler les « images »), et compteurs sur les lectures de mise en page
  let queue: ((t: number) => void)[] = [], rafCalls = 0, cancels = 0;
  const realRaf = g.requestAnimationFrame, realCancel = g.cancelAnimationFrame;
  g.requestAnimationFrame = (cb: (t: number) => void) => { rafCalls++; queue.push(cb); return queue.length; };
  g.cancelAnimationFrame = (id: number) => { cancels++; queue[id - 1] = () => {}; };
  const flushFrame = async () => { const q = queue; queue = []; await act(async () => { q.forEach(f => f(0)); }); };
  const proto = g.window.Element.prototype as any;
  const realRect = proto.getBoundingClientRect; let rects = 0;
  proto.getBoundingClientRect = function (...a: any[]) { rects++; return realRect.apply(this, a); };
  const realCS = g.window.getComputedStyle; let styles = 0;
  g.window.getComputedStyle = (...a: any[]) => { styles++; return realCS.apply(g.window, a); };
  g.getComputedStyle = g.window.getComputedStyle;
  const realSet = g.window.Storage.prototype.setItem; let writes = 0;
  g.window.Storage.prototype.setItem = function (...a: any[]) { writes++; return realSet.apply(this, a); };
  // on remplace le panneau monté par un panneau mesuré (Profiler = nombre de rendus)
  await act(async () => { root.unmount(); });
  localStorage.clear();
  let commits = 0;
  const root2 = createRoot(el);
  await act(async () => { root2.render(<Profiler id="p" onRender={() => { commits++; }}><PosFloatingPanel title="Calculatrice" onClose={() => {}} closeLabel="Masquer" moveLabel="Déplacer" resetLabel="Remettre"><p>contenu</p></PosFloatingPanel></Profiler>); });
  const c0 = commits;
  const start = pos0();
  function pos0() { const r = panel().getBoundingClientRect(); return { x: r.left, y: r.top }; }
  rects = 0; styles = 0; rafCalls = 0; writes = 0;

  await fire(header(), ptr('pointerdown', { clientX: 500, clientY: 400 }));
  const afterDownRects = rects, afterDownStyles = styles;
  ok(afterDownRects === 1 && afterDownStyles <= 1, `au début du glissement : une seule mesure du panneau (${afterDownRects}) et au plus une de la barre du haut (${afterDownStyles})`);
  ok(panel().style.willChange === 'transform' && commits === c0, 'couche graphique dédiée, et aucun rendu React pour le début du glissement');
  for (let i = 1; i <= 200; i++) await fire(header(), ptr('pointermove', { clientX: 500 - i, clientY: 400 - Math.floor(i / 2) }));
  ok(rects === afterDownRects && styles === afterDownStyles, `200 mouvements du doigt : AUCUNE mesure de la page de plus (${rects - afterDownRects} lecture de mise en page, ${styles - afterDownStyles} de style)`);
  ok(commits === c0, '200 mouvements du doigt : AUCUN rendu React (0 commit)');
  ok(rafCalls === 1, `200 mouvements du doigt : UNE seule image demandée (${rafCalls})`);
  ok(panel().style.left === '' && panel().style.transform === '', 'pendant le glissement : left/top ne sont pas touchés ; aucune image dessinée tant que le navigateur n\'en demande pas');
  await flushFrame();
  ok(/^translate3d\(/.test(panel().style.transform) && JSON.stringify(tf()) === '[-200,-100]', `à l'image suivante : le panneau suit le DERNIER point (${panel().style.transform})`);
  ok(commits === c0 && panel().style.left === '', 'toujours aucun rendu, left/top toujours intacts');
  // beaucoup d'images de suite : chacune ne fait qu'écrire le transform
  for (let f = 0; f < 60; f++) { await fire(header(), ptr('pointermove', { clientX: 300 - f, clientY: 300 })); await flushFrame(); }
  ok(commits === c0 && rects === afterDownRects && styles === afterDownStyles, '60 images de suite : toujours 0 rendu et 0 mesure');
  // toujours visible pendant le glissement
  await fire(header(), ptr('pointermove', { clientX: -9999, clientY: -9999 })); await flushFrame();
  ok(JSON.stringify(tf()) === JSON.stringify([8 - start.x, 69 - start.y]), `tiré très loin : le transform est borné (marge 8, sous la barre du site) : ${panel().style.transform}`);
  // image en attente au moment du relâchement : le dernier point compte quand même
  await fire(header(), ptr('pointermove', { clientX: 450, clientY: 380 }));
  const cancelsBefore = cancels;
  await fire(header(), ptr('pointerup', { clientX: 450, clientY: 380 }));
  ok(cancels === cancelsBefore + 1, 'relâcher avec une image en attente : elle est annulée');
  const endPos = pos();
  ok(endPos.x === start.x - 50 && endPos.y === start.y - 20, `relâcher : la position finale = le dernier point du doigt (${endPos.x}, ${endPos.y})`);
  ok(commits === c0 + 1, `au relâchement : UN seul rendu React (${commits - c0})`);
  ok(panel().style.transform === '' && panel().style.willChange === '', 'au relâchement : transform et couche graphique retirés (rien n\'est gardé en mémoire)');
  ok(writes === 1, `au relâchement : UNE seule écriture dans le stockage (${writes})`);
  ok(panel().hasAttribute('data-pos-float-moved'), 'la position est écrite en left/top (le bouton ↺ apparaît)');
  // un simple appui (sans bouger) ne fait rien
  const c1 = commits, w1 = writes;
  await fire(header(), ptr('pointerdown', { clientX: 400, clientY: 300 }));
  await fire(header(), ptr('pointerup', { clientX: 400, clientY: 300 }));
  ok(commits === c1 && writes === w1 && JSON.stringify(pos()) === JSON.stringify(endPos), 'un simple appui sur la barre (sans bouger) : aucun rendu, aucune écriture, rien ne bouge');
  ok(panel().style.transform === '' && panel().style.willChange === '', 'un simple appui : rien ne reste sur le panneau');
  // fermé en plein glissement : l'image en attente est annulée
  await fire(header(), ptr('pointerdown', { clientX: 400, clientY: 300 }));
  await fire(header(), ptr('pointermove', { clientX: 350, clientY: 300 }));
  const cancelsB = cancels;
  await act(async () => { root2.unmount(); });
  ok(cancels === cancelsB + 1, 'panneau fermé en plein glissement : l\'image en attente est annulée (pas de fuite)');
  g.requestAnimationFrame = realRaf; g.cancelAnimationFrame = realCancel; proto.getBoundingClientRect = realRect; g.window.getComputedStyle = realCS; g.getComputedStyle = realCS; g.window.Storage.prototype.setItem = realSet;
  root = createRoot(el);
  await act(async () => { root.render(<PosFloatingPanel title="Calculatrice" onClose={() => { closed++; }} closeLabel="Masquer" moveLabel="Déplacer" resetLabel="Remettre" extra={{ 'data-pos-calc-panel': true }}><p>contenu</p></PosFloatingPanel>); });
  localStorage.clear();
  await act(async () => { (el.querySelector('[data-pos-float-reset]') as HTMLElement)?.click(); });
}
// --- doigt (tactile) ---
await drag([800, 400], [700, 300]); // repart d'un panneau déplacé
const pT = pos();
await drag([300, 300], [250, 200], { pointerType: 'touch', pointerId: 7 });
const p2 = pos(); ok(p2.x === pT.x - 50 && p2.y === pT.y - 100, 'au doigt (tactile) : même résultat');

// --- gestes ignorés ---
const before = JSON.stringify(pos());
await drag([300, 300], [100, 100], { button: 2 });
ok(JSON.stringify(pos()) === before, 'clic droit : ne déplace pas');
await fire(handle(), ptr('pointerdown', { clientX: 300, clientY: 300, pointerId: 1 }));
await fire(handle(), ptr('pointermove', { clientX: 100, clientY: 100, pointerId: 2 }));
await fire(handle(), ptr('pointerup', { clientX: 100, clientY: 100, pointerId: 1 }));
ok(JSON.stringify(pos()) === before, 'un autre doigt (autre pointerId) ne déplace pas');
await fire(handle(), ptr('pointermove', { clientX: 10, clientY: 10 }));
ok(JSON.stringify(pos()) === before, 'après avoir lâché : le panneau ne suit plus la souris');
await fire(handle(), ptr('pointerdown', { clientX: 300, clientY: 300 }));
await fire(handle(), ptr('pointermove', { clientX: 200, clientY: 300 }));
await fire(handle(), ptr('pointercancel', { clientX: 200, clientY: 300 }));
await fire(handle(), ptr('pointermove', { clientX: 50, clientY: 50 }));
ok(pos().x === JSON.parse(before).x - 100 && pos().y === JSON.parse(before).y, 'geste interrompu (pointercancel) : le panneau s\'arrête là');

// --- clavier ---
await drag([300, 300], [250, 250]); // pour partir d'une position connue
const k0 = pos();
await key('ArrowLeft'); ok(pos().x === k0.x - 16 && pos().y === k0.y, 'flèche gauche : 16 px');
await key('ArrowUp'); ok(pos().y === k0.y - 16, 'flèche haut : 16 px');
await key('ArrowRight', true); ok(pos().x === k0.x - 16 + 64, 'Maj + flèche droite : 64 px');
await key('ArrowDown', true); ok(pos().y === k0.y - 16 + 64, 'Maj + flèche bas : 64 px');
const before2 = JSON.stringify(pos()); await key('a'); await key('Enter');
ok(JSON.stringify(pos()) === before2, 'autres touches : rien');
for (let i = 0; i < 80; i++) await key('ArrowLeft', true);
ok(pos().x === 8, 'flèches : s\'arrête au bord (marge 8)');
ok(JSON.parse(localStorage.getItem(KEY)!).x === 8, 'flèches : la position est retenue');

// --- remettre à sa place ---
await act(async () => { (el.querySelector('[data-pos-float-reset]') as HTMLElement).click(); });
ok(!panel().hasAttribute('data-pos-float-moved') && panel().style.left === '' && /left-2 right-2/.test(panel().className) && localStorage.getItem(KEY) === null, '« Remettre à sa place » : retour au coin et mémoire effacée');

// --- fermer ---
await act(async () => { (el.querySelector('[aria-label="Masquer"]') as HTMLElement).click(); });
ok(closed === 1, 'le bouton « Masquer » ferme (et n\'est pas la poignée)');
await act(async () => { root.unmount(); });

// --- mémoire entre deux ouvertures ---
localStorage.setItem(KEY, JSON.stringify({ x: 300, y: 200 }));
root = await mount(); p = pos();
ok(p.x === 300 && p.y === 200, 'réouverture : retrouve la position retenue (300, 200)');
await act(async () => { root.unmount(); });
localStorage.setItem(KEY, JSON.stringify({ x: 5000, y: 5000 }));
root = await mount(); p = pos();
ok(p.x === W - PW - 8 && p.y === H - PH - 8, 'position retenue hors de l\'écran (autre appareil) : ramenée dans l\'écran');
// --- écran qui change de taille ---
g.window.innerWidth = 600; g.window.innerHeight = 500;
await act(async () => { g.window.dispatchEvent(new g.window.Event('resize')); });
p = pos(); ok(p.x === 600 - PW - 8 && p.y === 500 - PH - 8, `écran réduit à 600×500 : le panneau reste visible (${p.x}, ${p.y})`);
await act(async () => { root.unmount(); });
g.window.innerWidth = W; g.window.innerHeight = H;
// --- données retenues cassées ---
for (const bad of ['pas du json', '{"x":"a","y":1}', '{"x":null,"y":2}', '[]', '{"x":1e9,"y":1}', '']) {
  localStorage.setItem(KEY, bad); root = await mount();
  ok(!panel().hasAttribute('data-pos-float-moved'), `mémoire cassée (${bad.slice(0, 14) || 'vide'}) : ignorée, place par défaut, pas d'erreur`);
  await act(async () => { root.unmount(); });
}
// --- stockage refusé ---
localStorage.clear();
const origSet = g.window.Storage.prototype.setItem; g.window.Storage.prototype.setItem = () => { throw new Error('quota'); };
root = await mount(); let threw = false;
try { await drag([800, 400], [700, 300]); } catch { threw = true; }
ok(!threw && panel().hasAttribute('data-pos-float-moved'), 'stockage refusé : le déplacement marche quand même, sans erreur');
g.window.Storage.prototype.setItem = origSet;
await act(async () => { root.unmount(); });
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
