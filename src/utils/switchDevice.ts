// Changer de compte (admin) : garde SUR L'APPAREIL la connexion de l'admin pendant qu'il est sur un autre compte, pour y revenir d'un clic. L'unique porte vers ce stockage (comme utils/posSellerDevice.ts).
// Même confiance que la connexion normale (le jeton de l'admin est déjà gardé par l'appareil). Effacé à la déconnexion. Contrôlé par : npm run check:switch-account.
const KEY = 'df_switch_return_v1';
export interface ReturnSlot { token: string; adminId: string; adminName: string; adminUser: unknown; asName: string; asRole: string; until: number } // adminUser : la fiche de l'admin, pour revenir sans écran de connexion entre-temps
const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export function saveReturn(slot: ReturnSlot): boolean { try { const s = store(); if (!s) return false; s.setItem(KEY, JSON.stringify(slot)); return true; } catch { return false; } }
export function loadReturn(): ReturnSlot | null {
  try {
    const raw = store()?.getItem(KEY); const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object' || typeof v.token !== 'string' || !v.token || typeof v.adminId !== 'string' || !v.adminId) return null;
    return { token: v.token, adminId: v.adminId, adminName: String(v.adminName ?? ''), adminUser: v.adminUser && typeof v.adminUser === 'object' ? v.adminUser : null, asName: String(v.asName ?? ''), asRole: String(v.asRole ?? ''), until: Number.isFinite(v.until) ? Number(v.until) : 0 };
  } catch { return null; }
}
export function clearReturn(): void { try { store()?.removeItem(KEY); } catch { /* ignore */ } }
