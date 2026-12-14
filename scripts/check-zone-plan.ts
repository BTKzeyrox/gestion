// Contrôle du plan de zones (phase 1) : règles pures de src/utils/zonePlan.ts (grille, zones, lignes, colonnes, bloquer, supprimer, « Accueil »), sans réseau. Lancer : npm run check:zone-plan
import * as Z from '../src/utils/zonePlan';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
let k = 0; const ids: Z.IdGen = p => `${p}${++k}`;
const home = (g: Z.ZoneGrid) => g.zones.find(z => z.id === Z.HOME_ID);

// ---- départ ----
let g = Z.defaultGrid();
ok(g.cols === 1 && g.rows === 1 && g.slots[0] === 'home' && g.zones.length === 1 && home(g)?.name === 'Accueil' && home(g)?.status === 'active', 'départ : une grille 1 × 1 avec « Accueil »');
ok(JSON.stringify(Z.cleanGrid(g)) === JSON.stringify(g), 'départ : la grille de départ est déjà propre');
for (const bad of [null, undefined, 5, 'x', [], true, {}, { cols: 'a' }]) ok(JSON.stringify(Z.cleanGrid(bad)) === JSON.stringify(Z.defaultGrid()), `nettoyage : ${JSON.stringify(bad)} → grille de départ`);

// ---- lignes et colonnes ----
const g2 = Z.addCol(g)!; const g3 = Z.addRow(g2)!;
ok(g2.cols === 2 && g2.rows === 1 && g2.slots.length === 2 && g3.rows === 2 && g3.slots.length === 4 && g3.slots[0] === 'home', 'ajouter une colonne puis une ligne : la grille passe à 2 × 2, « Accueil » ne bouge pas');
let big = g; for (let i = 0; i < 20; i++) big = Z.addRow(big) ?? big; for (let i = 0; i < 20; i++) big = Z.addCol(big) ?? big;
ok(big.cols === 6 && big.rows === 6 && big.slots.length === 36 && Z.addRow(big) === null && Z.addCol(big) === null, 'limite : 6 lignes et 6 colonnes au plus');
ok(Z.removeRow(g) === null && Z.removeCol(g) === null, 'une grille 1 × 1 ne perd ni ligne ni colonne');
ok(Z.removeRow(g3)?.rows === 1 && Z.removeCol(g3)?.cols === 1, 'enlever la dernière ligne ou colonne quand elle est vide');
const withB = Z.addZone(g3, 3, 'Cave', Z.ZONE_COLORS[1], ids)!;
ok(Z.removeRow(withB.grid) === null && Z.removeCol(withB.grid) === null, 'une ligne ou une colonne qui contient une zone ne s\'enlève pas (aucune zone perdue)');
const colTest = Z.addZone(Z.addCol(Z.addCol(g)!)!, 2, 'Fond', Z.ZONE_COLORS[2], ids)!.grid;
ok(Z.removeCol(colTest) === null && Z.addRow(colTest)!.slots.length === 6, 'colonne du fond occupée : refus ; ajouter une ligne garde les places');
const middle = Z.addCol(Z.addRow(Z.addZone(Z.addCol(g)!, 1, 'B', Z.ZONE_COLORS[1], ids)!.grid)!)!; // 3 colonnes × 2 lignes
ok(middle.cols === 3 && middle.slots.join() === 'home,' + [...middle.slots].slice(1).join() && middle.slots[1] !== null && middle.slots[2] === null && middle.slots.length === 6, 'ajouter une colonne ne change pas la place des zones déjà posées');

