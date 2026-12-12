// Contrôle du plan du stock du vendeur (étages, cubes, boîtes), sans réseau : règles pures (utils/stockPlan.ts), écran (FR et EN), branchement dans la page vendeur.
// Garanties testées : deux cubes ne se chevauchent jamais, un cube ne sort jamais de l'étage, un produit n'a qu'UN emplacement, la page vendeur ne touche jamais le stockage local. Lancer : npm run check:stock-plan
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';

const mem: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
g.window = g; g.document = { hidden: false, documentElement: {}, addEventListener() {}, removeEventListener() {} };

const P = await import('../src/utils/stockPlan');
const D = await import('../src/utils/stockPlanDevice');
const S = await import('../src/utils/stockPlanSync');
const { StockPlan } = await import('../src/components/pos/StockPlan');
const { PosProductCard } = await import('../src/components/pos/PosProductCard');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const read = (p: string) => fs.readFileSync(p, 'utf8');
let k = 0; const id: P.IdGen = prefix => `${prefix}${++k}`;
const tFr = (fr: string, _en: string) => fr, tEn = (_fr: string, en: string) => en;
const noOverlap = (plan: P.Plan): boolean => plan.floors.every(f => f.cubes.every((c, i) => P.inBounds(c) && f.cubes.every((d, j) => i === j || !P.overlaps(c, d))));

// ---------- 1) Étages ----------
let plan = P.emptyPlan();
const f1 = P.addFloor(plan, '  Étage   1 ', id)!; plan = f1.plan;
ok(plan.floors.length === 1 && plan.floors[0].name === 'Étage 1', 'étage créé, nom nettoyé (espaces en trop enlevés)');
ok(P.emptyPlan().floors.length === 0, 'plan vide au départ');
const f2 = P.addFloor(plan, 'Étage 2', id)!; plan = f2.plan;
let many = P.emptyPlan(); for (let i = 0; i < P.MAX_FLOORS; i++) many = P.addFloor(many, `E${i}`, id)!.plan;
ok(P.addFloor(many, 'de trop', id) === null, `pas plus de ${P.MAX_FLOORS} étages`);
let typed = plan; for (const word of ['R', 'Ra', 'Ray', 'Ray ', 'Ray 1']) typed = P.renameFloor(typed, f1.floorId, word);
ok(typed.floors[0].name === 'Ray 1', 'taper un nom lettre par lettre garde l\'espace (« Ray 1 », pas « Ray1 »)');
ok(P.renameFloor(plan, 'inconnu', 'x') === plan, 'renommer un étage inconnu : rien ne change');
ok(P.removeFloor(plan, f2.floorId).floors.length === 1 && plan.floors.length === 2, 'supprimer un étage ne touche pas l\'ancien plan (jamais de modification sur place)');

// ---------- 2) Cubes : création, place, chevauchement ----------
const a = P.addCube(plan, f1.floorId, 'square', 'A1', P.COLORS[0], id)!; plan = a.plan;
const b = P.addCube(plan, f1.floorId, 'wide', 'B1', P.COLORS[1], id)!; plan = b.plan;
const A = () => plan.floors[0].cubes.find(c => c.id === a.cubeId)!, B = () => plan.floors[0].cubes.find(c => c.id === b.cubeId)!;
ok(A().x === 0 && A().y === 0 && A().w === 3 && A().h === 3, 'premier cube : coin en haut à gauche, forme « cube » 3 × 3');
ok(noOverlap(plan) && B().w === 5 && B().h === 3, 'deuxième cube : posé à côté, sans toucher le premier');
let full = P.addFloor(P.emptyPlan(), 'Plein', id)!; let nSmall = 0;
for (;;) { const r = P.addCube(full.plan, full.floorId, 'small', '', P.COLORS[0], id); if (!r) break; full = { ...full, plan: r.plan }; nSmall++; }
ok(nSmall === 40 && noOverlap(full.plan), 'étage rempli de petits cubes : 40 tiennent (16 × 10 cases), puis « plus de place » (null), sans jamais se chevaucher');
ok(P.addCube(plan, 'inconnu', 'square', 'x', P.COLORS[0], id) === null, 'cube sur un étage inconnu : refusé');

