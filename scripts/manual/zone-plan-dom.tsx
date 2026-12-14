// ESSAI MANUEL du plan de zones (Réglages → Zones) dans un DOM simulé (jsdom) : le VRAI composant PosZonePlanEditor, les VRAIES règles (utils/zonePlan.ts), de VRAIS clics.
// Le serveur est simulé (version, conflit, coupure) avec le VRAI nettoyage du serveur (df-api, gridClean). Pas dans `check:all` : jsdom n'est pas une dépendance du projet.
// Lancer : npm run test:dom:zone-plan   (installe jsdom sans l'ajouter au projet).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { db } from '../../src/db/store';
import { PosZonePlanEditor } from '../../src/components/pos/PosZonePlanEditor';
import { ZoneOrderField, ZonePicker } from '../../src/components/ZonePicker';
import { cleanGrid, defaultGrid, type ZoneGrid } from '../../src/utils/zonePlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
localStorage.clear();

// ---- faux serveur ----
let srvGrid: ZoneGrid = defaultGrid(), srvVersion = 0, online = true, saves = 0;
(db as any).posSellerZones = async () => (online ? { ok: true, status: 200, grid: srvGrid, version: srvVersion } : { ok: false, status: 0, grid: defaultGrid(), version: 0 });
(db as any).posSellerZonesSave = async (_s: string, grid: ZoneGrid, base: number) => {
  if (!online) return { ok: false, status: 0, conflict: false, grid, version: base };
  saves++;
  if (base !== srvVersion) return { ok: true, status: 200, conflict: true, grid: srvGrid, version: srvVersion };
  srvGrid = cleanGrid(grid); srvVersion++;
  return { ok: true, status: 200, conflict: false, grid: srvGrid, version: srvVersion };
};

const opened: string[] = [];
const products = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3', zone_id: 'inconnue' }];
const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
await act(async () => { root.render(<PosZonePlanEditor storageId="main" storageName="Stockage 1" products={products} onOpenZone={id => opened.push(id)} t={(fr: string) => fr} />); });
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 5)); }); };
const q = (s: string) => el.querySelector(s) as HTMLElement | null;
const qa = (s: string) => Array.from(el.querySelectorAll(s)) as HTMLElement[];
const click = async (e: HTMLElement | null) => { if (!e) throw new Error('élément introuvable'); await act(async () => { e.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); await flush(); };
const type = async (e: HTMLInputElement, v: string) => { await act(async () => { const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!; set.call(e, v); e.dispatchEvent(new window.Event('input', { bubbles: true })); }); };
const blur = async (e: HTMLElement) => { await act(async () => { e.dispatchEvent(new window.FocusEvent('blur', { bubbles: false })); e.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })); }); await flush(); };
const tiles = () => qa('[data-pos-zone-tile]');
const mode = async (m: 'view' | 'edit') => click(q(`[data-pos-zone-mode="${m}"]`));
await flush();

// ---- vue plan ----
ok(tiles().length === 1 && tiles()[0].textContent!.includes('Accueil') && tiles()[0].textContent!.includes('3 produits'), 'vue plan : une zone « Accueil » avec les 3 produits (dont celui d\'une zone inconnue)');
ok(q('[data-pos-zone-size]') === null && q('[data-pos-zone-panel]') === null, 'vue plan : pas de commandes de modification');
await click(tiles()[0]);
ok(opened.join() === 'home', 'vue plan : toucher une zone l\'ouvre sur la page de vente');

// ---- modifier : lignes et colonnes ----
await mode('edit');
ok(q('[data-pos-zone-size]') !== null && (q('[data-pos-zone-rm-row]') as HTMLButtonElement).disabled && (q('[data-pos-zone-rm-col]') as HTMLButtonElement).disabled, 'modifier : grille 1 × 1, on ne peut rien enlever');
await click(q('[data-pos-zone-add-col]')); await click(q('[data-pos-zone-add-row]'));
ok(srvGrid.cols === 2 && srvGrid.rows === 2 && srvVersion === 2 && qa('[data-pos-zone-empty]').length === 3, 'ajouter une colonne puis une ligne : 2 × 2, enregistré par le serveur (version 2), 3 cases vides');