// ---- zones ----
const a = Z.addZone(g3, 1, '  Rayon   fruits ', Z.ZONE_COLORS[2], ids)!;
ok(a && a.grid.slots[1] === a.zoneId && Z.zoneById(a.grid, a.zoneId)?.name === 'Rayon fruits' && Z.zoneById(a.grid, a.zoneId)?.status === 'active', 'créer une zone dans une case vide (nom nettoyé, active)');
ok(Z.addZone(a.grid, 1, 'Autre', Z.ZONE_COLORS[0], ids) === null && Z.addZone(a.grid, 0, 'Autre', Z.ZONE_COLORS[0], ids) === null && Z.addZone(a.grid, 99, 'Autre', Z.ZONE_COLORS[0], ids) === null && Z.addZone(a.grid, -1, 'Autre', Z.ZONE_COLORS[0], ids) === null && Z.addZone(a.grid, 1.5, 'x', Z.ZONE_COLORS[0], ids) === null, 'créer : case prise, hors grille ou fausse = refusé');
ok(Z.zoneById(Z.addZone(g3, 2, '', 'rouge', ids)!.grid, 'z' + k)?.name.startsWith('Zone') === true, 'créer sans nom ni couleur connue : « Zone N » et une couleur de la liste');
let full = big; let made = 0; for (let i = 0; i < 36; i++) { const r = Z.addZone(full, i, 'z', Z.ZONE_COLORS[0], ids); if (r) { full = r.grid; made++; } }
ok(made === 35 && full.zones.length === 36 && Z.addZone(full, 0, 'x', Z.ZONE_COLORS[0], ids) === null, 'limite : 36 zones (la 36e case est « Accueil »)');
const mv = Z.moveZone(a.grid, a.zoneId, 3);
ok(mv.slots[3] === a.zoneId && mv.slots[1] === null && mv.zones.length === a.grid.zones.length, 'déplacer une zone vers une case vide');
const sw = Z.moveZone(a.grid, a.zoneId, 0);
ok(sw.slots[0] === a.zoneId && sw.slots[1] === 'home', 'déplacer sur une zone occupée : elles échangent leur place (« Accueil » aussi)');
ok(Z.moveZone(a.grid, a.zoneId, 1) === a.grid && Z.moveZone(a.grid, a.zoneId, 99) === a.grid && Z.moveZone(a.grid, 'inconnue', 2) === a.grid, 'déplacer : même case, hors grille ou zone inconnue = rien ne change');
const rn = Z.renameZone(a.grid, a.zoneId, '  Fruits ');
ok(Z.zoneById(rn, a.zoneId)?.name === 'Fruits ' && Z.zoneById(Z.finishName(rn, a.zoneId), a.zoneId)?.name === 'Fruits', 'renommer : l\'espace de la fin reste pendant la frappe, puis il est enlevé');
ok(Z.zoneById(Z.finishName(Z.renameZone(a.grid, a.zoneId, ''), a.zoneId), a.zoneId)?.name === 'Zone' && Z.zoneById(Z.finishName(Z.renameZone(g, 'home', ''), 'home'), 'home')?.name === 'Accueil', 'nom vide : « Zone », et « Accueil » pour la page principale');
ok(Z.zoneById(Z.renameZone(a.grid, a.zoneId, 'x'.repeat(50)), a.zoneId)!.name.length === Z.ZONE_MAX_NAME, `nom : ${Z.ZONE_MAX_NAME} caractères au plus`);
const bl = Z.setBlocked(a.grid, a.zoneId, true);
ok(Z.zoneById(bl, a.zoneId)?.status === 'blocked' && Z.zoneById(Z.setBlocked(bl, a.zoneId, false), a.zoneId)?.status === 'active', 'bloquer puis débloquer une zone');
ok(Z.setBlocked(a.grid, 'home', true) === a.grid && home(Z.cleanGrid({ ...a.grid, zones: a.grid.zones.map(z => (z.id === 'home' ? { ...z, status: 'blocked' } : z)) }))?.status === 'active', '« Accueil » ne se bloque jamais (même si le plan reçu le dit)');
ok(Z.removeZone(a.grid, 'home') === null && Z.removeZone(a.grid, 'inconnue') === null, '« Accueil » et une zone inconnue ne se suppriment pas');
const rm = Z.removeZone(a.grid, a.zoneId)!;
ok(rm.slots[1] === null && !Z.zoneById(rm, a.zoneId) && rm.zones.length === 1, 'supprimer une zone : sa case redevient vide');
ok(Z.recolorZone(a.grid, a.zoneId, Z.ZONE_COLORS[5]).zones.find(z => z.id === a.zoneId)?.color === Z.ZONE_COLORS[5] && Z.recolorZone(a.grid, a.zoneId, 'rouge') === a.grid, 'couleur : seulement une de la liste');

// ---- produits : « Accueil » par défaut ----
ok(Z.zoneFor(a.grid, undefined) === 'home' && Z.zoneFor(a.grid, '') === 'home' && Z.zoneFor(a.grid, 5) === 'home' && Z.zoneFor(a.grid, 'inconnue') === 'home' && Z.zoneFor(a.grid, a.zoneId) === a.zoneId, 'un produit sans zone (ou dont la zone n\'existe plus) est dans « Accueil » : les produits actuels y sont tous');
ok(Z.zoneFor(rm, a.zoneId) === 'home', 'zone supprimée : ses produits reviennent dans « Accueil », sans rien écrire sur eux');
ok(Z.sellableIn(a.grid, a.zoneId) && !Z.sellableIn(bl, a.zoneId) && Z.sellableIn(bl, undefined) && Z.sellableIn(bl, 'inconnue'), 'zone bloquée : ses produits ne se vendent pas ; les autres oui');

// ---- ordre et voisins ----
const o = Z.addZone(Z.addZone(g3, 1, 'B', Z.ZONE_COLORS[1], ids)!.grid, 2, 'C', Z.ZONE_COLORS[2], ids)!.grid;
ok(Z.zonesInOrder(o).map(z => z.name).join() === 'Accueil,B,C', 'l\'ordre des noms de zones suit la lecture (gauche → droite, haut → bas)');
const idB = o.slots[1]!, idC = o.slots[2]!;
ok(Z.neighbor(o, 'home', 'r') === idB && Z.neighbor(o, 'home', 'd') === idC && Z.neighbor(o, 'home', 'l') === null && Z.neighbor(o, 'home', 'u') === null && Z.neighbor(o, idB, 'd') === null, 'voisins : droite, bas, bord de la grille et case vide');
ok(Z.neighbor(Z.setBlocked(o, idB, true), 'home', 'r') === null, 'une zone bloquée ne s\'ouvre pas en glissant');