// ---------- 3) Déplacer ----------
const moved = P.moveCube(plan, f1.floorId, a.cubeId, 10, 6);
ok(moved !== plan && moved.floors[0].cubes.find(c => c.id === a.cubeId)!.x === 10 && moved.floors[0].cubes.find(c => c.id === a.cubeId)!.y === 6 && A().x === 0, 'déplacé en (10, 6) ; l\'ancien plan reste intact');
const out = P.moveCube(plan, f1.floorId, a.cubeId, 99, 99);
const oc = out.floors[0].cubes.find(c => c.id === a.cubeId)!;
ok(oc.x === P.PLAN_COLS - 3 && oc.y === P.PLAN_ROWS - 3, 'poussé hors de l\'étage : le cube s\'arrête au bord (jamais dehors)');
ok(P.moveCube(plan, f1.floorId, a.cubeId, -50, -50).floors[0].cubes.find(c => c.id === a.cubeId)!.x === 0, 'poussé à gauche et en haut : s\'arrête à 0');
ok(P.moveCube(plan, f1.floorId, a.cubeId, 3, 0) === plan, 'poser un cube sur un autre : refusé, le plan ne change pas (le cube revient)');
ok(P.moveCube(plan, f1.floorId, a.cubeId, 0, 0) === plan, 'poser au même endroit : rien ne change');
ok(P.moveCube(plan, f1.floorId, a.cubeId, NaN as any, 'x' as any) === plan || noOverlap(P.moveCube(plan, f1.floorId, a.cubeId, NaN as any, 'x' as any)), 'valeur fausse (NaN) : jamais de cube cassé');
ok(P.moveCube(plan, f1.floorId, a.cubeId, 7.6, 4.2).floors[0].cubes.find(c => c.id === a.cubeId)!.x === 8, 'arrondi à la case');

// ---------- 4) Forme, taille, couleur, nom ----------
const tall = P.setShape(plan, f1.floorId, a.cubeId, 'tall').floors[0].cubes.find(c => c.id === a.cubeId)!;
ok(tall.w === 3 && tall.h === 5 && tall.shape === 'tall', 'forme « boîte haute » : 3 × 5');
const big = P.setShape(plan, f1.floorId, b.cubeId, 'big');
ok(noOverlap(big) && big.floors[0].cubes.find(c => c.id === b.cubeId)!.w === 6, 'grande boîte : trouve une place libre si la sienne est trop petite, sans chevaucher');
let tight = P.addFloor(P.emptyPlan(), 'T', id)!;
for (let i = 0; i < 2; i++) tight = { ...tight, plan: P.addCube(tight.plan, tight.floorId, 'big', '', P.COLORS[0], id)!.plan };
const big1 = tight.plan.floors[0].cubes[0];
ok(P.resizeCube(tight.plan, tight.floorId, big1.id, 8, 0) === tight.plan, 'agrandir un cube sur un voisin : refusé, rien ne change');
const wide = P.resizeCube(plan, f1.floorId, a.cubeId, 0, 2).floors[0].cubes.find(c => c.id === a.cubeId)!;
ok(wide.h === 5 && wide.w === 3, 'hauteur +2');
ok(P.resizeCube(plan, f1.floorId, a.cubeId, -99, -99).floors[0].cubes.find(c => c.id === a.cubeId)!.w === 1, 'jamais plus petit qu\'une case');
ok(P.resizeCube(P.removeCube(plan, f1.floorId, b.cubeId), f1.floorId, a.cubeId, 99, 99).floors[0].cubes[0].w === P.MAX_SIDE, `jamais plus grand que ${P.MAX_SIDE} cases`);
ok(P.setColor(plan, f1.floorId, a.cubeId, P.COLORS[3]).floors[0].cubes[0].color === P.COLORS[3] && P.setColor(plan, f1.floorId, a.cubeId, 'rouge-pas-prevu') === plan, 'couleur : seulement celles de la palette');
ok(P.renameCube(plan, f1.floorId, a.cubeId, 'Rayon  A ').floors[0].cubes[0].label === 'Rayon A ', 'nom du cube : espaces doubles enlevés, espace de fin gardé pendant la frappe');
ok(P.renameCube(plan, f1.floorId, a.cubeId, 'x'.repeat(100)).floors[0].cubes[0].label.length === P.MAX_NAME, `nom limité à ${P.MAX_NAME} lettres`);
ok(P.removeCube(plan, f1.floorId, a.cubeId).floors[0].cubes.length === 1 && P.removeCube(plan, f1.floorId, 'inconnu') === plan, 'supprimer un cube (et un cube inconnu ne casse rien)');

