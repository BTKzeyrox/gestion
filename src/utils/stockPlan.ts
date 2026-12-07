// Plan du stock du vendeur : règles pures (étages, cubes, boîtes, produit → cube), sans écran, sans réseau, sans stockage. Plan : PLAN_STOCK_EMPLACEMENTS.md.
// Utilisé par : components/pos/StockPlan.tsx, utils/useStockPlan.ts, views/PosSellerPage.tsx (emplacement écrit sur la carte du produit). Contrôlé par : npm run check:stock-plan.
// Un plan = des ÉTAGES ; un étage = une grille de PLAN_COLS × PLAN_ROWS cases ; un cube ou une boîte = un rectangle de cases (x, y = coin en haut à gauche, w, h = taille en cases).
// Le vendeur crée, renomme, déplace, change la forme / taille / couleur, supprime. Deux cubes ne se chevauchent jamais. Un produit n'est que dans UN cube.
// Toutes les fonctions rendent un NOUVEAU plan (jamais de modification sur place) ; une action impossible (pas de place, hors de l'étage) rend le MÊME plan, sans erreur.
// Les ids des produits ne sont que des textes : aucun prix, aucun stock, aucune vente ici.

export const PLAN_COLS = 16;
export const PLAN_ROWS = 10;
export const MAX_FLOORS = 12;
export const MAX_CUBES = 60;       // par étage
export const MAX_PRODUCTS = 100;   // par cube
export const MAX_NAME = 24;
export const MAX_SIDE = 8;         // plus grand côté d'un cube, en cases

export type CubeShape = 'small' | 'square' | 'wide' | 'tall' | 'big';
export const SHAPE_ORDER: CubeShape[] = ['small', 'square', 'wide', 'tall', 'big'];
/** Formes de départ (on peut ensuite agrandir ou réduire chaque côté). */
export const SHAPES: Record<CubeShape, { w: number; h: number; fr: string; en: string }> = {
  small: { w: 2, h: 2, fr: 'Petit cube', en: 'Small cube' },
  square: { w: 3, h: 3, fr: 'Cube', en: 'Cube' },
  wide: { w: 5, h: 3, fr: 'Boîte large', en: 'Wide box' },
  tall: { w: 3, h: 5, fr: 'Boîte haute', en: 'Tall box' },
  big: { w: 6, h: 6, fr: 'Grande boîte', en: 'Big box' },
};
export const COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#64748b', '#14b8a6'];

export interface Cube { id: string; label: string; x: number; y: number; w: number; h: number; shape: CubeShape; color: string; products: string[] }
export interface Floor { id: string; name: string; cubes: Cube[] }
export interface Plan { floors: Floor[] }
export interface Place { floorId: string; floorName: string; cubeId: string; cubeLabel: string }

export const emptyPlan = (): Plan => ({ floors: [] });
export type IdGen = (prefix: string) => string;
/** Identifiant court et unique sur l'appareil (lettres et chiffres). */
export const newId: IdGen = prefix => `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 0x7fffffff).toString(36)}`;

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const clean = (s: unknown, max = MAX_NAME): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Nom pendant la frappe : espaces doubles et espace au début enlevés, mais l'espace de la fin reste (sinon « Étage 1 » deviendrait « Étage1 » en tapant). */
const typing = (s: unknown, max = MAX_NAME): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').replace(/^ /, '').slice(0, max) : '');
const clampInt = (n: number, lo: number, hi: number): number => Math.min(Math.max(Math.round(n), lo), hi);
const floorOf = (p: Plan, id: string): Floor | undefined => p.floors.find(f => f.id === id);
const cubeOf = (f: Floor | undefined, id: string): Cube | undefined => f?.cubes.find(c => c.id === id);
const mapFloor = (p: Plan, id: string, fn: (f: Floor) => Floor): Plan => ({ floors: p.floors.map(f => (f.id === id ? fn(f) : f)) });
const mapCube = (p: Plan, fid: string, cid: string, fn: (c: Cube) => Cube): Plan => mapFloor(p, fid, f => ({ ...f, cubes: f.cubes.map(c => (c.id === cid ? fn(c) : c)) }));