// ---- nettoyage d'un plan abîmé ----
const dup = Z.cleanGrid({ cols: 2, rows: 1, slots: ['a', 'a'], zones: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] });
ok(dup.slots.filter(s => s === 'a').length === 1 && dup.zones.filter(z => z.id === 'a').length === 1 && dup.slots.includes('home') && home(dup) !== undefined, 'plan abîmé : une zone n\'a qu\'une case ; « Accueil » est remise');
const noHomeFull = Z.cleanGrid({ cols: 1, rows: 1, slots: ['a'], zones: [{ id: 'a', name: 'A' }] });
ok(noHomeFull.slots.includes('home') && noHomeFull.zones.some(z => z.id === 'a') && noHomeFull.rows === 2, 'plan sans « Accueil » et sans place : une ligne est ajoutée, aucune zone perdue');
const sixFull = Z.cleanGrid({ cols: 6, rows: 6, slots: Array.from({ length: 36 }, (_, i) => `q${i}`), zones: Array.from({ length: 36 }, (_, i) => ({ id: `q${i}`, name: 'q' })) });
ok(sixFull.slots.length === 36 && sixFull.slots.includes('home') && sixFull.zones.length === 36, 'grille 6 × 6 pleine sans « Accueil » : elle prend une case');
ok(Z.cleanGrid({ cols: 9, rows: 0, slots: [], zones: [] }).cols === 6 && Z.cleanGrid({ cols: 9, rows: 0, slots: [], zones: [] }).rows === 1, 'tailles : ramenées entre 1 et 6');
ok(Z.cleanGrid({ cols: 2, rows: 1, slots: ['x y', '../a'], zones: [{ id: 'x y', name: 'a' }, { id: '../a', name: 'b' }] }).zones.length === 1, 'identifiants : lettres, chiffres, _ et - seulement');

// ---- identifiant de zone d'un produit ----
ok(Z.cleanZoneId('zcave') === 'zcave' && Z.cleanZoneId('home') === '' && Z.cleanZoneId('') === '' && [5, null, undefined, {}, 'a b', '../x', 'x'.repeat(41)].every(v => Z.cleanZoneId(v) === ''), 'identifiant de zone d\'un produit : valide = gardé ; vide, « home » ou faux = vide (« Accueil »)');
const P = await import('../src/utils/posSeller');
const sp = P.cleanSellerProducts([{ id: 'p1', name: 'A', sell_price_ar: 100, zone_id: 'zcave' }, { id: 'p2', name: 'B', sell_price_ar: 100 }, { id: 'p3', name: 'C', sell_price_ar: 100, zone_id: 5 }]);
ok(sp[0].zone_id === 'zcave' && sp[1].zone_id === '' && sp[2].zone_id === '' && sp.every(x => x.zone_order === 0), 'Caisse : la zone du produit est lue avec prudence (texte valide, sinon vide)');

// ---- Caisse : vue par zone (phase 3) ----
const V = await import('../src/utils/zoneView');
const W = await import('../src/utils/useSwipe');
const zg = Z.setBlocked(Z.addZone(Z.addZone(Z.addRow(Z.addCol(Z.defaultGrid())!)!, 1, 'Cave', Z.ZONE_COLORS[1], ids)!.grid, 2, 'Fruits', Z.ZONE_COLORS[2], ids)!.grid, 'z' + (k), true);
const zCave = zg.slots[1]!, zFruits = zg.slots[2]!;
ok(!V.showZoneBar(Z.defaultGrid()) && V.showZoneBar(zg), 'la barre des zones se montre seulement avec au moins deux zones (« Accueil » seule : page comme avant)');
ok(V.viewItems(zg, 'Favoris').map(i => i.name).join() === 'Favoris,Accueil,Cave,Fruits' && V.viewItems(zg, 'Favoris')[0].kind === 'fav' && V.viewItems(zg, 'F').find(i => i.id === zFruits)?.blocked === true, 'la barre : « Favoris », puis les zones dans l\'ordre du plan ; la zone bloquée est marquée');
const prods = [{ id: 'a' }, { id: 'b', zone_id: zCave, favorite: true }, { id: 'c', zone_id: 'inconnue' }, { id: 'd', zone_id: zFruits }, { id: 'e', favorite: true }];
const ofView = (v: string) => prods.filter(p => V.inView(zg, v, p)).map(p => p.id).join('');
ok(ofView('home') === 'ace' && ofView(zCave) === 'b' && ofView(zFruits) === 'd' && ofView(V.FAV_VIEW) === 'be', 'chaque vue montre ses produits : sans zone ou zone inconnue = « Accueil » ; Favoris = les favoris de toutes les zones');
ok(V.resolveView(zg, 'zsupprimee') === 'home' && V.resolveView(zg, V.FAV_VIEW) === 'fav' && V.resolveView(zg, zCave) === zCave, 'une zone supprimée : on revient dans « Accueil »');
ok(V.productsInView(zg, zCave, prods, true).length === 5 && V.productsInView(zg, zCave, prods, false).map(p => p.id).join('') === 'b', 'en recherche : tous les produits (toutes zones) ; sinon ceux de la vue');
ok(V.stepView(zg, 'fav', 1) === 'home' && V.stepView(zg, 'home', 1) === zCave && V.stepView(zg, zFruits, 1) === zFruits && V.stepView(zg, 'fav', -1) === 'fav' && V.stepView(zg, zCave, -1) === 'home', 'glisser : zone suivante ou précédente, sans boucle (on reste au bout)');
ok(V.isBlockedProduct(zg, prods[3]) && !V.isBlockedProduct(zg, prods[0]) && !V.isBlockedProduct(zg, prods[2]) && !V.isBlockedProduct(zg, undefined), 'zone bloquée : ses produits ne se vendent pas ; les autres oui');
ok(V.zoneNameOf(zg, prods[1]) === 'Cave' && V.zoneNameOf(zg, prods[2]) === 'Accueil' && V.zoneNameOf(zg, prods[0]) === 'Accueil', 'nom de la zone d\'un produit (écrit sur sa carte pendant une recherche)');
ok(W.swipeOf(-80, 10, 200) === 'left' && W.swipeOf(90, -20, 300) === 'right' && W.swipeOf(-40, 0, 100) === null && W.swipeOf(-80, 70, 200) === null && W.swipeOf(-120, 5, 900) === null, 'glissement : net (60 px et plus, plutôt horizontal, rapide) ; un défilement vertical ou une pression longue ne change pas de zone');