// ---------- 5) Produits ----------
plan = P.assignProduct(plan, f1.floorId, a.cubeId, 'p1');
ok(P.locate(plan, 'p1')?.cubeLabel === 'A1' && P.placeText(P.locate(plan, 'p1')) === 'Étage 1 · A1', 'produit rangé : on retrouve son étage et son cube');
plan = P.assignProduct(plan, f1.floorId, b.cubeId, 'p1');
ok(P.locate(plan, 'p1')?.cubeLabel === 'B1' && plan.floors[0].cubes.filter(c => c.products.includes('p1')).length === 1, 'un produit n\'a qu\'UN emplacement : le mettre ailleurs le déplace');
const c2plan = P.addCube(plan, f2.floorId, 'square', 'C1', P.COLORS[2], id)!; plan = P.assignProduct(c2plan.plan, f2.floorId, c2plan.cubeId, 'p2');
ok(P.locate(plan, 'p2')?.floorName === 'Étage 2', 'produit sur le 2e étage');
ok(P.locate(plan, 'inconnu') === null && P.placeText(null) === '', 'produit pas rangé : pas d\'emplacement (rien d\'affiché)');
const lit = P.litUp(plan, new Set(['p1', 'p2']));
ok(lit.cubes.size === 2 && lit.floors.size === 2 && P.litUp(plan, new Set()).cubes.size === 0 && P.litUp(plan, new Set(['absent'])).cubes.size === 0, 'recherche : les cubes (et étages) qui contiennent le produit s\'allument, rien sinon');
ok(P.unplacedCount(plan, ['p1', 'p2', 'p3', 'p4']) === 2, 'produits sans emplacement comptés');
ok(P.locate(P.unassignProduct(plan, 'p1'), 'p1') === null && P.locate(plan, 'p1') !== null, 'retirer un produit du plan (l\'ancien plan reste intact)');
ok(P.locate(P.removeCube(plan, f1.floorId, b.cubeId), 'p1') === null, 'cube supprimé : ses produits n\'ont plus d\'emplacement (les produits eux-mêmes ne sont pas touchés)');
ok(P.assignProduct(plan, 'inconnu', 'x', 'p9') === plan && P.assignProduct(plan, f1.floorId, a.cubeId, '') === plan, 'ranger dans un cube inconnu ou sans produit : rien ne change');
ok(noOverlap(plan), 'à la fin : aucun chevauchement, aucun cube hors de l\'étage');

// ---------- 6) Lecture prudente de l'appareil ----------
const dirty = { floors: [
  { id: 'F', name: '  Haut ', cubes: [
    { id: 'c1', label: 'ok', x: 0, y: 0, w: 3, h: 3, shape: 'square', color: P.COLORS[0], products: ['p1', 'p1', 5, '', 'p2'] },
    { id: 'c2', label: 'chevauche', x: 1, y: 1, w: 3, h: 3, shape: 'square', color: P.COLORS[0], products: [] },
    { id: 'c3', label: 'dehors', x: 15, y: 9, w: 4, h: 4, shape: 'square', color: P.COLORS[0], products: [] },
    { id: 'c4', label: 'faux', x: 'a', y: 0, w: 1, h: 1 },
    { id: 'c5', label: 'double produit', x: 8, y: 0, w: 2, h: 2, shape: 'nimporte', color: 'pink', products: ['p2', 'p3'] },
    null, 7, { id: 'c1', x: 12, y: 0, w: 1, h: 1 },
  ] },
  { id: 'F', name: 'même id', cubes: [] }, null, 'texte', { id: '', name: 'sans id', cubes: [] },
] };
const cl = P.cleanPlan(dirty);
ok(cl.floors.length === 1 && cl.floors[0].name === 'Haut', 'lecture : étage en double, sans id ou cassé écarté');
ok(cl.floors[0].cubes.map(c => c.id).join() === 'c1,c5', 'lecture : cube qui chevauche, hors de l\'étage, faux ou en double écarté');
ok(cl.floors[0].cubes[0].products.join() === 'p1,p2' && cl.floors[0].cubes[1].products.join() === 'p3', 'lecture : produit en double écarté, et un produit déjà rangé reste dans son premier cube seulement');
ok(cl.floors[0].cubes[1].shape === 'square' && cl.floors[0].cubes[1].color === P.COLORS[0], 'lecture : forme et couleur inconnues remises à une valeur sûre');
ok(JSON.stringify(P.cleanPlan(null)) === '{"floors":[]}' && JSON.stringify(P.cleanPlan('x')) === '{"floors":[]}' && JSON.stringify(P.cleanPlan({ floors: 5 })) === '{"floors":[]}', 'lecture : rien ou n\'importe quoi = plan vide, jamais de plantage');
ok(Object.keys(P.parsePlans('{pas du json')).length === 0 && Object.keys(P.parsePlans(null)).length === 0 && Object.keys(P.parsePlans('[1,2]')).length === 0, 'texte cassé sur l\'appareil = aucun plan');
const round = P.parsePlans(P.serializePlans({ main: plan }));
ok(JSON.stringify(round.main) === JSON.stringify(plan), 'écrire puis relire un plan donne le même plan');
D.saveEntries({ main: { plan, version: 3, dirty: true }, autre: S.emptyEntry() });
const back = D.loadEntries();
ok(JSON.stringify(back.main) === JSON.stringify({ plan, version: 3, dirty: true }) && 'df_stock_plan' in mem && !/"qty"|"price"|sell_price|received|total/.test(mem.df_stock_plan), 'appareil : une copie par stockage (plan, version, « à envoyer »), clé « df_stock_plan », jamais un prix, un stock ni un montant');

