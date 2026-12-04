// Contrôle du tri de la grille de la Caisse (C13 / P1) : règles pures (src/utils/posSort.ts), branchement dans searchProducts et dans PosPage.
// Sans réseau ni écran. Lancer : npm run check:pos-sort
import fs from 'node:fs';
import { cleanPosSort, toggleSortKey, sortHits, readPosSort, writePosSort, POS_SORT_STORAGE, MAX_SORT, type PosSort } from '../src/utils/posSort';
import { searchProducts } from '../src/utils/pos';
import type { Product } from '../src/types';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const J = (x: unknown) => JSON.stringify(x);

const prod = (id: string, name: string, sell: number): Product => ({ id, name, category: '', unit: 'unité', buy_price_ar: 0, sell_price_ar: sell, alert_threshold: 0 });
const P = [prod('a', 'Riz', 2800), prod('b', 'Éponge', 500), prod('c', 'Lait', 3500), prod('d', 'Savon', 1500), prod('e', 'Sel', 0), prod('f', 'Huile', 1500)];
const Q = new Map<string, number>([['a', 10], ['b', 0], ['c', 4], ['d', 25], ['e', 7], ['f', 4]]);
const names = (s: PosSort, q = '') => searchProducts(P, Q, q, 60, s).map(h => h.product.name).join(',');

// ---------- cleanPosSort ----------
ok(J(cleanPosSort(undefined)) === '[]' && J(cleanPosSort('x')) === '[]' && J(cleanPosSort({})) === '[]' && J(cleanPosSort(null)) === '[]', 'valeur fausse = « Tous » (liste vide)');
ok(J(cleanPosSort([{ key: 'price', desc: true }])) === '[{"key":"price","desc":true}]', 'un critère valide est gardé');
ok(J(cleanPosSort([{ key: 'bidon' }, { key: 'name' }, null, 5])) === '[{"key":"name","desc":false}]', 'critère inconnu, null et nombre jetés ; desc absent = croissant');
ok(J(cleanPosSort([{ key: 'name' }, { key: 'name', desc: true }])) === '[{"key":"name","desc":false}]', 'un même critère deux fois = gardé une seule fois');
ok(cleanPosSort([{ key: 'name' }, { key: 'price' }, { key: 'qty' }]).length === MAX_SORT && MAX_SORT === 2, '2 critères au plus');
ok(cleanPosSort([{ key: 'name', desc: 'oui' as any }])[0].desc === false, 'desc doit être vrai (booléen) pour compter');

// ---------- toggleSortKey : ↑ → ↓ → retiré ; 3e critère = le plus ancien sort ----------
let s: PosSort = [];
s = toggleSortKey(s, 'price'); ok(J(s) === '[{"key":"price","desc":false}]', '1er appui : ajouté, croissant');
s = toggleSortKey(s, 'price'); ok(J(s) === '[{"key":"price","desc":true}]', '2e appui : décroissant');
s = toggleSortKey(s, 'price'); ok(J(s) === '[]', '3e appui : retiré (retour à « Tous »)');
s = toggleSortKey(toggleSortKey([], 'price'), 'qty'); ok(J(s.map(x => x.key)) === '["price","qty"]', 'on peut choisir 2 critères, dans l\'ordre des appuis');
s = toggleSortKey(s, 'name'); ok(J(s.map(x => x.key)) === '["qty","name"]', 'un 3e critère remplace le plus ancien');
s = toggleSortKey(toggleSortKey(toggleSortKey([], 'price'), 'qty'), 'price'); ok(J(s) === '[{"key":"price","desc":true},{"key":"qty","desc":false}]', 'changer le sens du 1er garde le 2e');
ok(J(toggleSortKey('mauvais' as any, 'name')) === '[{"key":"name","desc":false}]', 'entrée fausse : repart de « Tous »');

// ---------- ordre habituel (aucun critère) ----------
ok(names([]) === 'Huile,Lait,Riz,Savon,Sel,Éponge', '« Tous » : l\'ordre habituel (épuisés en dernier, puis par nom)');

// ---------- tri par nom, prix, quantité ----------
ok(names([{ key: 'name', desc: false }]) === 'Éponge,Huile,Lait,Riz,Savon,Sel', 'nom A→Z : les accents ne comptent pas (Éponge avant Huile)');
ok(names([{ key: 'name', desc: true }]) === 'Sel,Savon,Riz,Lait,Huile,Éponge', 'nom Z→A');
ok(names([{ key: 'price', desc: false }]) === 'Éponge,Huile,Savon,Riz,Lait,Sel', 'prix croissant : le produit SANS prix (Sel) passe en dernier');
ok(names([{ key: 'price', desc: true }]) === 'Lait,Riz,Huile,Savon,Éponge,Sel', 'prix décroissant : le produit SANS prix reste dernier (égalité Huile/Savon : ordre d\'avant)');
ok(names([{ key: 'qty', desc: false }]) === 'Éponge,Huile,Lait,Sel,Riz,Savon', 'quantité croissante : les épuisés d\'abord (Éponge), égalité Huile/Lait (4 chacun) : l\'ordre d\'avant est gardé');
ok(names([{ key: 'qty', desc: true }]) === 'Savon,Riz,Sel,Huile,Lait,Éponge', 'quantité décroissante (égalité Huile/Lait : l\'ordre d\'avant est gardé)');

