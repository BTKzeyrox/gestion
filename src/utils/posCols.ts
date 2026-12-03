// Nombre de colonnes de la grille de la Caisse (C10, étape P2) : règles pures, sans écran ni réseau.
// Utilisé par : components/pos/PosColsPicker.tsx (le choix), views/admin/PosPage.tsx (la grille). Contrôlé par : npm run check:pos-cols. Plan : TODO_CAISSE.md (C10).
//
// « Auto » = la grille d'avant (2 colonnes sur téléphone, 3 dès 640 px, 4 dès 1280 px). Un nombre (2 à 6) = exactement ce nombre de colonnes, sur tous les écrans.
// Le choix est gardé SUR L'APPAREIL (localStorage) : un téléphone et un grand écran n'ont pas besoin du même réglage. Aucun serveur.

export const POS_COLS_CHOICES = ['auto', 2, 3, 4, 5, 6] as const;
export type PosCols = (typeof POS_COLS_CHOICES)[number];
export const POS_COLS_STORAGE = 'df_pos_cols';

// Les noms de classes sont écrits EN ENTIER (pas assemblés) pour que Tailwind les trouve et les fabrique.
const GRID: Record<string, string> = {
  auto: 'grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2',
  '2': 'grid grid-cols-2 gap-2',
  '3': 'grid grid-cols-3 gap-2',
  '4': 'grid grid-cols-4 gap-2',
  '5': 'grid grid-cols-5 gap-2',
  '6': 'grid grid-cols-6 gap-2',
};

/** Valeur lue (stockage, ou n'importe quoi) → un choix valide. Tout le reste = « auto ». Accepte 4 ou "4". */
export function cleanPosCols(raw: unknown): PosCols {
  if (raw === 'auto') return 'auto';
  const n = typeof raw === 'string' && /^\d$/.test(raw) ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  return (POS_COLS_CHOICES as readonly (string | number)[]).includes(n) && n !== 0 ? (n as PosCols) : 'auto';
}

export const gridClass = (cols: PosCols): string => GRID[String(cleanPosCols(cols))];

export function readPosCols(storage: Pick<Storage, 'getItem'> | null | undefined): PosCols {
  try { return cleanPosCols(storage?.getItem(POS_COLS_STORAGE)); } catch { return 'auto'; }
}
export function writePosCols(storage: Pick<Storage, 'setItem'> | null | undefined, cols: PosCols): void {
  try { storage?.setItem(POS_COLS_STORAGE, String(cleanPosCols(cols))); } catch { /* stockage indisponible : le réglage marche quand même jusqu'au rechargement */ }
}
