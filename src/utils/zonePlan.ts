// Plan de zones du vendeur : règles pures (grille, zones, lignes, colonnes, bloquer, supprimer), sans écran, sans réseau, sans stockage.
// Une grille de zones plein écran ; chaque produit est rangé dans UNE zone (champ `zone_id` du produit, phase 2). Un produit sans zone, ou dont la zone n'existe plus, est dans « Accueil ».
// La zone « Accueil » (id `home`) existe toujours : elle ne se supprime pas et ne se bloque pas. Le plan ne contient JAMAIS un produit, un prix ni un stock : seulement la grille.
// Le serveur (df-api, bloc STOCKPLAN) a la COPIE exacte de `cleanGrid` (`gridClean`) : les deux sont comparées sur des milliers de cas au hasard par check:stock-plan-server.
// Remplace l'ancien « plan du stock » (étages, cubes, boîtes), retiré.

export const HOME_ID = 'home';
export const ZONE_MAX_SIDE = 6; // 6 lignes et 6 colonnes au plus
export const ZONE_MAX_ZONES = 36; // = 6 × 6
export const ZONE_MAX_NAME = 24;
export const ZONE_COLORS = ['#F4D35E', '#C8B6FF', '#FF8FA3', '#8ECAE6', '#FFB86B', '#B7E4C7', '#1B2A49', '#6D2E46'];
export const HOME_NAME = 'Accueil';

export type ZoneStatus = 'active' | 'blocked';
export interface Zone { id: string; name: string; color: string; status: ZoneStatus; order?: number } // `order` : numéro de la zone (1 à 9999), facultatif
export interface ZoneGrid { cols: number; rows: number; slots: (string | null)[]; zones: Zone[] }
export type ZoneDir = 'l' | 'r' | 'u' | 'd';

export const ORDER_MAX = 9999;
/** Numéro d'ordre (zone ou produit) : un entier de 1 à 9999, sinon 0 (= pas de numéro). Même règle que le serveur. */
export const cleanOrder = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= ORDER_MAX ? v : 0);

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const clampSide = (n: unknown, fallback: number): number => (fin(n) ? Math.min(Math.max(Math.round(n), 1), ZONE_MAX_SIDE) : fallback);
const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, ZONE_MAX_NAME) : '');
/** Nom pendant la frappe : espaces doubles et espace au début enlevés, l'espace de la fin reste. */
const typing = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').replace(/^ /, '').slice(0, ZONE_MAX_NAME) : '');
const idOk = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(s);

/** Identifiant de zone d'un produit : le texte valide, sinon vide (= « Accueil »). « home » n'est jamais écrit : « Accueil » = pas de zone. Même règle que le serveur (cleanProduct). */
export const cleanZoneId = (v: unknown): string => (idOk(v) && v !== HOME_ID ? v : '');

/** Version d'un plan envoyée par le serveur : un entier de 0 à 1 000 000 000, sinon 0. */
export const cleanVersion = (v: unknown): number => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000_000 ? (v as number) : 0);

export const defaultGrid = (): ZoneGrid => ({ cols: 1, rows: 1, slots: [HOME_ID], zones: [{ id: HOME_ID, name: HOME_NAME, color: ZONE_COLORS[0], status: 'active' }] });