/** Texte sans accent, en minuscules : pour chercher un produit par son nom. */
export const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

type Rect = { x: number; y: number; w: number; h: number };
export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const inBounds = (r: Rect): boolean => r.x >= 0 && r.y >= 0 && r.w >= 1 && r.h >= 1 && r.x + r.w <= PLAN_COLS && r.y + r.h <= PLAN_ROWS;
/** Ce rectangle tient-il dans l'étage, sans toucher un autre cube que `ignoreId` ? */
export const fits = (floor: Floor, r: Rect, ignoreId = ''): boolean => inBounds(r) && !floor.cubes.some(c => c.id !== ignoreId && overlaps(c, r));
/** Première place libre (de haut en bas, de gauche à droite) pour un rectangle w × h ; null = plus de place. */
export function freeSpot(floor: Floor, w: number, h: number, ignoreId = ''): { x: number; y: number } | null {
  for (let y = 0; y + h <= PLAN_ROWS; y++) for (let x = 0; x + w <= PLAN_COLS; x++) if (fits(floor, { x, y, w, h }, ignoreId)) return { x, y };
  return null;
}
/** Ramène une position dans l'étage (le cube ne sort jamais) : arrondie à la case. */
export const clampXY = (x: number, y: number, w: number, h: number): { x: number; y: number } =>
  ({ x: clampInt(fin(x) ? x : 0, 0, Math.max(0, PLAN_COLS - w)), y: clampInt(fin(y) ? y : 0, 0, Math.max(0, PLAN_ROWS - h)) });

// ---------- étages ----------
export function addFloor(p: Plan, name: string, id: IdGen = newId): { plan: Plan; floorId: string } | null {
  if (p.floors.length >= MAX_FLOORS) return null;
  const floorId = id('fl');
  return { plan: { floors: [...p.floors, { id: floorId, name: clean(name) || `${p.floors.length + 1}`, cubes: [] }] }, floorId };
}
export const renameFloor = (p: Plan, floorId: string, name: string): Plan => (floorOf(p, floorId) ? mapFloor(p, floorId, f => ({ ...f, name: typing(name) })) : p);
export const removeFloor = (p: Plan, floorId: string): Plan => (floorOf(p, floorId) ? { floors: p.floors.filter(f => f.id !== floorId) } : p);

