// Plan du stock du vendeur : garde le plan du stockage choisi, l'écrit sur l'appareil à chaque changement (par stockPlanDevice, seule porte vers le stockage local).
// Utilisé par : views/PosSellerPage.tsx. Règles : utils/stockPlan.ts. Contrôlé par : npm run check:stock-plan.
import { useCallback, useRef, useState } from 'react';
import { emptyPlan, type Plan } from './stockPlan';
import { loadPlans, savePlans } from './stockPlanDevice';

/** [plan du stockage, changer le plan]. `spaceId` vide = pas encore de stockage : plan vide, rien n'est écrit. */
export function useStockPlan(spaceId: string): [Plan, (next: Plan) => void] {
  const [all, setAll] = useState<Record<string, Plan>>(() => loadPlans());
  const ref = useRef(all);
  ref.current = all;
  const set = useCallback((next: Plan) => {
    if (!spaceId) return;
    const merged = { ...ref.current, [spaceId]: next };
    ref.current = merged;
    setAll(merged);
    savePlans(merged);
  }, [spaceId]);
  return [all[spaceId] ?? emptyPlan(), set];
}
