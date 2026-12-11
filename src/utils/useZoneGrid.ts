// Lit la grille de zones d'un stockage (route pos-plan) pour les formulaires de produit. Hors ligne ou en erreur : la grille de départ (« Accueil » seule), donc le choix de zone reste caché et rien n'est changé.
// Utilisé par : views/admin/StockTab.tsx et components/pos/PosSellerAddProduct.tsx. Contrôlé par : npm run check:zone-plan.
import { useEffect, useState } from 'react';
import { db } from '../db/store';
import { defaultGrid, type ZoneGrid } from './zonePlan';

export function useZoneGrid(storageId: string | null | undefined): ZoneGrid {
  const [grid, setGrid] = useState<ZoneGrid>(defaultGrid);
  useEffect(() => {
    let live = true;
    setGrid(defaultGrid());
    if (!storageId) return;
    void db.posSellerZones(storageId).then(r => { if (live && r.ok) setGrid(r.grid); }).catch(() => {});
    return () => { live = false; };
  }, [storageId]);
  return grid;
}
