// ESSAI MANUEL du plan du stock dans un DOM simulé (jsdom) : glisser un cube (souris, doigt), poser sur un autre cube (refusé), tirer hors de l'étage, simple toucher, flèches du clavier, annulation, formes, taille, nom tapé, produits, recherche qui allume.
// Pas dans `check:all` : il faut jsdom, qui n'est pas une dépendance du projet. Lancer : npm run test:dom:stock-plan   (installe jsdom sans l'ajouter au projet).
// Le contrôle toujours actif est `npm run check:stock-plan` (règles pures, rendu, branchement).
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StockPlan } from '../../src/components/pos/StockPlan';
import * as P from '../../src/utils/stockPlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
// Pas de mise en page dans jsdom : le plan fait 1600 × 1000 px = cases de 100 px (16 × 10)
(g.window.Element.prototype as any).getBoundingClientRect = function () {
  const w = this.hasAttribute && this.hasAttribute('data-stock-canvas') ? 1600 : 0, h = w ? 1000 : 0;
  return { left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0, toJSON() {} };
};

let k = 0; const id: P.IdGen = p => `${p}${++k}`;
let plan = P.emptyPlan();
const fl = P.addFloor(plan, 'Étage 1', id)!; plan = fl.plan;
const a = P.addCube(plan, fl.floorId, 'square', 'A', P.COLORS[0], id)!; plan = a.plan;       // (0,0) 3×3
const b = P.addCube(plan, fl.floorId, 'wide', 'B', P.COLORS[1], id)!; plan = b.plan;         // (3,0) 5×3
plan = P.moveCube(plan, fl.floorId, b.cubeId, 8, 0);                                         // B à (8,0)
const products = [{ id: 'p1', name: 'Riz' }, { id: 'p2', name: 'Sucre' }];
let latest = plan; let changes = 0;
let setQuery: (q: string, ids: string[]) => void = () => {};
const Host: React.FC = () => {
  const [pl, setPl] = useState(plan);
  const [q, setQ] = useState<{ q: string; ids: string[] }>({ q: '', ids: [] });
  setQuery = (query, ids) => setQ({ q: query, ids });
  return <StockPlan plan={pl} onChange={p => { changes++; latest = p; setPl(p); }} products={products} query={q.q} litIds={new Set(q.ids)} onClose={() => {}} t={(fr) => fr} />;
};
const el = document.createElement('div'); document.body.appendChild(el);
await act(async () => { createRoot(el).render(<Host />); });

const cubeEl = (cid: string) => el.querySelector(`[data-stock-cube="${cid}"]`) as HTMLElement;
const cubeOf = (cid: string) => latest.floors[0].cubes.find(c => c.id === cid)!;
const ptr = (type: string, o: any = {}) => new g.window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, ...o });
const fire = async (target: Element, ev: Event) => { await act(async () => { target.dispatchEvent(ev); }); };
const click = async (target: Element) => fire(target, new g.window.MouseEvent('click', { bubbles: true, cancelable: true }));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const drag = async (cid: string, dx: number, dy: number, o: any = {}) => {
  const t = cubeEl(cid);
  const { hold, ...po } = o; o = po; // `hold` : appui long en ms avant de bouger (doigt : 450 ms au moins avant de pouvoir déplacer)
  await fire(t, ptr('pointerdown', { clientX: 100, clientY: 100, ...o }));
  if (hold) await act(async () => { await sleep(hold); });
  await fire(t, ptr('pointermove', { clientX: 100 + dx, clientY: 100 + dy, ...o }));
  await fire(t, ptr('pointerup', { clientX: 100 + dx, clientY: 100 + dy, ...o }));
};
const key = async (cid: string, kk: string, shift = false) => fire(cubeEl(cid), new g.window.KeyboardEvent('keydown', { key: kk, shiftKey: shift, bubbles: true, cancelable: true }));
const typeInto = async (input: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(g.window.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { set.call(input, value); input.dispatchEvent(new g.window.Event('input', { bubbles: true })); });
};

ok(!!cubeEl(a.cubeId) && !!cubeEl(b.cubeId) && cubeEl(a.cubeId).className.includes('touch-none') && cubeEl(a.cubeId).className.includes('cursor-grab'), 'au départ : deux cubes à l\'écran ; le doigt ne fait pas défiler la page (touch-none)');