// ---- la page de vente est bien branchée (lecture du code) ----
const fs = await import('node:fs');
const page = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/onPlan=\{fullscreen && zoneBarOn \? openPlan : undefined\}/.test(page) && !/<PosZoneBar/.test(page) && /useZoneGrid\(current\?\.id\)/.test(page) && /\.\.\.\(zoneBarOn && !searching \? swipe : \{\}\)/.test(page), 'page de vente : bouton « Vue plan » du header et glissement seulement quand il y a au moins deux zones (sinon la page est comme avant)');
ok(/isBlockedProduct\(grid, p\)\) \{ setMsg/.test(page) && /p && !isBlockedProduct\(grid, p\) \? apply\(cartAdd/.test(page) && /if \(!isBlockedProduct\(grid, h\.product\)\) setHoldId/.test(page), 'page de vente : un produit d\'une zone bloquée ne s\'ajoute pas au ticket (ajout, quantité tenue, « Entrée »)');
ok(/onOpenZone=\{id => \{ close\(\); setTab\('sell'\); setQuery\(''\); setZoneView\(id\); \}\}/.test(page) && /setZoneView\(HOME_ID\)/.test(page), 'page de vente : toucher une zone dans le plan vide la recherche ; changer de stockage revient dans « Accueil »');

// ---- enregistrement du plan par le site (phase 4) ----
const { db } = await import('../src/db/store');
let sent: any = null; let reply: any = { ok: true, status: 200, data: { plan: { floors: [], grid: zg }, version: 7, conflict: false } };
(db as any).api = async (path: string, init?: any) => { sent = { path, body: init?.body ? JSON.parse(init.body) : null, method: init?.method }; return reply; };
const rd = await db.posSellerZones('main');
ok(sent.path === 'pos-plan?storage=main' && rd.ok && JSON.stringify(rd.grid) === JSON.stringify(zg) && rd.version === 7, 'lire : la grille et la version sont reprises telles quelles');
const sv = await db.posSellerZonesSave('main', zg, 6);
ok(sent.path === 'pos-plan-save' && sent.method === 'POST' && sent.body.storage_id === 'main' && sent.body.base_version === 6 && JSON.stringify(sent.body.plan.grid) === JSON.stringify(zg) && sent.body.plan.floors.length === 0 && sv.ok && !sv.conflict && sv.version === 7, 'enregistrer : la grille part AVEC la version de départ (et « floors: [] », que la base exige encore)');
reply = { ok: true, status: 200, data: { ok: true, count: 2 } };
const asg = await db.posZoneAssign('s2', [{ product_id: 'p1', zone_id: 'zb', order: 2 }, { product_id: 'p2', order: null }]);
ok(sent.path === 'pos-zone-assign' && sent.method === 'POST' && sent.body.storage_id === 's2' && sent.body.items.length === 2 && sent.body.items[0].zone_id === 'zb' && asg.ok && asg.count === 2, 'déplacer/numéroter : la demande part au serveur avec le stockage et les produits ; le nombre de produits changés revient');
reply = { ok: false, status: 422, data: { code: 'bad_zone', error: 'Cette zone n\'existe pas dans le plan.' } };
const asgBad = await db.posZoneAssign('s2', [{ product_id: 'p1', zone_id: 'zz' }]);
ok(!asgBad.ok && asgBad.code === 'bad_zone' && asgBad.count === 0 && /plan/.test(asgBad.error || ''), 'déplacer/numéroter : un refus du serveur donne son code et son message (rien n\'est cru)');
reply = { ok: true, status: 200, data: { plan: { floors: [], grid: Z.defaultGrid() }, version: 9, conflict: true } };
ok((await db.posSellerZonesSave('main', zg, 6)).conflict === true && (await db.posSellerZonesSave('main', zg, 6)).version === 9, 'conflit : le site le sait et reprend la version du serveur');
reply = { ok: false, status: 403, data: { code: 'forbidden' } };
const refused = await db.posSellerZonesSave('main', zg, 6);
ok(!refused.ok && refused.code === 'forbidden' && refused.version === 6, 'refus du serveur : rien n\'est cru, la version de départ reste');
reply = { ok: true, status: 200, data: { nimporte: 'quoi' } };
ok(!(await db.posSellerZonesSave('main', zg, 6)).ok && !(await db.posSellerZones('main')).ok, 'réponse qui n\'a pas la forme d\'un plan : refusée');
const settingsFile = fs.readFileSync('src/components/pos/PosZonePlanEditor.tsx', 'utf8');
ok(/PosZonePlanEditor storageId=\{current\?\.id \?\? null\}/.test(page) && /id: 'zones'/.test(page) && /setZoneView\(id\)/.test(page) && /posSellerZonesSave\(storageId, next, version\)/.test(settingsFile) && /writeZoneCache\(storageId, r\.grid\)/.test(settingsFile), 'Réglages : l\'onglet « Zones » est branché sur la page de vente, enregistre par le serveur et prévient la page');
ok(!/fetch\(/.test(settingsFile) && !/localStorage/.test(settingsFile), 'l\'éditeur ne parle jamais au réseau ni à la mémoire lui-même (il passe par le magasin et la copie de l\'appareil)');

// ---- numéros des zones et des produits (phase A) ----
ok([1, 7, 9999].every(v => Z.cleanOrder(v) === v) && [0, -1, 10000, 2.5, '3', null, undefined, NaN, Infinity, {}].every(v => Z.cleanOrder(v) === 0), 'numéro : un entier de 1 à 9999, sinon 0 (pas de numéro)');
const og = Z.cleanGrid({ cols: 3, rows: 1, slots: ['home', 'a', 'b'], zones: [{ id: 'home', name: 'Accueil', order: 3 }, { id: 'a', name: 'A', order: 1 }, { id: 'b', name: 'B', order: 10000 }] });
ok(og.zones.find(z => z.id === 'home')!.order === 3 && og.zones.find(z => z.id === 'a')!.order === 1 && !('order' in og.zones.find(z => z.id === 'b')!) && JSON.stringify(Z.cleanGrid(og)) === JSON.stringify(og), 'zone : le numéro valide est gardé, un faux est ignoré (la clé n\'existe pas), nettoyer deux fois = une fois');
ok(Z.zonesInOrder(og).map(z => z.id).join() === 'home,a,b' && Z.zonesByNumber(og).map(z => z.id).join() === 'a,home,b', 'zones par numéro : les numérotées d\'abord (1, 3), puis les autres ; « zonesInOrder » (ordre de lecture du plan) ne change pas');
ok(Z.zonesByNumber(Z.defaultGrid()).map(z => z.id).join() === 'home' && Z.zonesByNumber(Z.cleanGrid({ cols: 3, rows: 1, slots: ['home', 'a', 'b'], zones: [{ id: 'home' }, { id: 'a', order: 2 }, { id: 'b', order: 2 }] })).map(z => z.id).join() === 'a,b,home', 'zones par numéro : même numéro = ordre du plan ; sans numéro = après');
const so = Z.setZoneOrder(og, 'b', 2);
ok(so.zones.find(z => z.id === 'b')!.order === 2 && !('order' in Z.setZoneOrder(so, 'b', 0).zones.find(z => z.id === 'b')!) && !('order' in Z.setZoneOrder(so, 'b', 'x').zones.find(z => z.id === 'b')!) && Z.setZoneOrder(og, 'inconnue', 5) === og, 'changer le numéro d\'une zone ; 0 ou faux l\'enlève ; zone inconnue = rien');
const ps = [{ id: 'a', name: 'Zèbre' }, { id: 'b', name: 'Abricot', zone_order: 2 }, { id: 'c', name: 'Mangue', zone_order: 1 }, { id: 'd', name: 'Banane' }, { id: 'e', name: 'Citron', zone_order: 2 }, { id: 'f', name: 'Figue', zone_order: 10000 }];
ok(V.sortInZone(ps).map(p => p.id).join('') === 'cbedfa' && ps[0].id === 'a', 'produits d\'une zone : les numérotés d\'abord (1, 2, 2), à numéro égal par nom ; les autres par nom (« é » inclus) ; la liste d\'origine n\'est pas changée');
ok(JSON.stringify(Z.cleanAssign([{ product_id: 'p1', zone_id: 'zb', order: 2 }, { product_id: 'p2', zone_id: 'home' }, { product_id: 'p3', order: null }, { product_id: 'p4', zone_id: null }])) === JSON.stringify({ ok: true, items: [{ id: 'p1', zone: 'zb', order: 2 }, { id: 'p2', zone: '' }, { id: 'p3', order: 0 }, { id: 'p4', zone: '' }] }), 'déplacer/numéroter : une zone, un numéro, ou les deux ; « home » ou vide = enlever la zone ; null ou 0 = enlever le numéro');
ok([[], null, 'x', [{ product_id: 'p1' }], [{ product_id: 'p1', order: 10000 }], [{ product_id: 'a b', order: 1 }], [{ product_id: 'p1', order: 1 }, { product_id: 'p1', order: 2 }], [{ product_id: 'p1', zone_id: 'a b' }]].every(x => !(Z.cleanAssign(x) as any).ok) && (Z.cleanAssign(Array.from({ length: 51 }, (_, i) => ({ product_id: 'p' + i, order: 1 }))) as any).code === 'too_many' && (Z.cleanAssign([{ product_id: 'p1', order: 0.5 }]) as any).code === 'bad_order', 'déplacer/numéroter : demande vide, sans zone ni numéro, faux numéro, faux produit, doublon ou plus de 50 produits = refusée');

// ---- phase C : champ « Ordre » de la fiche produit et ordre de la grille (lecture du code) ----
const stockTab = fs.readFileSync('src/views/admin/StockTab.tsx', 'utf8');
const picker = fs.readFileSync('src/components/ZonePicker.tsx', 'utf8');
ok(/<ZoneOrder(Field|Select) grid=\{zoneGrid\}[^\n]*? value=\{pEdit\.order\}/.test(stockTab) && /zone_order: showZone \? \(ordTxt === '' \? 0 : Number\(ordTxt\)\) : undefined/.test(stockTab) && /zone_id: showZone \? pEdit\.zone : undefined/.test(stockTab), 'fiche produit du site : le champ « Ordre » est branché ; zone et ordre ne partent que si le choix était visible (sinon ceux du produit restent)');
ok(/!cleanOrder\(Number\(ordTxt\)\)\) \{ setError\(/.test(stockTab) && /order: ''/.test(stockTab) && /order: p\.zone_order \? String\(p\.zone_order\) : ''/.test(stockTab), 'fiche produit : un ordre faux est refusé avec un message ; l\'ordre existant est repris à la modification ; vidé quand on enchaîne un autre produit');
ok(/zonesByNumber\(grid\)/.test(picker) && !/zonesInOrder/.test(picker) && /type=\"number\"/.test(picker) && /min=\{1\} max=\{ORDER_MAX\}/.test(picker), 'le choix de zone est classé par numéro de zone ; le champ « Ordre » est un nombre de 1 à 9999, caché avec une seule zone');
const posSrc = fs.readFileSync('src/utils/pos.ts', 'utf8');
ok(/const zoneNo = \(h: PosHit\): number => \(tokens\.length \? 0 : cleanOrder\(h\.product\.zone_order\) \|\| 1e9\);/.test(posSrc) && /a\.rank - b\.rank \|\| zoneNo\(a\) - zoneNo\(b\)/.test(posSrc), 'grille des deux Caisses : l\'ordre habituel met les produits numérotés d\'abord, seulement sans recherche (un seul endroit : utils/pos.ts)');

// ---- « Nouveau produit » : choix du numéro dans la zone, à côté de « Zone » ----
const addForm = fs.readFileSync('src/components/pos/PosSellerAddProduct.tsx', 'utf8');
ok(/zoneProducts=\{products\}/.test(page) && /data-pos-add-zone-row/.test(addForm) && /<ZoneOrderSelect grid=\{grid\} zone=\{zone\} products=\{zoneProducts \?\? \[\]\}/.test(addForm) && /zone_order: order \? Number\(order\) : undefined/.test(addForm), 'Nouveau produit : le choix du numéro est à côté de « Zone » et part avec le produit');
ok(/onChange=\{z => \{ setZone\(z\); setOrder\(''\); \}\}/.test(addForm) && /setPhoto\(''\); setOrder\(''\);/.test(addForm), 'Nouveau produit : changer de zone ou enchaîner un autre produit remet « À la fin »');
ok(/zonesByNumber\(grid\)\.length > 1 &&/.test(addForm) && /<option value=\"\">\{t\('À la fin'/.test(picker) && !/<input/.test(picker.slice(picker.indexOf('export const ZoneOrderSelect'))), 'le choix du numéro est une liste (pas de clavier), caché avec une seule zone, « À la fin » en premier');

// ---- au hasard : toujours propre, et propre deux fois = propre une fois ----
let seed = 777; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
let bad = 0;
for (let i = 0; i < 3000; i++) {
  let x = Z.defaultGrid();
  for (let j = 0; j < 25; j++) {
    const t = Math.floor(rnd() * 9), z = x.zones[Math.floor(rnd() * x.zones.length)];
    x = (t === 0 ? Z.addRow(x) : t === 1 ? Z.addCol(x) : t === 2 ? Z.removeRow(x) : t === 3 ? Z.removeCol(x) : t === 4 ? Z.addZone(x, Math.floor(rnd() * x.slots.length), 'z', Z.ZONE_COLORS[0], ids)?.grid : t === 5 ? Z.moveZone(x, z.id, Math.floor(rnd() * x.slots.length)) : t === 6 ? Z.removeZone(x, z.id) : t === 7 ? Z.setBlocked(x, z.id, rnd() < .5) : Z.renameZone(x, z.id, 'n' + j)) ?? x;
  }
  const c = Z.cleanGrid(x);
  const placed = x.slots.filter(s => s !== null);
  if (JSON.stringify(c) !== JSON.stringify(Z.cleanGrid(c)) || c.slots.length !== c.cols * c.rows || !c.slots.includes('home') || new Set(placed).size !== placed.length || x.zones.length !== placed.length || c.zones.length !== placed.length || x.zones.some(zz => !x.slots.includes(zz.id)) || Z.zoneById(x, 'home')?.status !== 'active' || x.cols > 6 || x.rows > 6) bad++;
}
ok(bad === 0, 'au hasard (3000 suites de 25 actions) : « Accueil » existe toujours, une zone = une case, aucune zone perdue, grille propre');

// ---- Caisse : glissement en grille et pincement ----
{
  const P = await import('../src/utils/usePinchPlan');
  const mk = (id: string) => ({ id, name: id, color: Z.ZONE_COLORS[0], status: 'active' as const });
  const ids9 = ['a', 'b', 'c', 'd', 'home', 'f', 'g', 'h', 'i'];
  const g9 = Z.cleanGrid({ cols: 3, rows: 3, slots: ids9, zones: ids9.map(mk) });
  ok(g9.zones.length === 9 && g9.cols === 3 && g9.rows === 3, 'grille 3 × 3 : neuf zones gardées');
  ok(V.gridStep(g9, 'home', 'r') === 'f' && V.gridStep(g9, 'home', 'l') === 'd' && V.gridStep(g9, 'home', 'u') === 'b' && V.gridStep(g9, 'home', 'd') === 'h', 'glisser en grille : de la zone du centre, chaque sens mène à la voisine du plan');
  ok(V.gridStep(g9, 'c', 'r') === 'c' && V.gridStep(g9, 'i', 'd') === 'i' && V.gridStep(g9, 'c', 'u') === 'c', 'glisser en grille : au bord du plan on reste');
  ok(V.gridStep(g9, 'a', 'l') === 'a' && V.gridStep(g9, V.FAV_VIEW, 'r') === 'a' && V.gridStep(g9, V.FAV_VIEW, 'l') === V.FAV_VIEW, 'glisser en grille : à gauche de la première zone on reste (plus de « Favoris » dans la barre : le header a déjà le sien)');
  const gb = Z.setBlocked(g9, 'f', true);
  ok(V.gridStep(gb, 'home', 'r') === 'home' && V.gridStep(gb, 'c', 'd') === 'c', 'glisser en grille : une zone bloquée ne s\'ouvre pas, on reste devant');
  ok(V.gridStep(g9, 'zone-disparue', 'r') === 'f', 'glisser en grille : une vue qui n\'existe plus repart d\'« Accueil »');
  ok(P.pinchIn(100, 70) && P.pinchIn(100, 75) && !P.pinchIn(100, 80) && !P.pinchIn(100, 130) && !P.pinchIn(0, 10), 'pincement : les doigts doivent se rapprocher d\'au moins 25 %');
  const page = (await import('node:fs')).readFileSync('src/views/PosSellerPage.tsx', 'utf8');
  const api = (await import('node:fs')).readFileSync('supabase/functions/df-api/index.ts', 'utf8');
  ok(/query: \{[^}]*storage: url\.searchParams\.get\("storage"\)/.test(api) && /req\.query && req\.query\.storage/.test(api), 'serveur : le paramètre ?storage= de la route pos-plan arrive bien à la route (sinon 400 « Demande invalide » et aucune grille)');
  const admin = (await import('node:fs')).readFileSync('src/views/admin/PosPage.tsx', 'utf8');
  ok(/useZoneGrid\(current\.id\)/.test(admin) && /onPlan=\{zoneBarOn \? \(\) => setPlanOpen\(true\) : undefined\}/.test(admin) && !/<PosZoneBar/.test(admin) && /\.\.\.\(zoneBarOn && !searching \? swipe : \{\}\)/.test(admin) && /gridStep\(grid, view/.test(admin) && /usePinchPlan\(/.test(admin) && /<PosZonePlanEditor storageId=\{current\.id\}/.test(admin), 'Caisse du responsable : bouton « Vue plan » du header, glissement en grille, pincement et plan');
  ok((admin.match(/isBlockedProduct\(grid, /g) || []).length >= 3 && /zoneProducts, qty, query/.test(admin), 'Caisse du responsable : une zone bloquée ne se vend pas, la recherche regarde toutes les zones');
  ok(/usePinchPlan\(/.test(page) && /rememberSettingsTab\('zones'\)/.test(page) && /gridStep\(grid, view/.test(page) && /\.\.\.pinch\.bind/.test(page), 'page de vente : le pincement ouvre le plan des zones et le glissement suit la grille');
}

// ---- « Produits de la zone » (Réglages → Zones → Modifier) et ordre des produits sur les pages de vente ----
{
  const g2 = Z.cleanGrid({ cols: 2, rows: 1, slots: ['home', 'a'], zones: [{ id: 'home', name: 'Accueil', color: Z.ZONE_COLORS[0], status: 'active' }, { id: 'a', name: 'Cave', color: Z.ZONE_COLORS[1], status: 'active' }] });
  const inA = V.productsInView(g2, 'a', [{ id: 'x', name: 'Zinc', zone_id: 'a' }, { id: 'y', name: 'Acier', zone_id: 'a', zone_order: 9 }, { id: 'z', name: 'Autre', zone_id: 'home' }, { id: 'w', name: 'Bois', zone_id: 'a' }, { id: 'v', name: 'Zéro', zone_id: 'a', zone_order: 1 }], false);
  ok(inA.map(p => p.id).join('') === 'vywx', 'une zone affiche SES produits dans l\'ordre de la zone : les numérotés d\'abord (1, 9), puis les autres par nom');
  ok(V.productsInView(g2, 'a', [{ id: 'x', name: 'Zinc', zone_id: 'a' }, { id: 'y', name: 'Acier', zone_id: 'home' }], true).map(p => p.id).join('') === 'xy', 'en recherche : tous les produits, toutes zones, sans les trier par zone');
  const editor = fs.readFileSync('src/components/pos/PosZonePlanEditor.tsx', 'utf8'), seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8'), adminPage = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
  ok(/<ZoneProductsPanel storageId=\{storageId\}/.test(editor) && /db\.posZoneAssign\(storageId, items\)/.test(editor) && /sortInZone\(products\.filter/.test(editor), '« Produits de la zone » : le panneau est dans l\'éditeur du plan, trie avec sortInZone et envoie par db.posZoneAssign');
  ok(/onAssigned=\{\(\) => \{ void loadProducts\(\); \}\}/.test(seller) && /onAssigned=\{\(\) => \{ void db\.refreshNow\(\); \}\}/.test(adminPage), 'après un changement, la page vendeur et la Caisse du responsable rechargent leurs produits');
}

// ---- Effacer la zone ou le numéro d'un produit doit AUSSI arriver au serveur (il garde l'enregistré quand l'envoi n'en parle pas) ----
{
  const { transformSync } = await import('esbuild');
  const apiSrc = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');
  const a = apiSrc.indexOf('const STOCK_MAX_QTY'), fnA = apiSrc.indexOf('function cleanProduct('), b = apiSrc.indexOf('\n}\n', fnA) + 3;
  const { cleanProduct } = new Function(transformSync(`${apiSrc.slice(a, b)}\nreturn { cleanProduct };`, { loader: 'ts', target: 'es2022' }).code)();
  (db as any).currentUser = { id: 'a1', role: 'admin', name: 'Admin' };
  const draft = { name: 'Sucre test', sell_price: 100, storage_id: 'main' };
  const made = db.addProduct({ ...draft, zone_id: 'z1', zone_order: 3 });
  const rec = (): any => JSON.parse(JSON.stringify(db.getProducts().find(x => x.id === made.id)));
  let srv: any = cleanProduct(rec(), null, 'a1', 'now').save;
  ok(srv.zone_id === 'z1' && srv.zone_order === 3, 'serveur : un produit créé avec une zone et un numéro les garde');
  const push = () => { srv = cleanProduct(rec(), srv, 'a1', 'now').save; return srv; };
  db.updateProduct(made.id!, { ...draft }); push();
  ok(srv.zone_id === 'z1' && srv.zone_order === 3, 'serveur : un ancien écran qui n\'en parle pas ne les efface pas');
  db.updateProduct(made.id!, { ...draft, zone_id: 'z1', zone_order: 0 }); push();
  ok(srv.zone_id === 'z1' && srv.zone_order === undefined, 'serveur : numéro effacé dans la fiche = effacé aussi sur le serveur (la zone reste)');
  db.updateProduct(made.id!, { ...draft, zone_id: 'z1', zone_order: 5 }); push();
  db.updateProduct(made.id!, { ...draft, zone_id: '', zone_order: 5 }); push();
  ok(srv.zone_id === undefined && srv.zone_order === 5, 'serveur : retour dans « Accueil » = zone effacée aussi sur le serveur (le numéro reste)');
  db.updateProduct(made.id!, { ...draft, zone_id: '', zone_order: 0 });
  ok(rec().zone_order === 0 && !('zone_id' in rec()), 'site : le 0 reste noté jusqu\'à la prochaine synchro');
  push(); db.updateProduct(made.id!, { ...draft, zone_id: '', zone_order: 0 });
  ok(!('zone_order' in rec()) && !('zone_id' in rec()), 'site : déjà effacé, plus aucun marqueur');
  ok(db.getProducts().find(x => x.id === made.id)!.zone_order !== 5, 'site : le numéro effacé n\'est plus lu comme un numéro');
}

console.log(`\n${n - fails}/${n} contrôles réussis`);
if (fails) process.exit(1);
