// Zone VISIBLE de l'écran (au-dessus du clavier sur téléphone) : sa hauteur et son décalage du haut. Sert aux fenêtres de saisie (ex. « Nouveau produit » de la Caisse) pour s'afficher en haut,
// dans l'espace que le clavier n'atteint pas, au lieu de se coller en bas derrière le clavier. Sans `visualViewport` (vieux navigateur) ou valeurs fausses : tout l'écran.
// Utilisé par : components/pos/PosSellerAddProduct.tsx. Contrôlé par : npm run check:pos-seller.
import { useEffect, useState } from 'react';

export interface ViewBox { top: number; height: number }
export const viewportBox = (vv: { height: number; offsetTop: number } | null | undefined, fallbackHeight: number): ViewBox =>
  vv && Number.isFinite(vv.height) && vv.height >= 120
    ? { top: Math.max(0, Math.round(Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0)), height: Math.round(vv.height) }
    : { top: 0, height: Math.max(0, Math.round(fallbackHeight)) };

const readBox = (): ViewBox => viewportBox(typeof window !== 'undefined' ? window.visualViewport : null, typeof window !== 'undefined' ? window.innerHeight : 0);

export function useVisualViewportBox(): ViewBox {
  const [box, setBox] = useState<ViewBox>(readBox);
  useEffect(() => {
    const on = () => setBox(prev => { const n = readBox(); return n.top === prev.top && n.height === prev.height ? prev : n; });
    const vv = window.visualViewport;
    vv?.addEventListener('resize', on); vv?.addEventListener('scroll', on); window.addEventListener('resize', on);
    on();
    return () => { vv?.removeEventListener('resize', on); vv?.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
  }, []);
  return box;
}