// --- glisser à la souris ---
await drag(a.cubeId, 300, 200);
ok(cubeOf(a.cubeId).x === 3 && cubeOf(a.cubeId).y === 2 && changes === 1, `glisser de (+300, +200) px = (+3, +2) cases : A est en (${cubeOf(a.cubeId).x}, ${cubeOf(a.cubeId).y})`);
ok(cubeEl(a.cubeId).style.transform === '' && cubeEl(a.cubeId).style.left === `${(3 / 16) * 100}%`, 'après le relâchement : plus de décalage provisoire, le cube est à sa nouvelle place');
ok(el.querySelector('[data-stock-cube-name]') !== null, 'toucher / glisser un cube le choisit : son panneau de modification s\'ouvre');

// --- pendant le glissement : rouge si la place est prise ---
{
  const t = cubeEl(a.cubeId);
  await fire(t, ptr('pointerdown', { clientX: 100, clientY: 100 }));
  await fire(t, ptr('pointermove', { clientX: 100 + 500, clientY: 100 - 200 })); // vers B (x = 8, y = 0)
  ok(t.style.outline.includes('rgb(239, 68, 68)') || t.style.outline.includes('#ef4444'), 'pendant le glissement sur un autre cube : contour ROUGE (place prise)');
  ok(/translate3d\(500px, -200px/.test(t.style.transform), 'le cube suit le doigt avec transform (aucun rendu React pendant le glissement)');
  const before = changes;
  await fire(t, ptr('pointerup', { clientX: 100 + 500, clientY: 100 - 200 }));
  ok(changes === before && cubeOf(a.cubeId).x === 3 && cubeOf(a.cubeId).y === 2 && t.style.transform === '' && t.style.outline === '', 'relâché sur B : refusé, A revient à sa place (3, 2), plus de rouge');
}

// --- hors de l'étage ---
await drag(a.cubeId, 9000, 9000);
ok(cubeOf(a.cubeId).x === 13 && cubeOf(a.cubeId).y === 7, `tiré très loin en bas à droite : s'arrête au bord (${cubeOf(a.cubeId).x}, ${cubeOf(a.cubeId).y}) = 16 − 3, 10 − 3`);
await drag(a.cubeId, -9000, -9000);
ok(cubeOf(a.cubeId).x === 0 && cubeOf(a.cubeId).y === 0, 'tiré très loin en haut à gauche : s\'arrête à (0, 0)');

// --- simple toucher = pas de déplacement ---
{
  const before = changes;
  await drag(a.cubeId, 2, 2);
  ok(changes === before && cubeOf(a.cubeId).x === 0 && cubeOf(a.cubeId).y === 0, 'un simple toucher (2 px) ne déplace pas le cube');
}

// --- au doigt ---
{
  const before = changes;
  await drag(a.cubeId, 100, 0, { pointerType: 'touch', pointerId: 6 });
  ok(changes === before && cubeOf(a.cubeId).x === 0, 'au doigt SANS appui long : le cube ne bouge pas (le doigt fait défiler la page)');
}
await drag(a.cubeId, 100, 0, { pointerType: 'touch', pointerId: 7, hold: 520 });
ok(cubeOf(a.cubeId).x === 1, 'au doigt APRÈS un appui long (0,5 s) : même déplacement');

// --- autre pointeur pendant un glissement : ignoré ---
{
  const t = cubeEl(a.cubeId), before = changes;
  await fire(t, ptr('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));
  await fire(t, ptr('pointermove', { clientX: 400, clientY: 100, pointerId: 2 }));
  await fire(t, ptr('pointerup', { clientX: 400, clientY: 100, pointerId: 2 }));
  ok(changes === before, 'un deuxième doigt pendant un glissement est ignoré');
  await fire(t, ptr('pointercancel', { clientX: 100, clientY: 100, pointerId: 1 }));
  ok(t.style.transform === '' && cubeOf(a.cubeId).x === 1, 'glissement annulé (pointercancel) : le cube reste où il était');
}

// --- clavier ---
await key(a.cubeId, 'ArrowRight');
ok(cubeOf(a.cubeId).x === 2, 'flèche droite : 1 case');
await key(a.cubeId, 'ArrowDown', true);
ok(cubeOf(a.cubeId).y === 3, 'Maj + flèche bas : 3 cases');
await key(a.cubeId, 'ArrowLeft'); await key(a.cubeId, 'ArrowLeft'); await key(a.cubeId, 'ArrowLeft');
ok(cubeOf(a.cubeId).x === 0, 'flèches : s\'arrête au bord gauche');
const kb = changes; await key(a.cubeId, 'a');
ok(changes === kb, 'une autre touche ne fait rien');

// --- forme et taille ---
await click(el.querySelector('[data-stock-shape="tall"]')!);
ok(cubeOf(a.cubeId).w === 3 && cubeOf(a.cubeId).h === 5 && cubeOf(a.cubeId).shape === 'tall', 'bouton « Boîte haute » : 3 × 5');
await click(el.querySelector('[data-stock-size-plus="w"]')!);
ok(cubeOf(a.cubeId).w === 4, 'largeur + : 4');
await click(el.querySelector('[data-stock-size-minus="h"]')!);
ok(cubeOf(a.cubeId).h === 4, 'hauteur − : 4');
await click(el.querySelectorAll('[data-stock-colors] button')[3]);
ok(cubeOf(a.cubeId).color === P.COLORS[3] && /rgb\(239, 68, 68\)|#ef4444/.test(cubeEl(a.cubeId).style.borderColor), 'pastille de couleur : le cube change de couleur');

// --- noms tapés ---
{
  const inp = el.querySelector('[data-stock-cube-name]') as HTMLInputElement;
  await typeInto(inp, 'Rayon '); await typeInto(inp, 'Rayon 1');
  ok(cubeOf(a.cubeId).label === 'Rayon 1', 'nom du cube tapé : « Rayon 1 »');
  const fn = el.querySelector('[data-stock-floor-name]') as HTMLInputElement;
  await typeInto(fn, 'Haut ');
  ok(latest.floors[0].name === 'Haut ' && (el.querySelector('[data-stock-floor-name]') as HTMLInputElement).value === 'Haut ', 'nom d\'étage : l\'espace tapé reste dans le champ');
  await typeInto(fn, 'Haut 1');
}

// --- ajouter un cube, un étage ---
const nCubes = latest.floors[0].cubes.length;
await click(el.querySelector('[data-stock-add-cube="small"]')!);
ok(latest.floors[0].cubes.length === nCubes + 1, 'bouton « + Petit cube » : un cube de plus');
await click(el.querySelector('[data-stock-add-floor]')!);
ok(latest.floors.length === 2 && el.querySelectorAll('[data-stock-floor]').length === 2 && !!el.querySelector('[data-stock-empty]') === false && el.querySelectorAll('[data-stock-cube]').length === 0, 'bouton « + Étage » : 2e étage, vide, ouvert');
await click(el.querySelectorAll('[data-stock-floor]')[0]);
ok(el.querySelectorAll('[data-stock-cube]').length === latest.floors[0].cubes.length, 'revenir au 1er étage : ses cubes sont là');

// --- produits ---
await drag(b.cubeId, 0, 0); // un toucher choisit le cube
await click(el.querySelector('[data-stock-assign="p1"]')!);
ok(P.locate(latest, 'p1')?.cubeId === b.cubeId && !!el.querySelector('[data-stock-unassign="p1"]'), 'produit « Riz » rangé dans B : visible dans le cube');
await drag(a.cubeId, 0, 0);
await click(el.querySelector('[data-stock-assign="p1"]')!);
ok(P.locate(latest, 'p1')?.cubeId === a.cubeId && latest.floors[0].cubes.filter(c => c.products.includes('p1')).length === 1, 'le même produit rangé dans A : il QUITTE B (un seul emplacement)');
await click(el.querySelector('[data-stock-unassign="p1"]')!);
ok(P.locate(latest, 'p1') === null, 'bouton ✕ : le produit n\'a plus d\'emplacement');
await click(el.querySelector('[data-stock-assign="p1"]')!);

// --- recherche : le cube s'allume, et le bon étage s'ouvre ---
await click(el.querySelectorAll('[data-stock-floor]')[1]); // on est sur l'étage vide
ok(el.querySelectorAll('[data-stock-cube]').length === 0, 'étage 2 ouvert (vide)');
await act(async () => { setQuery('riz', ['p1']); });
ok(el.querySelectorAll('[data-stock-cube]').length > 0 && !!el.querySelector('[data-stock-lit]') && (el.querySelector('[data-stock-found]')?.textContent || '').includes('Haut 1'), 'recherche « riz » depuis l\'étage 2 : on passe sur l\'étage du produit, son cube s\'allume, l\'emplacement est écrit');
await act(async () => { setQuery('', []); });
ok(!el.querySelector('[data-stock-lit]') && !el.querySelector('[data-stock-found]'), 'recherche vidée : plus rien d\'allumé');

ok(P.cleanPlan(JSON.parse(JSON.stringify(latest))).floors[0].cubes.length === latest.floors[0].cubes.length, 'à la fin : le plan relu est identique (aucun cube hors de l\'étage ni en chevauchement)');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