// ---------- cubes et boîtes ----------
/** Ajoute un cube de cette forme à la première place libre de l'étage. Pas de place (ou trop de cubes) : null. */
export function addCube(p: Plan, floorId: string, shape: CubeShape, label: string, color: string, id: IdGen = newId, at?: { x: number; y: number }): { plan: Plan; cubeId: string } | null {
  const f = floorOf(p, floorId); const s = SHAPES[shape];
  if (!f || !s || f.cubes.length >= MAX_CUBES) return null;
  const want = at ? clampXY(at.x, at.y, s.w, s.h) : null; // posé là où on l'a lâché ; si la place est prise : première place libre
  const spot = want && fits(f, { ...want, w: s.w, h: s.h }) ? want : freeSpot(f, s.w, s.h); if (!spot) return null;
  const cubeId = id('cb');
  const cube: Cube = { id: cubeId, label: clean(label) || SHAPES[shape].fr, x: spot.x, y: spot.y, w: s.w, h: s.h, shape, color: COLORS.includes(color) ? color : COLORS[0], products: [] };
  return { plan: mapFloor(p, floorId, fl => ({ ...fl, cubes: [...fl.cubes, cube] })), cubeId };
}
/** Déplace le cube à (x, y) : arrondi à la case, ramené dans l'étage. Si la place est prise par un autre cube : rien ne bouge (même plan). */
export function moveCube(p: Plan, floorId: string, cubeId: string, x: number, y: number): Plan {
  const f = floorOf(p, floorId); const c = cubeOf(f, cubeId); if (!f || !c) return p;
  const pos = clampXY(x, y, c.w, c.h);
  if (pos.x === c.x && pos.y === c.y) return p;
  if (!fits(f, { ...pos, w: c.w, h: c.h }, c.id)) return p;
  return mapCube(p, floorId, cubeId, k => ({ ...k, ...pos }));
}
/** Change la forme (taille de départ de la forme). Garde la place si elle suffit, sinon cherche une place libre, sinon ne change rien. */
export function setShape(p: Plan, floorId: string, cubeId: string, shape: CubeShape): Plan {
  const f = floorOf(p, floorId); const c = cubeOf(f, cubeId); const s = SHAPES[shape]; if (!f || !c || !s) return p;
  const here = clampXY(c.x, c.y, s.w, s.h);
  const pos = fits(f, { ...here, w: s.w, h: s.h }, c.id) ? here : freeSpot(f, s.w, s.h, c.id);
  if (!pos) return p;
  return mapCube(p, floorId, cubeId, k => ({ ...k, ...pos, w: s.w, h: s.h, shape }));
}
/** Agrandit ou réduit les côtés de `dw` / `dh` cases (1 au minimum, MAX_SIDE au plus). Pas la place : rien ne change. */
export function resizeCube(p: Plan, floorId: string, cubeId: string, dw: number, dh: number): Plan {
  const f = floorOf(p, floorId); const c = cubeOf(f, cubeId); if (!f || !c) return p;
  const w = clampInt(c.w + (fin(dw) ? dw : 0), 1, MAX_SIDE), h = clampInt(c.h + (fin(dh) ? dh : 0), 1, MAX_SIDE);
  if (w === c.w && h === c.h) return p;
  if (!fits(f, { x: c.x, y: c.y, w, h }, c.id)) return p;
  return mapCube(p, floorId, cubeId, k => ({ ...k, w, h }));
}
export const setColor = (p: Plan, floorId: string, cubeId: string, color: string): Plan => (COLORS.includes(color) ? mapCube(p, floorId, cubeId, k => ({ ...k, color })) : p);
export const renameCube = (p: Plan, floorId: string, cubeId: string, label: string): Plan => mapCube(p, floorId, cubeId, k => ({ ...k, label: typing(label) }));
export const removeCube = (p: Plan, floorId: string, cubeId: string): Plan => (cubeOf(floorOf(p, floorId), cubeId) ? mapFloor(p, floorId, f => ({ ...f, cubes: f.cubes.filter(c => c.id !== cubeId) })) : p);

// ---------- produits ----------
/** Retire le produit de tous les cubes. */
export const unassignProduct = (p: Plan, productId: string): Plan => ({ floors: p.floors.map(f => ({ ...f, cubes: f.cubes.map(c => (c.products.includes(productId) ? { ...c, products: c.products.filter(x => x !== productId) } : c)) })) });
/** Met le produit dans ce cube (et l'enlève de son ancien cube : un produit n'a qu'un emplacement). Cube plein ou inconnu : rien ne change. */
export function assignProduct(p: Plan, floorId: string, cubeId: string, productId: string): Plan {
  const c = cubeOf(floorOf(p, floorId), cubeId); if (!c || !productId) return p;
  if (c.products.includes(productId)) return p;
  if (c.products.length >= MAX_PRODUCTS) return p;
  return mapCube(unassignProduct(p, productId), floorId, cubeId, k => ({ ...k, products: [...k.products, productId] }));
}
/** Où est ce produit ? null = pas encore placé. */
export function locate(p: Plan, productId: string): Place | null {
  for (const f of p.floors) for (const c of f.cubes) if (c.products.includes(productId)) return { floorId: f.id, floorName: f.name, cubeId: c.id, cubeLabel: c.label };
  return null;
}
export const placeText = (pl: Place | null): string => (pl ? [pl.floorName, pl.cubeLabel].filter(Boolean).join(' · ') : '');
/** Cubes (et étages) qui contiennent au moins un de ces produits : pour les allumer pendant une recherche. */
export function litUp(p: Plan, ids: ReadonlySet<string>): { cubes: Set<string>; floors: Set<string> } {
  const cubes = new Set<string>(), floors = new Set<string>();
  if (ids.size === 0) return { cubes, floors };
  for (const f of p.floors) for (const c of f.cubes) if (c.products.some(x => ids.has(x))) { cubes.add(c.id); floors.add(f.id); }
  return { cubes, floors };
}
/** Combien de produits de la liste n'ont encore aucun emplacement ? */
export const unplacedCount = (p: Plan, productIds: string[]): number => { const placed = new Set<string>(); for (const f of p.floors) for (const c of f.cubes) for (const x of c.products) placed.add(x); return productIds.filter(id => !placed.has(id)).length; };