// ---------- 6b) Synchronisation appareil ↔ serveur (B3) ----------
const legacy = S.parseEntries(JSON.stringify({ main: plan, vide: { floors: [] }, cassé: 5 }));
ok(legacy.main.version === 0 && legacy.main.dirty === true && JSON.stringify(legacy.main.plan) === JSON.stringify(plan), 'ancien format (plan seul, avant B3) : lu comme « version 0, à envoyer » : le plan déjà fait n\'est pas perdu');
ok(legacy.vide.dirty === false && !('cassé' in legacy), 'ancien format : un plan vide n\'est pas « à envoyer » ; une valeur cassée est ignorée');
ok(Object.keys(S.parseEntries('{pas du json')).length === 0 && Object.keys(S.parseEntries(null)).length === 0 && Object.keys(S.parseEntries('[1]')).length === 0, 'copie cassée sur l\'appareil = aucune copie, jamais de plantage');
const ent = S.parseEntries(S.serializeEntries({ a: { plan, version: 7, dirty: false } }));
ok(ent.a.version === 7 && ent.a.dirty === false && S.cleanVersion(-1) === 0 && S.cleanVersion(1.5) === 0 && S.cleanVersion('3') === 0 && S.cleanVersion(2e9) === 0 && S.cleanVersion(4) === 4, 'copie : version relue telle quelle ; une version fausse devient 0');
const srv = { plan: P.emptyPlan(), version: 4 }, srvFull = { plan, version: 4 };
ok(S.decideLoad(null, srv).kind === 'use-server' && S.decideLoad({ plan, version: 4, dirty: false }, srv).kind === 'use-server', 'rien à envoyer : le serveur gagne');
ok(JSON.stringify(S.decideLoad({ plan, version: 4, dirty: true }, srv)) === '{"kind":"push-local","base":4}', 'changements pas encore envoyés, partis de la MÊME version : ils partent au serveur (base = version du serveur)');
ok(S.decideLoad({ plan, version: 3, dirty: true }, srv).kind === 'lost', 'changements pas envoyés mais le serveur est plus récent : le serveur gagne (et on le dit)');
ok(S.decideLoad({ plan, version: 0, dirty: true }, { plan: P.emptyPlan(), version: 0 }).kind === 'push-local', 'ancien plan de l\'appareil, rien sur le serveur (version 0) : il est envoyé UNE fois');
ok(S.decideLoad({ plan, version: 0, dirty: true }, srvFull).kind === 'use-server' && S.decideLoad({ plan: P.emptyPlan(), version: 2, dirty: true }, srv).kind === 'use-server', 'même contenu, ou ancien plan vide : le serveur gagne sans message');
ok(S.samePlan(plan, JSON.parse(JSON.stringify(plan))) && !S.samePlan(plan, P.emptyPlan()) && S.samePlan({ floors: [{ name: 'a', id: 'f', cubes: [] }] }, { floors: [{ id: 'f', name: 'a', cubes: [] }] }), 'deux plans : même contenu = identiques, même si les clés sont dans un autre ordre');
ok(S.isTransient(0) && S.isTransient(500) && S.isTransient(503) && !S.isTransient(400) && !S.isTransient(403) && !S.isTransient(422), 'pas de réseau ou serveur en panne : on garde et on réessaie ; refus (400, 403, 422) : on ne réessaie pas en boucle');