// ---- créer une zone ----
await click(qa('[data-pos-zone-empty]')[0]);
ok(q('[data-pos-zone-panel]') !== null && q('[data-pos-zone-create]') !== null, 'case vide touchée : le panneau « Nouvelle zone »');
await type(q('[data-pos-zone-name]') as HTMLInputElement, 'Cave');
await click(q('[data-pos-zone-color="#8ECAE6"]'));
await click(q('[data-pos-zone-create]'));
ok(srvGrid.zones.length === 2 && srvGrid.zones.some(z => z.name === 'Cave' && z.color === '#8ECAE6'), 'créer « Cave » avec sa couleur : enregistrée par le serveur');
ok(tiles().length === 2 && tiles().some(t => t.textContent!.includes('Cave')) && (q('[data-pos-zone-name]') as HTMLInputElement).value === 'Cave', 'la zone créée est choisie, son nom est dans le champ');

// ---- renommer, bloquer ----
const nameInput = q('[data-pos-zone-name]') as HTMLInputElement;
await type(nameInput, 'Grande cave'); await blur(nameInput);
ok(srvGrid.zones.some(z => z.name === 'Grande cave'), 'renommer : enregistré en quittant le champ');
await click(q('[data-pos-zone-block]'));
ok(srvGrid.zones.find(z => z.name === 'Grande cave')!.status === 'blocked' && q('[data-pos-zone-block]')!.textContent!.includes('Débloquer'), 'bloquer : enregistré, le bouton devient « Débloquer »');
await click(q('[data-pos-zone-block]'));
ok(srvGrid.zones.find(z => z.name === 'Grande cave')!.status === 'active', 'débloquer');

// ---- déplacer ----
const caveId = srvGrid.zones.find(z => z.name === 'Grande cave')!.id;
await click(q('[data-pos-zone-move]'));
ok(q('[data-pos-zone-moving]') !== null, 'déplacer : le message « Touche la case »');
await click(qa('[data-pos-zone-empty]')[1]);
ok(srvGrid.slots.indexOf(caveId) > 0 && srvGrid.zones.length === 2, 'déplacer vers une case vide : enregistré');
const homeSlot = srvGrid.slots.indexOf('home');
await click(qa('[data-pos-zone-tile]').find(t => t.dataset.posZoneTile === caveId)!); // la choisir
await click(q('[data-pos-zone-move]')); await click(qa('[data-pos-zone-tile]').find(t => t.dataset.posZoneTile === 'home')!);
ok(srvGrid.slots.indexOf(caveId) === homeSlot && srvGrid.slots.indexOf('home') > 0 || srvGrid.slots.indexOf(caveId) === homeSlot, 'déplacer sur une zone occupée : elles échangent leur place');

// ---- « Accueil » protégée ----
await click(qa('[data-pos-zone-tile]').find(t => t.dataset.posZoneTile === 'home')!);
ok(q('[data-pos-zone-home-note]') !== null && q('[data-pos-zone-block]') === null && q('[data-pos-zone-delete]') === null, '« Accueil » : ni bloquer ni supprimer (une note le dit)');

// ---- lignes et colonnes : refus si occupée ----
const rmRow = q('[data-pos-zone-rm-row]') as HTMLButtonElement, rmCol = q('[data-pos-zone-rm-col]') as HTMLButtonElement;
ok(rmRow.disabled !== (srvGrid.slots.slice(2).every(s => s === null)) && rmCol.disabled !== ([1, 3].every(i => srvGrid.slots[i] === null)), 'enlever une ligne ou une colonne : permis seulement si elle est vide');

