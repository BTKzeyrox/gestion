// Changer de compte (admin) : règles pures, sans écran ni réseau. Un admin passe d'un clic sur le compte d'un vendeur, opérateur, chef d'équipe ou comptable, sans se déconnecter ni taper de mot de passe, puis revient à son compte.
// Le serveur (bloc SWITCH de df-api) a la même copie de `switchRefusal` ; `npm run check:switch-account` compare les deux. Plan : TODO_AMELIORATIONS.md (« Changer de compte »).
import type { User } from '../types';

export const SWITCH_TTL_MS = 12 * 3600 * 1000; // un compte emprunté se ferme tout seul au bout de 12 h (retour automatique au compte admin)

/** Pourquoi un admin ne peut pas passer sur ce compte (null = il peut). Copie exacte de `switchRefusal` du serveur. */
export function switchRefusal(target: any, me: any): { status: number; code: string; error: string } | null {
  if (!me || me.role !== 'admin') return { status: 403, code: 'forbidden', error: "Réservé à l'administrateur." };
  if (!target || typeof target.id !== 'string') return { status: 404, code: 'not_found', error: 'Compte introuvable.' };
  if (target.id === me.id) return { status: 400, code: 'same', error: "C'est déjà ton compte." };
  if (target.role === 'admin') return { status: 403, code: 'admin', error: "Pas de passage sur le compte d'un autre administrateur." };
  if (target.status === 'blocked') return { status: 403, code: 'blocked', error: 'Ce compte est bloqué.' };
  if (target.entry_only === true) return { status: 403, code: 'entry_only', error: 'Ce compte est suivi par saisie : il ne se connecte pas.' };
  return null;
}

/** Les comptes proposés dans « Changer de compte » : ceux sur lesquels le serveur accepte le passage, triés par rôle puis par nom. */
export function switchableUsers(users: User[], me: User | null): User[] {
  if (!me) return [];
  const rank = (r: string): number => ({ seller: 0, employee: 1, team_lead: 2, accountant: 3 } as Record<string, number>)[r] ?? 9;
  return users.filter(u => !switchRefusal(u, me)).sort((a, b) => rank(a.role) - rank(b.role) || (a.name || a.username).localeCompare(b.name || b.username));
}

/** Texte clair pour une réponse du serveur refusant le passage. */
export function switchErrorText(code: string | undefined, status: number, fallback: string | undefined, t: (fr: string, en: string) => string): string {
  if (status === 0) return t('Pas de réseau : le passage sur un autre compte demande le serveur.', 'No network: switching account needs the server.');
  if (code === 'nested') return t('Reviens d\'abord à ton compte administrateur.', 'Go back to your admin account first.');
  if (code === 'blocked') return t('Ce compte est bloqué.', 'This account is blocked.');
  if (code === 'entry_only') return t('Ce compte est suivi par saisie : il ne se connecte pas.', 'This account is tracked by entry: it does not sign in.');
  if (code === 'admin') return t('Pas de passage sur le compte d\'un autre administrateur.', 'No switching to another administrator\'s account.');
  if (code === 'not_found') return t('Compte introuvable.', 'Account not found.');
  if (status === 401) return t('Session expirée. Reconnecte-toi.', 'Session expired. Sign in again.');
  return fallback || t('Le passage sur ce compte a échoué.', 'Switching to this account failed.');
}