// ---------- 7) Écran ----------
const bad = (html: string) => /NaN|Infinity|undefined|\[object|\bnull\b/.test(html);
const prods = [{ id: 'p1', name: 'Riz' }, { id: 'p2', name: 'Sucre' }, { id: 'p3', name: 'Huile' }];
const view = (pl: P.Plan, q: string, ids: string[], t: (fr: string, en: string) => string, start = '') => renderToString(<StockPlan plan={pl} onChange={() => {}} products={prods} query={q} litIds={new Set(ids)} onClose={() => {}} t={t} startCubeId={start} />).replace(/<!-- -->/g, '').replace(/&#x27;/g, "'");
const vEmpty = view(P.emptyPlan(), '', [], tFr);
ok(vEmpty.includes('data-stock-plan') && vEmpty.includes('data-stock-add-floor') && vEmpty.includes('Aucun étage pour le moment') && !vEmpty.includes('data-stock-canvas'), 'écran sans étage : on propose « + Étage », pas de plan vide à l\'écran');
const vFull = view(plan, '', [], tFr);
if (process.env.DBG) console.log(['data-stock-canvas','data-stock-cube=','data-stock-add-cube="wide"','data-stock-shape=','data-stock-colors','data-stock-del-floor'].map(x=>x+':'+vFull.includes(x)).join(' '), 'bad=', (vFull.match(/NaN|Infinity|undefined|\[object|\bnull\b/)||[])[0]);
ok(vFull.includes('data-stock-canvas') && vFull.includes('data-stock-cube=') && vFull.includes('data-stock-add-cube="wide"') && vFull.includes('data-stock-del-floor') && vFull.includes('data-stock-floor-name') && !bad(vFull), 'écran : étages, cubes, boutons d\'ajout par forme, nom, supprimer ; aucun NaN ni « undefined »');
ok(vFull.includes('1 produit sans emplacement') || vFull.includes('produits sans emplacement'), 'écran : dit combien de produits n\'ont pas d\'emplacement');
const viewS = (sync: any, notice: any) => renderToString(<StockPlan plan={plan} onChange={() => {}} products={prods} query="" litIds={new Set<string>()} onClose={() => {}} t={tFr} sync={sync} notice={notice} onRetry={() => {}} onDismissNotice={() => {}} />).replace(/<!-- -->/g, '').replace(/&#x27;/g, "'");
ok(!vFull.includes('data-stock-sync') && !vFull.includes('data-stock-notice'), 'sans état de partage (props absentes) : rien n\'est affiché de plus');
ok(viewS('saved', '').includes('Plan enregistré, partagé') && viewS('saving', '').includes('Enregistrement') && viewS('loading', '').includes('Chargement du plan'), 'état : chargement, enregistrement, enregistré et partagé');
ok(viewS('offline', '').includes('Pas de réseau') && viewS('offline', '').includes('data-stock-retry') && viewS('error', '').includes('data-stock-retry') && !viewS('saved', '').includes('data-stock-retry'), 'hors ligne ou en erreur : message clair et bouton « Réessayer » (jamais quand tout va bien)');
ok(viewS('saved', 'conflict').includes('data-stock-notice="conflict"') && viewS('saved', 'conflict').includes('Un autre appareil venait d\'enregistrer') && viewS('saved', 'lost').includes('Un plan partagé existait déjà') && viewS('error', 'rejected').includes('Le serveur a refusé ce plan') && viewS('saved', 'conflict').includes('data-stock-notice-close'), 'messages : conflit, plan partagé déjà là, plan refusé ; on peut les fermer');
const vEdit = view(plan, '', [], tFr, b.cubeId);
ok(vEdit.includes('data-stock-cube-name') && vEdit.includes('data-stock-shape="small"') && vEdit.includes('data-stock-shape="big"') && vEdit.includes('data-stock-colors') && vEdit.includes('data-stock-size-plus="w"') && vEdit.includes('data-stock-size-minus="h"') && vEdit.includes('data-stock-del-cube') && vEdit.includes('data-stock-filter') && vEdit.includes('data-stock-unassign="p1"') && vEdit.includes('Produits dans ce cube') && !bad(vEdit), 'cube choisi : nom, 5 formes, taille, 8 couleurs, supprimer, produits rangés (retirer) et recherche pour en ranger');
ok(vEdit.includes('data-stock-assign="p2"') && vEdit.includes('data-stock-assign="p3"') && !vEdit.includes('data-stock-assign="p1"'), 'cube choisi : on propose les produits pas encore dedans, pas celui déjà dedans');
ok((vEdit.match(/aria-label="Couleur #/g) || []).length === P.COLORS.length, 'cube choisi : une pastille par couleur de la palette');
const vNoCube = view(plan, '', [], tFr);
ok(!vNoCube.includes('data-stock-cube-name') && vNoCube.includes('Touchez un cube pour le modifier'), 'aucun cube choisi : on explique quoi faire, pas de formulaire vide');
const vLit = view(plan, 'riz', ['p1'], tFr);
ok(vLit.includes('data-stock-lit') && vLit.includes('data-stock-found') && vLit.includes('Étage 1 · B1'), 'recherche « riz » : le cube B1 s\'allume et l\'emplacement est écrit');
const vNo = view(plan, 'huile', ['p3'], tFr);
ok(!vNo.includes('data-stock-lit') && vNo.includes('pas encore d\'emplacement'), 'produit trouvé mais pas rangé : on le dit, aucun cube n\'est allumé');
const vEn = view(plan, 'riz', ['p1'], tEn);
ok(vEn.includes('Stock plan') && vEn.includes('Floor') && vEn.includes('Found here') && !/Étage|Plan du stock|Aucun|Chercher|Supprimer/.test(vEn.replace(/Étage 1|Étage 2/g, '')), 'écran en anglais : aucun libellé français (les noms tapés par le vendeur restent tels quels)');
const card = (place: string) => renderToString(<PosProductCard product={{ id: 'p1', name: 'Riz', category: '', unit: 'kg', buy_price_ar: 0, sell_price_ar: 3000, alert_threshold: 0 }} qty={5} inCart={0} onAdd={() => {}} t={tFr} {...(place ? { place } : {})} />).replace(/<!-- -->/g, '');
ok(card('Étage 1 · B1').includes('data-pos-place') && card('Étage 1 · B1').includes('Étage 1 · B1') && !card('').includes('data-pos-place'), 'carte produit : l\'emplacement s\'affiche seulement s\'il existe (la Caisse du responsable ne change pas)');

// ---------- 8) Branchement et garanties ----------
const page = read('src/views/PosSellerPage.tsx'), comp = read('src/components/pos/StockPlan.tsx'), hook = read('src/utils/useStockPlan.ts'), rules = read('src/utils/stockPlan.ts'), dev = read('src/utils/stockPlanDevice.ts');
ok(!/localStorage|sessionStorage|indexedDB/.test(page + comp + hook + rules), 'la page vendeur, l\'écran, le hook et les règles ne touchent jamais le stockage local');
ok(/localStorage/.test(dev) && /'df_stock_plan'/.test(dev) && /import \{ loadEntries, saveEntries \} from '\.\/stockPlanDevice'/.test(hook), 'seule porte vers l\'appareil : utils/stockPlanDevice.ts');
ok(/<StockPlan /.test(page) && /data-pos-plan-toggle/.test(page) && /place=\{[^}]*placeText\(locate\(plan, h\.product\.id\)\)\}/.test(page) && /useStockPlan\(current\?\.id \?\? '', planOpen\)/.test(page) && /onChange=\{sp\.setPlan\}/.test(page) && /sync=\{sp\.sync\}/.test(page), 'page vendeur : bouton « Plan du stock », plan ouvert dans la page, emplacement sur la carte, un plan par stockage');
ok(!/StockPlan|useStockPlan/.test(read('src/views/admin/PosPage.tsx')), 'la Caisse du responsable n\'est pas touchée');
ok(!/fetch\(|db\./.test(comp + rules + dev + read('src/utils/stockPlanSync.ts')), 'l\'écran, les règles et la copie sur l\'appareil ne font aucun appel réseau');
ok(/db\.posSellerPlan\(/.test(hook) && /db\.posSellerPlanSave\(/.test(hook) && !/fetch\(/.test(hook), 'seul le hook parle au serveur, par les deux méthodes du store (pos-plan, pos-plan-save)');

// ---------- Glisser-déposer au doigt : produit sur un cube, nouveau cube sur le plan ----------
{
  const comp = read('src/components/pos/StockPlan.tsx'), css = read('src/index.css');
  ok(/\[data-stock-cube\]\[role="button"\][^{]*\{ touch-action: pan-y; \}/.test(css) && css.indexOf('data-stock-cube][role="button"]') > css.indexOf('[role="button"], input, select, textarea, label { touch-action: manipulation; }'), 'cube, produit et bouton « + cube » : la page défile tant qu\'on n\'a pas maintenu (règle placée APRÈS la règle générale « manipulation »)');
  ok(/data-stock-chip=\{p\.id\}/.test(comp) && /startCarry\(e, p\.name, dropProduct\(p\.id\)\)/.test(comp) && /assignProduct\(planRef\.current, floor\.id, id, productId\)/.test(comp), 'un produit tenu puis déposé sur un cube y est rangé');
  ok(/onPointerDown=\{e => startCarry\(e, t\(SHAPES\[s\]\.fr, SHAPES\[s\]\.en\), dropCube\(s\)\)\}/.test(comp) && /suppressClick/.test(comp), 'un bouton « + cube » tenu puis déposé sur le plan crée le cube à cet endroit ; un simple toucher l\'ajoute comme avant');
  const f0 = P.addFloor(P.emptyPlan(), 'E', id)!;
  const a = P.addCube(f0.plan, f0.floorId, 'square', 'A', P.COLORS[0], id, { x: 10, y: 5 })!;
  const c1 = a.plan.floors[0].cubes[0];
  ok(c1.x === 10 && c1.y === 5, 'cube déposé à une place libre : il y reste');
  const b = P.addCube(a.plan, f0.floorId, 'square', 'B', P.COLORS[1], id, { x: 11, y: 6 })!;
  ok(noOverlap(b.plan) && b.plan.floors[0].cubes.length === 2, 'cube déposé sur un autre : il prend la première place libre, jamais de chevauchement');
  const c = P.addCube(f0.plan, f0.floorId, 'big', 'C', P.COLORS[0], id, { x: 99, y: -4 })!;
  ok(P.inBounds(c.plan.floors[0].cubes[0]), 'cube déposé hors de l\'étage : ramené dans l\'étage');
}

// ---------- Appui long avant de déplacer ; ticket remplacé par les produits quand le plan est ouvert ----------
{
  const comp = read('src/components/pos/StockPlan.tsx'), page = read('src/views/PosSellerPage.tsx');
  ok(/HOLD_MS = 450/.test(comp) && /armed/.test(comp) && /e\.pointerType === 'mouse'/.test(comp), 'doigt : il faut maintenir (450 ms) avant que le cube, le produit ou le bouton se détache ; souris : tout de suite');
  ok(/Math\.hypot\(dx, dy\) > HOLD_SLOP/.test(comp) && /Math\.hypot\(ev\.clientX - sx, ev\.clientY - sy\) > HOLD_SLOP/.test(comp), 'bouger avant la fin de l\'appui long = la page défile (le geste est abandonné)');
  ok(/lock\.current/.test(comp) && /addEventListener\('touchmove', stop, \{ passive: false \}\)/.test(comp), 'une fois attrapé, le défilement de la page est bloqué (écouteur actif sur le document)');
  ok(/\{planOpen \? <aside ref=\{setChipsHost\}/.test(page) && /chipsHost=\{wide \? chipsHost : null\}/.test(page), 'plan ouvert (écran large) : les produits à ranger remplacent le ticket dans la colonne de droite');
  ok(/tab === 'sell' && !planOpen && \(/.test(page) && /drawer && tab === 'sell' && !planOpen/.test(page), 'plan ouvert (téléphone) : barre du ticket et tiroir masqués');
  ok(/\{!planOpen && \(<>/.test(page), 'plan ouvert : la grille des produits à vendre est masquée');
  ok(/createPortal\(chips, chipsHost\)/.test(comp), 'la liste des produits se pose dans la colonne de droite, ou sous le plan sans colonne');
}

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
