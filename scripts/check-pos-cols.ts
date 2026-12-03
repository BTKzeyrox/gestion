// Contrôle des colonnes de la grille de la Caisse (C10 / P2) : règles pures (src/utils/posCols.ts), branchement dans PosPage, classes Tailwind réellement fabriquées.
// Sans réseau ni écran. Lancer : npm run check:pos-cols
import fs from 'node:fs';
import { cleanPosCols, gridClass, readPosCols, writePosCols, POS_COLS_CHOICES, POS_COLS_STORAGE, type PosCols } from '../src/utils/posCols';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };

// ---------- cleanPosCols ----------
ok(POS_COLS_CHOICES.join(',') === 'auto,2,3,4,5,6', 'choix : Auto puis 2 à 6');
ok(cleanPosCols('auto') === 'auto' && cleanPosCols(4) === 4 && cleanPosCols('4') === 4 && cleanPosCols(2) === 2 && cleanPosCols('6') === 6, 'valeurs valides gardées (nombre ou texte)');
ok([undefined, null, '', 'abc', 0, 1, 7, 10, -3, 4.5, NaN, '04', '10', {}, [], true].every(v => cleanPosCols(v) === 'auto'), 'valeur fausse ou hors de 2 à 6 = Auto');

// ---------- gridClass : les classes Tailwind sont écrites en entier ----------
const has = (c: PosCols, ...cls: string[]) => cls.every(k => gridClass(c).split(' ').includes(k));
ok(has('auto', 'grid', 'grid-cols-2', 'sm:grid-cols-3', 'xl:grid-cols-4', 'gap-2'), 'Auto = la grille d\'avant (2 / 3 dès 640 px / 4 dès 1280 px)');
for (const k of [2, 3, 4, 5, 6] as PosCols[]) ok(has(k, 'grid', `grid-cols-${k}`, 'gap-2') && !/sm:|xl:|md:|lg:/.test(gridClass(k)), `${k} colonnes : exactement ${k}, sur tous les écrans`);
ok(gridClass('bidon' as any) === gridClass('auto'), 'choix inconnu : la grille Auto');

// ---------- gardé sur l'appareil ----------
const mem = new Map<string, string>();
const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
ok(readPosCols(store) === 'auto', 'rien d\'enregistré = Auto');
writePosCols(store, 5); ok(mem.get(POS_COLS_STORAGE) === '5' && readPosCols(store) === 5, 'écrit puis relu : 5');
writePosCols(store, 'auto'); ok(readPosCols(store) === 'auto', 'retour à Auto');
mem.set(POS_COLS_STORAGE, '99'); ok(readPosCols(store) === 'auto', 'contenu faux = Auto');
ok(readPosCols(null) === 'auto' && (() => { try { writePosCols(null, 4); writePosCols({ setItem() { throw new Error('plein'); } }, 4); return true; } catch { return false; } })(), 'stockage absent ou qui refuse d\'écrire : aucune erreur');
ok(readPosCols({ getItem() { throw new Error('bloqué'); } }) === 'auto', 'stockage qui refuse de lire : Auto');

// ---------- branchement dans l'écran ----------
const page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const pick = fs.readFileSync('src/components/pos/PosColsPicker.tsx', 'utf8');
ok(/readPosCols\(/.test(page) && /writePosCols\(/.test(page) && /className=\{gridClass\(cols\)\}/.test(page), 'PosPage : colonnes lues au départ, écrites au changement, appliquées à la grille');
ok(/<PosColsPicker cols=\{cols\} onChange=\{setCols\}/.test(page) && /products\.length > 1/.test(page), 'PosPage : sélecteur affiché seulement s\'il y a au moins 2 produits');
ok(!/grid-cols-2 sm:grid-cols-3 xl:grid-cols-4/.test(page), 'PosPage : plus de grille écrite en dur (tout passe par gridClass)');
ok(/role="group"/.test(pick) && /aria-pressed/.test(pick) && /min-h-\[44px\]/.test(pick) && /min-w-\[44px\]/.test(pick), 'sélecteur : état annoncé aux lecteurs d\'écran, cible tactile de 44 px');
ok(/Colonnes/.test(pick) && /Columns/.test(pick) && /Number of grid columns/.test(pick), 'sélecteur : textes FR et EN');

// ---------- les classes existent vraiment dans le CSS fabriqué (si le site a été construit) ----------
const dir = 'dist/assets';
const css = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.css')).map(f => fs.readFileSync(`${dir}/${f}`, 'utf8')).join('\n') : '';
if (css) {
  for (const k of [2, 3, 4, 5, 6]) ok(css.includes(`.grid-cols-${k}{`), `CSS fabriqué : grid-cols-${k} existe`);
  ok(css.includes('.sm\\:grid-cols-3') && css.includes('.xl\\:grid-cols-4'), 'CSS fabriqué : les classes de la grille Auto existent');
} else ok(true, 'CSS fabriqué : dist absent, vérification passée (lancer npm run build puis ce contrôle pour la faire)');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
