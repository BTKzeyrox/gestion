// ESSAI MANUEL du pincement (usePinchPlan) dans un DOM simulé (jsdom) : de VRAIS événements tactiles sur un VRAI composant React, y compris le cas du navigateur mobile qui annule les événements « pointeur » (pointercancel) pendant que les doigts bougent.
// Pas dans `check:all` : jsdom n'est pas une dépendance du projet. Lancer : npm run test:dom:pinch-plan   (installe jsdom sans l'ajouter au projet).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { usePinchPlan } from '../../src/utils/usePinchPlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let opened = 0, swiped = 0;
function Page() {
  const pinch = usePinchPlan(() => { opened++; });
  return <div id="area" {...pinch.bind} onPointerUp={() => { if (!pinch.recent()) swiped++; }}><button>produit</button></div>;
}
const host = document.createElement('div'); document.body.appendChild(host);
await act(async () => { createRoot(host).render(<Page />); });
const area = document.getElementById('area')!;
const touch = (type: string, pts: [number, number][]) => {
  const e: any = new window.Event(type, { bubbles: true, cancelable: true });
  e.touches = pts.map(([clientX, clientY]) => ({ clientX, clientY }));
  return act(async () => { area.dispatchEvent(e); });
};
const pointer = (type: string) => act(async () => { area.dispatchEvent(new window.Event(type, { bubbles: true })); });

// 1. Pincement en vertical (le cas qui fait annuler les événements pointeur sur mobile)
await touch('touchstart', [[100, 100]]);
await touch('touchstart', [[100, 100], [100, 400]]);
await touch('touchmove', [[100, 150], [100, 350]]); // 300 → 200 : 67 %
await pointer('pointercancel'); await pointer('pointercancel');
await touch('touchmove', [[100, 200], [100, 300]]);
await touch('touchend', []);
ok(opened === 1, 'pincement vertical : le plan s\'ouvre, une seule fois, même quand le navigateur envoie pointercancel');

// 2. Pincement en diagonale
await touch('touchstart', [[50, 50], [350, 350]]);
await touch('touchmove', [[150, 150], [250, 250]]);
await touch('touchend', []);
ok(opened === 2, 'pincement en diagonale : le plan s\'ouvre');

// 3. Doigts qui s'écartent, ou petit mouvement : rien
await touch('touchstart', [[100, 200], [200, 200]]);
await touch('touchmove', [[80, 200], [220, 200]]);
await touch('touchmove', [[95, 200], [190, 200]]); // 100 → 95 : 95 %
await touch('touchend', []);
ok(opened === 2, 'doigts qui s\'écartent ou qui bougent à peine : rien ne s\'ouvre');

// 4. Un seul doigt : rien
await touch('touchstart', [[100, 100]]);
await touch('touchmove', [[100, 300]]);
await touch('touchend', []);
ok(opened === 2, 'un seul doigt (défilement ou glissement) : rien ne s\'ouvre');

// 5. Le relâchement des doigts après un pincement ne compte pas comme un glissement
await touch('touchstart', [[100, 100], [100, 400]]);
await touch('touchmove', [[100, 200], [100, 300]]);
await pointer('pointerup');
ok(swiped === 0, 'après un pincement, le relâchement n\'est pas pris pour un glissement de zone');
await touch('touchend', []);

// 6. Pavé tactile : Ctrl + molette vers le bas ouvre le plan, une seule fois par geste
const wheel = (dy: number, ctrl: boolean) => act(async () => { const e: any = new window.Event('wheel', { bubbles: true, cancelable: true }); e.deltaY = dy; e.ctrlKey = ctrl; area.dispatchEvent(e); });
const before = opened;
await wheel(-20, true); await wheel(40, false);
ok(opened === before, 'molette sans Ctrl, ou vers le haut (agrandir) : rien ne s\'ouvre');
await wheel(30, true); await wheel(30, true); await wheel(30, true);
ok(opened === before + 1, 'pavé tactile (Ctrl + molette vers le bas) : le plan s\'ouvre une seule fois par geste');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
