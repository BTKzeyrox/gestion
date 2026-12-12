// Lit la grille de zones d'un stockage (route pos-plan). Une copie est gardée sur l'appareil : sans réseau, la dernière grille connue sert encore (les produits restent dans leurs zones). Jamais de copie = la grille de départ (« Accueil » seule), donc rien ne change à l'écran.
// Utilisé par : views/admin/StockTab.tsx, components/pos/PosSellerAddProduct.tsx et views/PosSellerPage.tsx. Contrôlé par : npm run check:zone-plan.
import { useEffect, useState } from 'react';
import { db } from '../db/store';
import { cleanGrid, defaultGrid, type ZoneGrid } from './zonePlan';

const KEY = (storageId: string): string => `df-zone-grid:${storageId}`;
export function readZoneCache(storageId: string): ZoneGrid {
  try { const raw = localStorage.getItem(KEY(storageId)); return raw ? cleanGrid(JSON.parse(raw)) : defaultGrid(); } catch { return defaultGrid(); }
}
export const ZONE_EVENT = 'df-zone-grid';
/** Garde la grille sur l'appareil ET prévient les écrans ouverts (la page de vente voit tout de suite les zones créées dans les Réglages). */
export function writeZoneCache(storageId: string, grid: ZoneGrid): void {
  try { localStorage.setItem(KEY(storageId), JSON.stringify(grid)); } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent(ZONE_EVENT, { detail: storageId })); } catch { /* ignore */ }
}

export function useZoneGrid(storageId: string | null | undefined): ZoneGrid {
  const [grid, setGrid] = useState<ZoneGrid>(() => (storageId ? readZoneCache(storageId) : defaultGrid()));
  useEffect(() => {
    let live = true;
    setGrid(storageId ? readZoneCache(storageId) : defaultGrid());
    if (!storageId) return;
    void db.posSellerZones(storageId).then(r => { if (live && r.ok) { setGrid(r.grid); writeZoneCache(storageId, r.grid); } }).catch(() => {});
    const onChange = (e: Event) => { if ((e as CustomEvent).detail === storageId) setGrid(readZoneCache(storageId)); };
    window.addEventListener(ZONE_EVENT, onChange);
    return () => { live = false; window.removeEventListener(ZONE_EVENT, onChange); };
  }, [storageId]);
  return grid;
}
