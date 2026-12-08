// Vrai sur un ordinateur avec souris (curseur précis), faux sur tablette et téléphone (doigt).
// Sert à ne PAS ouvrir le clavier tout seul sur tablette : sur ordinateur le curseur se place seul, au doigt on touche le champ quand on veut taper.
// Utilisé par : components/pos/PosPaySheet.tsx, components/pos/PosSellerAddProduct.tsx. Contrôlé par : npm run check:pos-seller.
export const finePointer = (): boolean => {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: fine)').matches; } catch { return false; }
};
