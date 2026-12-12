// Vrai sur un TÉLÉPHONE (écran étroit, ou paysage très bas avec le doigt) ; faux sur tablette et ordinateur.
// Sert à : sur téléphone, pas de clavier chiffres à l'écran (l'écran est trop petit) : on utilise le clavier chiffres du téléphone. Sur tablette et ordinateur, rien ne change.
// Utilisé par : components/pos/PosPaySheet.tsx, components/pos/PosHoldQuantity.tsx. Contrôlé par : npm run check:gestion-app.
export const isPhone = (): boolean => {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 500px)').matches; } catch { return false; }
};
