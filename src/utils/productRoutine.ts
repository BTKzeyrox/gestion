// Routine des produits : chaque produit est jugé selon SON PROPRE rythme de vente (un produit vendu tous les 2 ou 4 mois n'est jamais « dormant » à tort).
// Pas d'écran, pas de serveur : on lit les ventes (sorties « Vente V-… » du stock) et le stock. Utilisé par : views/GestionAnalyse.tsx (page Analyse), utils/alerts.ts (alertes « à racheter » / « en retard »). Contrôlé par : npm run check:routine.
// Règles : rythme = écart habituel (médiane) entre deux jours de vente, sur 12 mois. « En retard » = pas de vente depuis plus de 2 fois ce rythme (au moins 30 jours). Moins de 2 jours de vente = pas de rythme : « à surveiller », sans alerte avant 4 mois.
import type { Product, StockMove } from '../types';
import { daysBetween } from './stats';
import { parseSaleNote } from './pos';
import { quantities } from './stock';

export type RoutineClass = 'star' | 'regular' | 'rare' | 'late' | 'new' | 'watch';
export interface RoutineRow {
  product: Product; cls: RoutineClass; qty: number;
  salesDays: number;           // nombre de jours de vente (12 derniers mois)
  rhythm: number | null;       // jours entre deux ventes (médiane)
  last: string | null;         // date de la dernière vente
  since: number | null;        // jours depuis la dernière vente
  restock: boolean;            // à racheter : se vend bien et il reste peu de jours de stock (ou épuisé)
  stockDays: number | null;    // jours de stock au rythme actuel
}
export const RHYTHM_LATE_FACTOR = 2;   // « en retard » = plus de 2 fois le rythme habituel
export const LATE_MIN_DAYS = 30;       // jamais « en retard » avant 30 jours
export const WATCH_MONTHS_DAYS = 120;  // sans rythme connu : alerte seulement après 4 mois sans vente, avec du stock
export const RESTOCK_DAYS = 7;         // « à racheter » : moins de 7 jours de stock
export const NEW_DAYS = 14;            // produit « nouveau » : pas encore jugé

const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Seuils réglables (page Analyse). Gardés sur l'appareil, comme « ne plus alerter » : pas de serveur.
export interface RoutineCfg { lateFactor: number; lateMin: number; restockDays: number }
export const DEFAULT_CFG: RoutineCfg = { lateFactor: RHYTHM_LATE_FACTOR, lateMin: LATE_MIN_DAYS, restockDays: RESTOCK_DAYS };
const CFG_KEY = 'df_routine_cfg';
const clamp = (v: unknown, lo: number, hi: number, d: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export function readCfg(): RoutineCfg {
  try { const v = JSON.parse(localStorage.getItem(CFG_KEY) || 'null') || {}; return { lateFactor: clamp(v.lateFactor, 1.5, 6, DEFAULT_CFG.lateFactor), lateMin: clamp(v.lateMin, 7, 365, DEFAULT_CFG.lateMin), restockDays: clamp(v.restockDays, 1, 60, DEFAULT_CFG.restockDays) }; } catch { return { ...DEFAULT_CFG }; }
}
export function writeCfg(c: RoutineCfg): RoutineCfg {
  const clean = { lateFactor: clamp(c.lateFactor, 1.5, 6, DEFAULT_CFG.lateFactor), lateMin: clamp(c.lateMin, 7, 365, DEFAULT_CFG.lateMin), restockDays: clamp(c.restockDays, 1, 60, DEFAULT_CFG.restockDays) };
  try { localStorage.setItem(CFG_KEY, JSON.stringify(clean)); } catch { /* pas gardé */ }
  return clean;
}

export function productRoutine(products: Product[], moves: StockMove[], today: string, cfg: RoutineCfg = readCfg()): RoutineRow[] {
  const qty = quantities(products, moves);
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10);
  const days = new Map<string, Map<string, number>>(); // produit → jour → quantité vendue
  const firstSeen = new Map<string, string>();
  for (const m of moves) {
    if (!firstSeen.has(m.product_id) || m.date < firstSeen.get(m.product_id)!) firstSeen.set(m.product_id, m.date);
    if (m.type !== 'out' || m.date < from || m.date > today) continue;
    const n = parseSaleNote(m.note);
    if (!n || n.kind !== 'sale') continue;
    const d = days.get(m.product_id) || new Map<string, number>();
    d.set(m.date, (d.get(m.date) || 0) + (Number(m.qty) || 0));
    days.set(m.product_id, d);
  }
  return products.map(p => {
    const d = days.get(p.id);
    const list = d ? [...d.keys()].sort() : [];
    const last = list.length ? list[list.length - 1] : null;
    const since = last ? daysBetween(last, today) : null;
    const gaps = list.slice(1).map((x, i) => daysBetween(list[i], x)).filter(g => g > 0);
    const rhythm = gaps.length ? Math.max(1, Math.round(median(gaps))) : null;
    const q = qty.get(p.id) || 0;
    const born = firstSeen.get(p.id) || (p.created_at ? p.created_at.slice(0, 10) : today); // l'âge compte depuis le premier mouvement de stock
    const age = daysBetween(born, today);
    let cls: RoutineClass;
    if (age < NEW_DAYS && list.length < 2) cls = 'new';
    else if (rhythm === null) cls = since !== null || list.length ? 'watch' : (age > WATCH_MONTHS_DAYS && q > 0 ? 'late' : 'watch');
    else if ((since as number) > Math.max(cfg.lateMin, cfg.lateFactor * rhythm)) cls = 'late';
    else if (rhythm > 30) cls = 'rare';
    else if (rhythm <= 7) cls = 'star';
    else cls = 'regular';
    if (cls === 'watch' && list.length === 1 && (since as number) > WATCH_MONTHS_DAYS && q > 0) cls = 'late';
    // jours de stock au rythme des 30 derniers jours
    let sold30 = 0;
    if (d) for (const [day, n] of d) if (daysBetween(day, today) <= 30) sold30 += n;
    const stockDays = sold30 > 0 ? Math.round((Math.max(0, q) / (sold30 / 30)) * 10) / 10 : null;
    const goodSeller = cls === 'star' || cls === 'regular';
    const restock = goodSeller && (q <= 0 || (stockDays !== null && stockDays < cfg.restockDays));
    return { product: p, cls, qty: q, salesDays: list.length, rhythm, last, since, restock, stockDays };
  });
}

// Produits dont l'admin a dit « ne plus alerter » (saisonnier, vente rare voulue). Gardé sur l'appareil : pas de serveur.
const MUTE_KEY = 'df_routine_mute';
export function readMuted(): Set<string> { try { const v = JSON.parse(localStorage.getItem(MUTE_KEY) || '[]'); return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []); } catch { return new Set(); } }
export function toggleMuted(id: string): Set<string> {
  const s = readMuted(); if (s.has(id)) s.delete(id); else s.add(id);
  try { localStorage.setItem(MUTE_KEY, JSON.stringify([...s])); } catch { /* pas gardé */ }
  return s;
}