// ---------- lecture prudente (appareil) ----------
/** Remet un plan lu sur l'appareil en état sûr : tout ce qui est faux est ignoré ; un cube hors de l'étage ou qui en touche un autre est écarté ; limites respectées. Ne plante jamais. */
export function cleanPlan(raw: unknown): Plan {
  const floorsRaw = raw && typeof raw === 'object' && Array.isArray((raw as { floors?: unknown }).floors) ? (raw as { floors: unknown[] }).floors : [];
  const floors: Floor[] = [];
  const seenFloor = new Set<string>(), seenCube = new Set<string>();
  for (const fr of floorsRaw) {
    if (floors.length >= MAX_FLOORS) break;
    if (!fr || typeof fr !== 'object') continue;
    const f = fr as Record<string, unknown>;
    if (typeof f.id !== 'string' || !f.id || seenFloor.has(f.id)) continue;
    seenFloor.add(f.id);
    const floor: Floor = { id: f.id, name: clean(f.name), cubes: [] };
    for (const cr of Array.isArray(f.cubes) ? f.cubes : []) {
      if (floor.cubes.length >= MAX_CUBES) break;
      if (!cr || typeof cr !== 'object') continue;
      const c = cr as Record<string, unknown>;
      if (typeof c.id !== 'string' || !c.id || seenCube.has(c.id)) continue;
      if (!fin(c.x) || !fin(c.y) || !fin(c.w) || !fin(c.h)) continue;
      const rect = { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h) };
      if (rect.w > MAX_SIDE || rect.h > MAX_SIDE || !fits(floor, rect)) continue;
      seenCube.add(c.id);
      const prods = Array.isArray(c.products) ? [...new Set(c.products.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80))].slice(0, MAX_PRODUCTS) : [];
      floor.cubes.push({ id: c.id, label: clean(c.label), ...rect, shape: SHAPE_ORDER.includes(c.shape as CubeShape) ? (c.shape as CubeShape) : 'square', color: typeof c.color === 'string' && COLORS.includes(c.color) ? c.color : COLORS[0], products: prods });
    }
    floors.push(floor);
  }
  // un produit n'a qu'un emplacement : si le texte lu le met dans deux cubes, seul le premier le garde
  const placed = new Set<string>();
  for (const f of floors) for (const c of f.cubes) c.products = c.products.filter(x => (placed.has(x) ? false : (placed.add(x), true)));
  return { floors };
}
/** Tous les plans de l'appareil : un plan par stockage. Texte cassé = aucun plan. */
export function parsePlans(raw: unknown): Record<string, Plan> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, Plan> = {};
    for (const [k, plan] of Object.entries(v as Record<string, unknown>)) if (k.length <= 80) out[k] = cleanPlan(plan);
    return out;
  } catch { return {}; }
}
export const serializePlans = (plans: Record<string, Plan>): string => JSON.stringify(plans);