/** Remet une grille en état sûr : tout ce qui est faux est ignoré ; « Accueil » existe toujours et n'est jamais bloquée ; une zone n'a qu'UNE case. Ne plante jamais. */
export function cleanGrid(raw: unknown): ZoneGrid {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  let cols = clampSide(r.cols, 1), rows = clampSide(r.rows, 1);
  const known = new Map<string, Zone>();
  for (const z of Array.isArray(r.zones) ? r.zones : []) {
    if (!z || typeof z !== 'object' || !idOk(z.id) || known.has(z.id) || known.size >= ZONE_MAX_ZONES) continue;
    const order = cleanOrder(z.order);
    known.set(z.id, {
      id: z.id,
      name: clean(z.name) || (z.id === HOME_ID ? HOME_NAME : 'Zone'),
      color: typeof z.color === 'string' && ZONE_COLORS.includes(z.color) ? z.color : ZONE_COLORS[0],
      status: z.status === 'blocked' && z.id !== HOME_ID ? 'blocked' : 'active',
      ...(order ? { order } : {}),
    });
  }
  let slots: (string | null)[] = [];
  const rawSlots: unknown[] = Array.isArray(r.slots) ? r.slots : [];
  const used = new Set<string>();
  for (let i = 0; i < cols * rows; i++) {
    const id = rawSlots[i];
    if (typeof id === 'string' && known.has(id) && !used.has(id)) { used.add(id); slots.push(id); } else slots.push(null);
  }
  if (!used.has(HOME_ID)) {
    const free = slots.indexOf(null);
    if (free >= 0) slots[free] = HOME_ID;
    else if (rows < ZONE_MAX_SIDE) { slots = [...slots, HOME_ID, ...Array(cols - 1).fill(null)]; rows += 1; }
    else if (cols < ZONE_MAX_SIDE) { const out: (string | null)[] = []; for (let y = 0; y < rows; y++) { out.push(...slots.slice(y * cols, (y + 1) * cols), y === 0 ? HOME_ID : null); } slots = out; cols += 1; }
    else slots[slots.length - 1] = HOME_ID; // grille 6 × 6 pleine sans « Accueil » : elle prend la dernière case
    if (!known.has(HOME_ID)) known.set(HOME_ID, { id: HOME_ID, name: HOME_NAME, color: ZONE_COLORS[0], status: 'active' });
    used.clear(); slots = slots.map(id => (id !== null && !used.has(id) ? (used.add(id), id) : null));
  }
  const zones: Zone[] = [];
  for (const id of slots) if (id !== null) zones.push(known.get(id) as Zone);
  return { cols, rows, slots, zones };
}

export const zoneById = (g: ZoneGrid, id: string): Zone | undefined => g.zones.find(z => z.id === id);
export const slotOf = (g: ZoneGrid, id: string): number => g.slots.indexOf(id);
export const posOf = (g: ZoneGrid, i: number): { col: number; row: number } => ({ col: i % g.cols, row: Math.floor(i / g.cols) });
/** Les zones dans l'ordre de lecture (de gauche à droite, de haut en bas) : pour la rangée des noms de zones. */
export const zonesInOrder = (g: ZoneGrid): Zone[] => g.slots.filter((id): id is string => id !== null).map(id => zoneById(g, id) as Zone);
/** Les zones par NUMÉRO : les numérotées d'abord (du plus petit au plus grand), puis les autres ; à numéro égal ou sans numéro, l'ordre de lecture du plan. Pour les listes (choix de la zone d'un produit, plan). */
export const zonesByNumber = (g: ZoneGrid): Zone[] => zonesInOrder(g).map((z, i) => ({ z, i })).sort((a, b) => (a.z.order || 1e9) - (b.z.order || 1e9) || a.i - b.i).map(x => x.z);
/** La zone où se trouve un produit : la sienne si elle existe, sinon « Accueil ». */
export const zoneFor = (g: ZoneGrid, zoneId: unknown): string => (typeof zoneId === 'string' && zoneById(g, zoneId) ? zoneId : HOME_ID);
/** Un produit se vend-il ? Pas s'il est dans une zone bloquée. */
export const sellableIn = (g: ZoneGrid, zoneId: unknown): boolean => zoneById(g, zoneFor(g, zoneId))?.status !== 'blocked';
/** La zone voisine d'une zone, dans une direction ; null = il n'y en a pas (bord de la grille ou case vide). Une zone bloquée ne s'ouvre pas : on la saute (null). */
export function neighbor(g: ZoneGrid, id: string, dir: ZoneDir): string | null {
  const i = slotOf(g, id); if (i < 0) return null;
  const { col, row } = posOf(g, i);
  const c = col + (dir === 'l' ? -1 : dir === 'r' ? 1 : 0), r = row + (dir === 'u' ? -1 : dir === 'd' ? 1 : 0);
  if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return null;
  const n = g.slots[r * g.cols + c];
  return n && zoneById(g, n)?.status === 'active' ? n : null;
}

