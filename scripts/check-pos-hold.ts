// Contrôle C11.3 : appui court/long, mouvement, deux doigts, clavier et branchement des deux Caisses.
import fs from 'node:fs';
import { HOLD_MOVE_PX, HOLD_MS, holdDown, holdMove, holdTimeout, holdUp, idleHold } from '../src/utils/posHold';

let n = 0, failures = 0;
const ok = (condition: boolean, message: string) => { n++; if (!condition) { failures++; console.log(`ECHEC ${message}`); } else console.log(`OK    ${message}`); };
const p = (pointerId: number, x: number, y: number) => ({ pointerId, x, y });

ok(HOLD_MS === 500 && HOLD_MOVE_PX === 8, 'durée 500 ms et déplacement de 8 px');
let s = holdDown(p(1, 10, 10));
ok(s.phase === 'down' && s.pointerId === 1, 'appui court entre dans down');
s = holdUp(1, s);
ok(s.phase === 'idle', 'relâchement avant le délai revient à idle sans long');
s = holdTimeout(holdDown(p(1, 10, 10)));
ok(s.phase === 'long', 'timeout après 500 ms ouvre l’appui long');
ok(holdTimeout(holdMove(p(1, 10 + HOLD_MOVE_PX + 0.1, 10), holdDown(p(1, 10, 10)))).phase === 'moved', 'mouvement supérieur à 8 px annule le long');
ok(holdMove(p(1, 10 + HOLD_MOVE_PX, 10), holdDown(p(1, 10, 10))).phase === 'down', 'mouvement exactement à 8 px ne déclenche pas l’annulation');
ok(holdDown(p(2, 20, 20), holdDown(p(1, 10, 10))).phase === 'moved', 'deuxième doigt annule le premier appui');
ok(holdUp(2, holdDown(p(1, 10, 10))).phase === 'down', 'relâchement d’un autre pointeur ne valide pas le premier');
ok(idleHold().phase === 'idle', 'état initial sans minuterie');

const card = fs.readFileSync('src/components/pos/PosProductCard.tsx', 'utf8');
const dialog = fs.readFileSync('src/components/pos/PosHoldQuantity.tsx', 'utf8');
const admin = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/onPointerDown=\{pointerDown\}/.test(card) && /onPointerMove=\{pointerMove\}/.test(card) && /onPointerCancel/.test(card), 'carte : appui, mouvement et annulation pointer branchés');
ok(/e\.shiftKey && e\.key === 'Enter'/.test(card) && /suppressClick/.test(card), 'carte : Maj+Entrée accessible et pas de double-ajout');
ok(/HOLD_MS|setTimeout/.test(card) && /tap\('light'\)/.test(card), 'carte : une minuterie et vibration à l’ouverture du long');
ok(/allowsDecimal/.test(dialog) && /data-pos-hold-minus/.test(dialog) && /data-pos-hold-plus/.test(dialog) && /data-pos-hold-remove/.test(dialog) && /data-pos-hold-rename/.test(dialog) && /onStep/.test(admin) && /onSetQty/.test(seller), 'appui long = ligne du ticket : − / + / quantité tapée, retirer, renommer (décimales selon l’unité)');
ok(/PosHoldQuantity/.test(admin) && /onHold=\{\(\) => setHoldId/.test(admin), 'responsable : clavier et appui long branchés');
ok(/PosHoldQuantity/.test(seller) && /onHold=\{\(\) => setHoldId/.test(seller), 'vendeur : clavier et appui long branchés');

console.log(`${n - failures}/${n} contrôles réussis`);
if (failures) process.exit(1);
