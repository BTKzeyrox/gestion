// Contrôle des colonnes de la grille de la Caisse (C13 / P2) : règles pures (src/utils/posCols.ts), branchement dans PosPage, classes Tailwind réellement fabriquées.
// Sans réseau ni écran. Lancer : npm run check:pos-cols
import fs from 'node:fs';
import { cleanPosCols, gridClass, readPosCols, writePosCols, POS_COLS_CHOICES, POS_COLS_STORAGE, type PosCols, densityOf } from '../src/utils/posCols';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };

// ---------- cleanPosCols ----------
ok(POS_COLS_CHOICES.join(',') === 'auto,' + Array.from({ length: 19 }, (_, i) => i + 2).join(','), 'choix : Auto puis 2 à 20');
ok(cleanPosCols('auto') === 'auto' && cleanPosCols(4) === 4 && cleanPosCols('4') === 4 && cleanPosCols(2) === 2 && cleanPosCols('6') === 6, 'valeurs valides gardées (nombre ou texte)');
ok([undefined, null, '', 'abc', 0, 1, 21, 99, -3, 4.5, NaN, '100', {}, [], true].every(v => cleanPosCols(v) === 'auto') && cleanPosCols(20) === 20 && cleanPosCols('12') === 12, 'valeur fausse ou hors de 2 à 20 = Auto ; 12 et "12" acceptés');

// ---------- gridClass : les classes Tailwind sont écrites en entier ----------
const has = (c: PosCols, ...cls: string[]) => cls.every(k => gridClass(c).split(' ').includes(k));
ok(has('auto', 'grid', 'grid-cols-2', 'sm:grid-cols-3', 'xl:grid-cols-4', 'gap-2'), 'Auto = la grille d\'avant (2 / 3 dès 640 px / 4 dès 1280 px)');
for (const k of Array.from({ length: 19 }, (_, i) => i + 2) as PosCols[]) ok(has(k, 'grid', `grid-cols-${k}`, 'gap-2') && !/sm:|xl:|md:|lg:/.test(gridClass(k)), `${k} colonnes : exactement ${k}, sur tous les écrans`);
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
ok(/readPosCols\(/.test(page) && /writePosCols\(/.test(page) && /className=\{(?:gridClass\(cols\)|`\$\{gridClass\(cols\)\}[^`]*`)\}/.test(page), 'PosPage : colonnes lues au départ, écrites au changement, appliquées à la grille');
ok(/onCols: setCols/.test(page) && /products\.length > 1/.test(page), 'PosPage : sélecteur affiché seulement s\'il y a au moins 2 produits');
ok(!/grid-cols-2 sm:grid-cols-3 xl:grid-cols-4/.test(page), 'PosPage : plus de grille écrite en dur (tout passe par gridClass)');
ok(/<select/.test(pick) && /aria-label/.test(pick) && /min-h-\[44px\]/.test(pick) && /POS_COLS_CHOICES\.map/.test(pick), 'sélecteur : une liste (2 à 20), nom annoncé aux lecteurs d\'écran, cible tactile de 44 px');
ok(/Colonnes/.test(pick) && /Columns/.test(pick) && /Number of grid columns/.test(pick), 'sélecteur : textes FR et EN');

// ---------- les classes existent vraiment dans le CSS fabriqué (si le site a été construit) ----------
const dir = 'dist/assets';
const css = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.css')).map(f => fs.readFileSync(`${dir}/${f}`, 'utf8')).join('\n') : '';
if (css) {
  for (const k of Array.from({ length: 19 }, (_, i) => i + 2)) ok(css.includes(`.grid-cols-${k}{`), `CSS fabriqué : grid-cols-${k} existe`);
  ok(css.includes('.sm\\:grid-cols-3') && css.includes('.xl\\:grid-cols-4'), 'CSS fabriqué : les classes de la grille Auto existent');
} else ok(true, 'CSS fabriqué : dist absent, vérification passée (lancer npm run build puis ce contrôle pour la faire)');

// ---------- cases compactes selon le nombre de colonnes ----------
{
  ok(densityOf('auto') === 0 && densityOf(7) === 0 && densityOf(8) === 1 && densityOf(12) === 1 && densityOf(13) === 2 && densityOf(20) === 2, 'densité : normale jusqu\'à 7, compacte 8-12, très étroite 13-20');
  const card = fs.readFileSync('src/components/pos/PosProductCard.tsx', 'utf8');
  ok(/dense\?: 0 \| 1 \| 2/.test(card) && /dense < 2 &&/.test(card) && /dense === 0 &&/.test(card), 'carte : image retirée en très étroit, stock et emplacement seulement en taille normale');
  ok(/densityOf\(cols\)/.test(page) && /densityOf\(cols\)/.test(fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8')), 'les deux pages (responsable et vendeur) passent la densité aux cartes');
}

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