// ---------- 2 critères : le 2e départage ----------
ok(names([{ key: 'price', desc: false }, { key: 'name', desc: true }]) === 'Éponge,Savon,Huile,Riz,Lait,Sel', 'prix ↑ puis nom ↓ : Savon avant Huile (même prix 1500)');
ok(names([{ key: 'qty', desc: false }, { key: 'price', desc: true }]) === 'Éponge,Lait,Huile,Sel,Riz,Savon', 'quantité ↑ puis prix ↓ : Lait (3500) avant Huile (1500) à quantité égale (4)');

// ---------- sortHits ne change pas l'entrée, ni la liste si rien n'est choisi ----------
const hits = searchProducts(P, Q, '', 60);
const before = J(hits.map(h => h.product.id));
sortHits(hits, [{ key: 'price', desc: true }]);
ok(J(hits.map(h => h.product.id)) === before, 'le tri travaille sur une copie : la liste d\'origine ne bouge pas');
ok(sortHits(hits, []) === hits, 'aucun critère : la même liste est rendue');

// ---------- le tri choisi ne s'applique PAS quand on tape (la pertinence et le scanner gardent la main) ----------
const withCode = [{ ...prod('x', 'Riz parfumé', 5000), code: '3760' }, prod('y', 'Riz', 900), prod('z', 'Riz long', 1200)];
const qx = new Map<string, number>([['x', 3], ['y', 3], ['z', 3]]);
const typed = (s: PosSort) => searchProducts(withCode, qx, 'riz', 60, s).map(h => h.product.id).join(',');
ok(typed([]) === typed([{ key: 'price', desc: true }]) && typed([]) === typed([{ key: 'qty', desc: false }]), 'recherche tapée : le tri choisi ne change rien (ordre de pertinence)');
ok(searchProducts(withCode, qx, '3760', 60, [{ key: 'price', desc: false }])[0].product.id === 'x', 'code scanné : le produit du code reste premier, quel que soit le tri');

// ---------- le tri passe AVANT la coupe à `limit` ----------
const many = Array.from({ length: 100 }, (_, i) => prod('p' + i, 'P' + String(i).padStart(3, '0'), (i + 1) * 100));
const topPrice = searchProducts(many, new Map(many.map(p => [p.id, 5])), '', 5, [{ key: 'price', desc: true }]).map(h => h.product.sell_price_ar);
ok(J(topPrice) === J([10000, 9900, 9800, 9700, 9600]), 'limite 5 + prix décroissant : on garde les 5 plus chers de TOUS, pas des 5 premiers par nom');

// ---------- gardé sur l'appareil ----------
const mem = new Map<string, string>();
const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
writePosSort(store, [{ key: 'qty', desc: true }, { key: 'name', desc: false }]);
ok(mem.has(POS_SORT_STORAGE) && J(readPosSort(store)) === '[{"key":"qty","desc":true},{"key":"name","desc":false}]', 'écrit puis relu sur l\'appareil');
mem.set(POS_SORT_STORAGE, '{pas du json'); ok(J(readPosSort(store)) === '[]', 'contenu abîmé = « Tous »');
ok(J(readPosSort(null)) === '[]' && (() => { try { writePosSort(null, [{ key: 'name', desc: false }]); writePosSort({ setItem() { throw new Error('plein'); } }, []); return true; } catch { return false; } })(), 'stockage absent ou qui refuse d\'écrire : aucune erreur');