// ---- supprimer ----
await click(qa('[data-pos-zone-tile]').find(t => t.dataset.posZoneTile === caveId)!);
await click(q('[data-pos-zone-delete]'));
ok(q('[data-pos-zone-confirm]') !== null && srvGrid.zones.length === 2, 'supprimer : une confirmation d\'abord, rien n\'est encore supprimé');
await click(q('[data-pos-zone-delete-yes]'));
ok(srvGrid.zones.length === 1 && tiles().length === 1 && tiles()[0].textContent!.includes('3 produits'), 'supprimer : la zone disparaît, ses produits restent comptés dans « Accueil »');

// ---- réseau coupé ----
const v = srvVersion; online = false;
await click(q('[data-pos-zone-add-col]'));
ok(srvVersion === v && /Pas enregistré/.test(q('[data-pos-zone-msg]')?.textContent || '') && srvGrid.cols === 2, 'réseau coupé : message, plan inchangé');
online = true;

// ---- conflit : le plan a été modifié ailleurs ----
srvGrid = cleanGrid({ ...srvGrid, cols: 3, slots: [...srvGrid.slots.slice(0, 1), null, null, ...srvGrid.slots.slice(1)].slice(0, 3 * srvGrid.rows) }); srvVersion += 5; // un autre appareil enregistre
await click(q('[data-pos-zone-add-row]'));
ok(/modifié ailleurs/.test(q('[data-pos-zone-msg]')?.textContent || '') && qa('[data-pos-zone-grid] > *').length === srvGrid.cols * srvGrid.rows, 'conflit : message « modifié ailleurs », on voit la version du serveur, rien n\'est écrasé');

// ---- copie sur l'appareil + évènement pour la page de vente ----
ok(JSON.parse(localStorage.getItem('df-zone-grid:main') || '{}').cols === srvGrid.cols, 'la dernière grille est gardée sur l\'appareil');

// ---- choix de la zone et champ « Ordre » d'un produit ----
{
  const g2 = cleanGrid({ cols: 3, rows: 1, slots: ['home', 'zb', 'zc'], zones: [{ id: 'home', name: 'Accueil' }, { id: 'zb', name: 'Cave', order: 2 }, { id: 'zc', name: 'Fond', order: 1 }] });
  const el2 = document.createElement('div'); document.body.appendChild(el2); const root2 = createRoot(el2);
  let ord = '', zone = '';
  const draw = async () => { await act(async () => { root2.render(<div><ZonePicker grid={g2} value={zone} onChange={z => { zone = z; }} t={(fr: string) => fr} /><ZoneOrderField grid={g2} value={ord} onChange={v => { ord = v; }} t={(fr: string) => fr} /></div>); }); };
  await draw();
  const opts = Array.from(el2.querySelectorAll('option')).map(o => o.textContent);
  ok(opts.join() === 'Fond,Cave,Accueil', 'choix de la zone : classé par numéro de zone (1 Fond, 2 Cave), puis les zones sans numéro');
  const inp = el2.querySelector('[data-zone-order] input') as HTMLInputElement;
  ok(!!inp && inp.type === 'number' && inp.min === '1' && inp.max === '9999', 'champ « Ordre » : un nombre de 1 à 9999');
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(inp, '4'); inp.dispatchEvent(new window.Event('input', { bubbles: true })); });
  ok(ord === '4', 'champ « Ordre » : la valeur remonte');
  const one = createRoot(document.body.appendChild(document.createElement('div')));
  const hidden = document.createElement('div'); document.body.appendChild(hidden); const r3 = createRoot(hidden);
  await act(async () => { r3.render(<div><ZonePicker grid={defaultGrid()} value="" onChange={() => {}} t={(fr: string) => fr} /><ZoneOrderField grid={defaultGrid()} value="" onChange={() => {}} t={(fr: string) => fr} /></div>); });
  ok(hidden.querySelector('select') === null && hidden.querySelector('input') === null, 'avec « Accueil » seule : ni choix de zone ni champ « Ordre »');
  one.unmount(); r3.unmount(); root2.unmount();
}

root.unmount();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
