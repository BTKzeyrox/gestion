// Rôles (M7.1) : règles pures, sans écran ni serveur. Le serveur (bloc ROLES de df-api) a la même copie ; `npm run check:roles` compare les deux.
// admin = responsable (tout). accountant = Comptable : factures et argent, pas de comptes ni de réglages ni de paie.
// team_lead = Chef d'équipe : valide les missions de SON équipe, sans paie ni réglages ni argent. employee = opérateur.
// seller = Vendeur (Caisse, C10) : une seule page (la Caisse du vendeur), en plein écran ; le serveur ne lui répond QUE sur ses routes de vente (SELLER_ROUTES), jamais sur le reste.
export const ROLES = ['admin', 'accountant', 'team_lead', 'employee', 'seller', 'cashier', 'superadmin'] as const;
export type Role = typeof ROLES[number];
/** Rôles qu'un admin peut donner en créant un compte (jamais « admin » : un seul responsable). */
export const CREATABLE_ROLES = ['employee', 'accountant', 'team_lead', 'seller', 'cashier'] as const;

/** Collections d'argent et de stock : lues et écrites par l'admin et le Comptable seulement. */
export const MONEY_COLS = ['cash', 'products', 'stock', 'clients', 'suppliers', 'purchases', 'invoices', 'quotes', 'entries'];
/** Collections jamais envoyées à un non-admin : journal de sécurité + argent. */
export const READ_ADMIN_COLS = ['securityLogs', ...MONEY_COLS];