export type IdGen = (prefix: string) => string;
export const newZoneId: IdGen = prefix => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 0x7fffffff).toString(36)}`.slice(0, 40);

// ---------- lignes et colonnes ----------
export function addRow(g: ZoneGrid): ZoneGrid | null {
  return g.rows >= ZONE_MAX_SIDE ? null : { ...g, rows: g.rows + 1, slots: [...g.slots, ...Array<null>(g.cols).fill(null)] };
}
export function addCol(g: ZoneGrid): ZoneGrid | null {
  if (g.cols >= ZONE_MAX_SIDE) return null;
  const slots: (string | null)[] = [];
  for (let y = 0; y < g.rows; y++) slots.push(...g.slots.slice(y * g.cols, (y + 1) * g.cols), null);
  return { ...g, cols: g.cols + 1, slots };
}
/** Enlève la dernière ligne, seulement si elle est vide (aucune zone n'est perdue). */
export function removeRow(g: ZoneGrid): ZoneGrid | null {
  if (g.rows <= 1 || g.slots.slice((g.rows - 1) * g.cols).some(s => s !== null)) return null;
  return { ...g, rows: g.rows - 1, slots: g.slots.slice(0, (g.rows - 1) * g.cols) };
}
/** Enlève la dernière colonne, seulement si elle est vide. */
export function removeCol(g: ZoneGrid): ZoneGrid | null {
  if (g.cols <= 1) return null;
  for (let y = 0; y < g.rows; y++) if (g.slots[y * g.cols + g.cols - 1] !== null) return null;
  const slots: (string | null)[] = [];
  for (let y = 0; y < g.rows; y++) slots.push(...g.slots.slice(y * g.cols, y * g.cols + g.cols - 1));
  return { ...g, cols: g.cols - 1, slots };
}

// ---------- zones ----------
/** Crée une zone dans une case VIDE. Case prise, hors grille ou trop de zones : null. */
export function addZone(g: ZoneGrid, slot: number, name: string, color: string, id: IdGen = newZoneId): { grid: ZoneGrid; zoneId: string } | null {
  if (!Number.isInteger(slot) || slot < 0 || slot >= g.slots.length || g.slots[slot] !== null || g.zones.length >= ZONE_MAX_ZONES) return null;
  const zoneId = id('z');
  if (!idOk(zoneId) || zoneById(g, zoneId)) return null;
  const slots = g.slots.slice(); slots[slot] = zoneId;
  const zone: Zone = { id: zoneId, name: clean(name) || `Zone ${g.zones.length + 1}`, color: ZONE_COLORS.includes(color) ? color : ZONE_COLORS[g.zones.length % ZONE_COLORS.length], status: 'active' };
  return { grid: cleanGrid({ ...g, slots, zones: [...g.zones, zone] }), zoneId };
}
/** Déplace une zone : elle prend la case visée ; si une zone s'y trouve, elles échangent leur place. */
export function moveZone(g: ZoneGrid, id: string, toSlot: number): ZoneGrid {
  const from = slotOf(g, id);
  if (from < 0 || !Number.isInteger(toSlot) || toSlot < 0 || toSlot >= g.slots.length || toSlot === from) return g;
  const slots = g.slots.slice(); slots[from] = slots[toSlot]; slots[toSlot] = id;
  return { ...g, slots };
}
export const renameZone = (g: ZoneGrid, id: string, name: string): ZoneGrid => (zoneById(g, id) ? { ...g, zones: g.zones.map(z => (z.id === id ? { ...z, name: typing(name) } : z)) } : g);
/** Numéro d'une zone : 1 à 9999 ; 0, vide ou faux = pas de numéro (la clé est enlevée). */
export const setZoneOrder = (g: ZoneGrid, id: string, order: unknown): ZoneGrid => {
  if (!zoneById(g, id)) return g;
  const o = cleanOrder(order);
  return { ...g, zones: g.zones.map(z => { if (z.id !== id) return z; const { order: _old, ...rest } = z; return o ? { ...rest, order: o } : rest; }) };
};
export const recolorZone = (g: ZoneGrid, id: string, color: string): ZoneGrid => (zoneById(g, id) && ZONE_COLORS.includes(color) ? { ...g, zones: g.zones.map(z => (z.id === id ? { ...z, color } : z)) } : g);
/** Bloquer ou débloquer. « Accueil » ne se bloque jamais. */
export const setBlocked = (g: ZoneGrid, id: string, blocked: boolean): ZoneGrid => (id === HOME_ID || !zoneById(g, id) ? g : { ...g, zones: g.zones.map(z => (z.id === id ? { ...z, status: blocked ? 'blocked' : 'active' } : z)) });
/** Supprime une zone. « Accueil » ne se supprime jamais (null). Ses produits ne sont pas touchés : sans zone connue, ils sont dans « Accueil » (`zoneFor`). */
export function removeZone(g: ZoneGrid, id: string): ZoneGrid | null {
  if (id === HOME_ID || !zoneById(g, id)) return null;
  return { ...g, slots: g.slots.map(s => (s === id ? null : s)), zones: g.zones.filter(z => z.id !== id) };
}
/** Nom à écrire quand un nom est vide (fin de frappe) : « Accueil » pour la page principale, sinon « Zone ». */
export const finishName = (g: ZoneGrid, id: string): ZoneGrid => (zoneById(g, id) ? { ...g, zones: g.zones.map(z => (z.id === id ? { ...z, name: clean(z.name) || (id === HOME_ID ? HOME_NAME : 'Zone') } : z)) } : g);

// ---------- déplacer et numéroter des produits (route serveur pos-zone-assign) ----------
export const ASSIGN_MAX = 50;
export interface AssignItem { id: string; zone?: string; order?: number } // zone : '' = « Accueil » ; order : 0 = enlever le numéro ; clé absente = ne pas toucher
export type AssignResult = { ok: true; items: AssignItem[] } | { ok: false; code: 'bad_items' | 'too_many' | 'bad_order' };
const productIdOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(v);
/** Nettoie la demande « mets ces produits dans cette zone, avec ce numéro » : 1 à 50 produits, chacun avec une zone, un numéro, ou les deux ; jamais deux fois le même produit.
 *  Ne dit RIEN de l'existence de la zone ou du produit : c'est le serveur qui le vérifie. Copie exacte côté serveur (`posAssignClean`), comparée au hasard par check:pos-server. */
export function cleanAssign(raw: unknown): AssignResult {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, code: 'bad_items' };
  if (raw.length > ASSIGN_MAX) return { ok: false, code: 'too_many' };
  const seen = new Set<string>(); const items: AssignItem[] = [];
  for (const r of raw as any[]) {
    if (!r || typeof r !== 'object' || !productIdOk(r.product_id) || seen.has(r.product_id)) return { ok: false, code: 'bad_items' };
    seen.add(r.product_id);
    const it: AssignItem = { id: r.product_id };
    if (r.zone_id !== undefined) {
      if (r.zone_id === null || r.zone_id === '' || r.zone_id === HOME_ID) it.zone = '';
      else if (idOk(r.zone_id)) it.zone = r.zone_id;
      else return { ok: false, code: 'bad_items' };
    }
    if (r.order !== undefined) {
      if (r.order === null || r.order === 0) it.order = 0;
      else if (cleanOrder(r.order)) it.order = r.order as number;
      else return { ok: false, code: 'bad_order' };
    }
    if (it.zone === undefined && it.order === undefined) return { ok: false, code: 'bad_items' };
    items.push(it);
  }
  return { ok: true, items };
}