// ---------- branchement dans l'écran ----------
const page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const bar = fs.readFileSync('src/components/pos/PosSortBar.tsx', 'utf8');
ok(/readPosSort\(/.test(page) && /writePosSort\(/.test(page) && /searchProducts\(products, qty, query, 60, sort[,)]/.test(page), 'PosPage : tri lu au départ, écrit au changement, donné à la recherche');
ok(/<PosSortBar sort=\{sort\} onChange=\{setSort\}/.test(page) && /products\.length > 1/.test(page), 'PosPage : puces affichées seulement s\'il y a au moins 2 produits');
ok(/if \(!query\.trim\(\)\) return;/.test(page), 'PosPage : « Entrée » dans une recherche vide n\'ajoute rien (le tri rendrait le « premier » produit arbitraire)');
ok(/data-pos-sort-all/.test(bar) && /data-pos-sort-key=\{c\.key\}/.test(bar) && /aria-pressed/.test(bar) && /role="group"/.test(bar), 'puces : « Tous » + 3 critères, état annoncé aux lecteurs d\'écran');
ok(/min-h-\[44px\]/.test(bar), 'puces : cible tactile de 44 px');
ok(/Nom/.test(bar) && /Name/.test(bar) && /Quantité/.test(bar) && /Quantity/.test(bar) && /Price/.test(bar), 'puces : textes FR et EN');
ok(/key: 'favorite'/.test(bar) && /Favoris/.test(bar) && /Favorites/.test(bar), 'puces : « Favoris » (FR et EN), première puce après « Tous »');
ok(bar.indexOf("key: 'favorite'") < bar.indexOf("key: 'name'"), 'puces : « Favoris » avant « Nom »');

// ---------- C13 / P4 : tri par favori ----------
const FP = [{ ...prod('a', 'Riz', 2800), favorite: false }, { ...prod('b', 'Éponge', 500), favorite: true }, { ...prod('c', 'Lait', 3500) }, { ...prod('d', 'Savon', 1500), favorite: true }];
const FQ = new Map<string, number>([['a', 10], ['b', 3], ['c', 4], ['d', 25]]);
const fnames = (sort: PosSort, q = '') => searchProducts(FP, FQ, q, 60, sort).map(h => h.product.name).join(',');
ok(J(toggleSortKey([], 'favorite')) === '[{"key":"favorite","desc":true}]', '« Favoris » : le 1er appui met les favoris EN PREMIER (décroissant)');
ok(fnames([{ key: 'favorite', desc: true }]) === 'Éponge,Savon,Lait,Riz', 'tri favoris ↓ : Éponge et Savon d\'abord, puis les autres (ordre habituel gardé dans chaque groupe)');
ok(fnames([{ key: 'favorite', desc: false }]) === 'Lait,Riz,Éponge,Savon', 'tri favoris ↑ : les non-favoris d\'abord');
ok(fnames([{ key: 'favorite', desc: true }, { key: 'price', desc: false }]) === 'Éponge,Savon,Riz,Lait', '2 critères : favoris ↓ puis prix ↑ (Éponge 500 avant Savon 1 500 ; Riz 2 800 avant Lait 3 500)');
ok(fnames([{ key: 'favorite', desc: true }], 'riz') === fnames([], 'riz'), 'recherche tapée : le tri « Favoris » ne change rien (pertinence)');
ok(J(searchProducts(FP, FQ, '', 60, []).map(h => [h.product.id, h.favorite]).sort()) === '[["a",false],["b",true],["c",false],["d",true]]', 'chaque résultat porte son favori (champ absent = faux)');
ok(J(cleanPosSort([{ key: 'favorite', desc: true }])) === '[{"key":"favorite","desc":true}]', '« favorite » est un critère connu (relu depuis l\'appareil)');

// ---------- C13 / P4 : étoile sur la carte et dans la fiche ----------
const card = fs.readFileSync('src/components/pos/PosProductCard.tsx', 'utf8');
const stock = fs.readFileSync('src/views/admin/StockTab.tsx', 'utf8');
ok(/onToggleFavorite=\{\(\) => db\.setProductFavorite\(h\.product\.id, h\.product\.favorite !== true\)\}/.test(page), 'PosPage : l\'étoile marque ou démarque le produit (partagé)');
ok(/data-pos-fav=\{fav \? 'on' : 'off'\}/.test(card) && /aria-pressed=\{fav\}/.test(card) && /w-9 h-9/.test(card), 'carte : l\'étoile est un vrai bouton (état annoncé), de 36 px, à côté de la carte (pas dedans)');
ok(/<div className="relative h-full" data-pos-card>/.test(card) && /<\/button>\n    \{onToggleFavorite \?/.test(card), 'carte : l\'étoile est un frère du bouton de la carte (un bouton ne contient jamais un bouton)');
ok(/data-pos-fav-badge/.test(card) && /pointer-events-none/.test(card), 'carte : sans droit de marquer, un favori montre une étoile simple (non cliquable)');
ok(/aria-label=\{fav \? t\(`Retirer/.test(card) && /Make \$\{product\.name\} a favorite/.test(card) && /partagé avec tous/.test(card), 'carte : textes FR et EN, « partagé avec tous » dit');
ok(/favorite: pEdit\.favorite/.test(stock) && /data-stock-fav/.test(stock) && /Favori de la Caisse/.test(stock), 'Stockage : case « Favori de la Caisse » dans la fiche produit, envoyée avec le produit');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