export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);
export const isCreatableRole = (v: unknown): boolean => typeof v === 'string' && (CREATABLE_ROLES as readonly string[]).includes(v);
/** Rôle inconnu = opérateur (le moins de droits). */
export const roleOf = (v: unknown): Role => (isRole(v) ? v : 'employee');
/** Admin ou Comptable : voit et gère l'argent. */
export const isMoneyRole = (role: unknown): boolean => role === 'admin' || role === 'accountant';
/** Opérateur : seul rôle soumis aux vacations, à la présence, à la maintenance et à la paie. */
export const isOperator = (role: unknown): boolean => roleOf(role) === 'employee';
/** Le Vendeur ne reçoit AUCUNE collection par la synchro (le serveur ne lui envoie que sa propre fiche) ; les autres rôles comme avant. */
/** Gestionnaire de Caisse (« cashier ») : sa fiche et les réglages ; produits, stock, caisse et clients lui viennent par `posCanManage` côté serveur. */
export const CASHIER_COLS: string[] = ['users', 'settings'];
export const canReadCol = (role: unknown, col: string): boolean => role === 'admin' || (role === 'cashier' ? CASHIER_COLS.includes(col) : role !== 'seller' && (isMoneyRole(role) ? MONEY_COLS.includes(col) || !READ_ADMIN_COLS.includes(col) : !READ_ADMIN_COLS.includes(col)));
export const canWriteMoneyCol = (role: unknown, col: string): boolean => !MONEY_COLS.includes(col) || isMoneyRole(role);
/** Prix client et objectifs d'argent : admin et Comptable. */
export const seesClientPrice = (role: unknown): boolean => isMoneyRole(role);
/** Routes (hors collections) réservées à l'admin et au Comptable. */
export const MONEY_ROUTES = ['invoice-issue', 'invoice-cancel', 'invoice-pay', 'invoice-void-payment', 'accounting-sync', 'accounting-post'];
/** Routes du Vendeur : lire sa fiche (`state`), les produits et ses ventes de la Caisse, vendre, rendre ou échanger, lire et modifier le plan de zones (`pos-plan`, `pos-plan-save`), déplacer et numéroter les produits dans les zones (`pos-zone-assign`) (`pos-return`, `pos-exchange` : le serveur les refuse tant que le réglage « Retours par le vendeur » est éteint, et limite à SES ventes, raison, plafond, durée), se déconnecter. RIEN d'autre : le serveur refuse (403) tout le reste à ce rôle. */
export const SELLER_ROUTES = ['state', 'pos-products', 'pos-sales', 'pos-sale', 'pos-plan', 'pos-plan-save', 'pos-zone-assign', 'pos-return', 'pos-exchange', 'pos-space-request', 'pos-product-add', 'pos-upload', 'logout'];
export const CASHIER_ROUTES = [...SELLER_ROUTES, 'sync', 'prefs', 'prefs-set', 'set-password', 'pos-space-decision'];
export const SUPER_ID = 'u-superadmin'; // Maître de contrôle : UN seul compte, créé à la main dans la base, jamais depuis le site
export const isSuperUser = (u: { id?: string; role?: string } | null | undefined): boolean => !!u && u.role === 'superadmin' && u.id === SUPER_ID;
export const SUPER_ROUTES = ['state', 'logout', 'set-password', 'super-accounts', 'super-account-save', 'super-password', 'super-backups', 'super-backup-get', 'super-backup-now', 'super-errors', 'super-error-update', 'super-audit', 'super-health', 'super-access', 'super-access-save']; // routes réservées au Maître de contrôle (les autres comptes : 404)
export const canRoute = (role: unknown, action: string): boolean => (role === 'superadmin' ? true : role === 'seller' ? SELLER_ROUTES.includes(action) : role === 'cashier' ? CASHIER_ROUTES.includes(action) : !MONEY_ROUTES.includes(action) || isMoneyRole(role));
/** Nom d'équipe : texte court, sans retour à la ligne ; vide = pas d'équipe. */
export const cleanTeam = (v: unknown): string => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
/** Même équipe : les deux ont une équipe et c'est la même (sans tenir compte des majuscules). Sans équipe, jamais. */
export const sameTeam = (a: any, b: any): boolean => { const x = cleanTeam(a && a.team).toLowerCase(), y = cleanTeam(b && b.team).toLowerCase(); return !!x && x === y; };
/** Qui peut valider ou refuser la session d'un opérateur : l'admin, ou le Chef d'équipe de la même équipe (jamais sa propre session ni celle d'un non-opérateur). */
export const canDecidePost = (me: any, owner: any): boolean => !!me && !!owner && (me.role === 'admin' || (me.role === 'team_lead' && isOperator(owner.role) && owner.id !== me.id && sameTeam(me, owner)));
/** Pages du Comptable (identifiants de vue du site). Jamais : paie, comptes, présence, réglages du site, statistiques (elles montrent la paie : sa « Trésorerie » montre l'argent sans salaires). */
export const ACCOUNTANT_VIEWS = ['feed', 'invoices', 'accounting', 'treasury', 'clients', 'purchasing', 'chat', 'notifications', 'settings'] as const;
/** Pages du Chef d'équipe : Actualités, Validations de son équipe, Messages, réglages personnels. Jamais l'argent, la paie ni les comptes. */
export const TEAM_LEAD_VIEWS = ['feed', 'validations', 'worksheet', 'chat', 'notifications', 'settings'] as const; // « worksheet » = Feuille du jour (M26.5b), caché tant que WORK_SETTINGS_LIVE est faux
/** Page du Vendeur : la Caisse, rien d'autre. */
export const SELLER_VIEWS = ['pos'] as const;
/** Le Comptable, le Chef d'équipe et le Vendeur ne peuvent ouvrir que leurs pages ; les autres rôles ne sont pas limités ici (le serveur reste juge). */
export const viewAllowedFor = (role: unknown, view: string): boolean => role === 'seller' ? (SELLER_VIEWS as readonly string[]).includes(view) : role === 'accountant' ? (ACCOUNTANT_VIEWS as readonly string[]).includes(view) : role === 'team_lead' ? (TEAM_LEAD_VIEWS as readonly string[]).includes(view) : true;
/** « Voir comme » du responsable : l'écran d'un type de compte (affichage seulement). */
export type ViewAs = Role;
export const ROLE_NAMES: Record<Role, [string, string]> = {
  admin: ['Responsable', 'Manager'], accountant: ['Comptable', 'Accountant'], team_lead: ["Chef d'équipe", 'Team lead'], employee: ['Opérateur', 'Operator'], seller: ['Vendeur', 'Seller'], cashier: ['Gestionnaire de Caisse', 'Register manager'], superadmin: ['Maître de contrôle', 'Control master'],
};
