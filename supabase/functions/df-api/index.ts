import { createClient } from "npm:@supabase/supabase-js@2";
import { randomBytes, scryptSync, timingSafeEqual, createHmac, createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { TOTP, canUseTotp, secretFromBytes, verifyTotp, otpauthUri, backupCodeFromBytes, cleanBackupCode, backupHash } from "./totp.ts"; // règles de la double étape (copie de src/utils/totp.ts)
import { SITE } from "./site-config.ts"; // comptes du site (généré depuis site.config.json : npm run config:sync)
import { ACCT } from "./accounting.ts"; // comptabilité : règles pures (copie de src/utils/accounting*.ts, voir accounting.ts)

const T = {
  users: "df_users",
  clients: "df_clients", // avant les missions et les sessions : une fiche créée dans le même envoi existe déjà quand on vérifie le lien
  suppliers: "df_suppliers", // avant les dépenses, le stock et les bons de commande : le fournisseur existe déjà quand on vérifie le lien
  posts: "df_posts",
  contracts: "df_contracts",
  securityLogs: "df_security_logs",
  advances: "df_advances",
  messages: "df_messages",
  groups: "df_groups",
  settings: "df_settings",
  news: "df_news",
  cash: "df_cash",
  products: "df_products",
  stock: "df_stock_moves",
  purchases: "df_purchase_orders", // après les produits et les fournisseurs : un bon ne se crée que si tout ce qu'il cite existe
  invoices: "df_invoices", // factures et avoirs (les compteurs de numéros ne sont JAMAIS une collection : uniquement des fonctions SQL)
  reviews: "df_reviews", // fiches d'évaluation (M5.4) : le salarié ne reçoit que SES fiches partagées, sans « points à améliorer »
  sheets: "df_sheets", // « Mes tableaux » (M12.4) : l'opérateur écrit et lit les siens, l'admin lit tous (lecture seule)
  leaves: "df_leaves", // demandes de congé (M5.2) : le salarié ne voit que les siennes, l'admin voit tout
  shifts: "df_shifts", // planning des équipes (M15.2) : le responsable écrit, le salarié ne voit que SON planning
  entries: "df_entries", // écritures comptables (M14.3) : JAMAIS écrites par la synchro, seulement par les routes accounting-* ; lecture responsable et Comptable
  quotes: "df_quotes", // devis (module 2, M2.9) : après les clients et les factures (un devis cite un client et, une fois facturé, une facture)
} as const;
type Col = keyof typeof T;
const COLS = Object.keys(T) as Col[];

// ===== BEGIN ROLES (rôles : admin, Comptable, Chef d'équipe, opérateur, Vendeur ; ce bloc est contrôlé par scripts/check-roles.ts) =====
const ROLES = ["admin", "accountant", "team_lead", "employee", "seller", "cashier", "superadmin"];
const CREATABLE_ROLES = ["employee", "accountant", "team_lead", "seller", "cashier"];
const MONEY_COLS: string[] = ["cash", "products", "stock", "clients", "suppliers", "purchases", "invoices", "quotes", "entries"];
const READ_ADMIN_COLS: string[] = ["securityLogs", ...MONEY_COLS];
const isRole = (v: unknown): boolean => typeof v === "string" && ROLES.includes(v);
const isCreatableRole = (v: unknown): boolean => typeof v === "string" && CREATABLE_ROLES.includes(v);
const roleOf = (v: unknown): string => (isRole(v) ? (v as string) : "employee");
const isMoneyRole = (role: unknown): boolean => role === "admin" || role === "accountant";
const isOperator = (role: unknown): boolean => roleOf(role) === "employee";
const CASHIER_COLS: string[] = ["users", "settings"]; // Gestionnaire de Caisse (rôle « cashier ») : sa fiche et les réglages ; produits, stock, caisse et clients lui viennent par `posCanManage` (POS_COLS)
const canReadCol = (role: unknown, col: string): boolean => role === "admin" || (role === "cashier" ? CASHIER_COLS.includes(col) : role !== "seller" && (isMoneyRole(role) ? MONEY_COLS.includes(col) || !READ_ADMIN_COLS.includes(col) : !READ_ADMIN_COLS.includes(col)));
const canWriteMoneyCol = (role: unknown, col: string): boolean => !MONEY_COLS.includes(col) || isMoneyRole(role);
const seesClientPrice = (role: unknown): boolean => isMoneyRole(role);
// Gestionnaire de Caisse : le responsable, ou un chef d'équipe que le responsable a autorisé (`can_manage_pos` sur sa fiche). COPIE EXACTE de `canManagePos` (src/utils/gestionMode.ts). Il reçoit seulement ces 4 collections : jamais fournisseurs, achats, factures, devis, écritures ni journal de sécurité.
const POS_COLS: string[] = ["products", "stock", "cash", "clients"];
const posCanManage = (me: any): boolean => !!me && me.entry_only !== true && (me.role === "admin" || me.role === "cashier" || (me.role === "team_lead" && me.can_manage_pos === true));
const canMoneyCol = (me: any, col: string): boolean => (!!me && isMoneyRole(me.role) && MONEY_COLS.includes(col)) || (posCanManage(me) && POS_COLS.includes(col));
const MONEY_ROUTES = ["invoice-issue", "invoice-cancel", "invoice-pay", "invoice-void-payment", "accounting-sync", "accounting-post"];
const SELLER_ROUTES = ["state", "pos-products", "pos-sales", "pos-sale", "pos-plan", "pos-plan-save", "pos-zone-assign", "pos-return", "pos-exchange", "pos-space-request", "pos-product-add", "pos-upload", "logout"];
const CASHIER_ROUTES = [...SELLER_ROUTES, "sync", "prefs", "prefs-set", "set-password", "pos-space-decision"]; // Gestionnaire de Caisse : la Caisse et sa gestion, jamais le reste du site
const SUPER_ID = "u-superadmin"; // Maître de contrôle : UN seul compte, créé à la main dans la base, jamais depuis le site
const isSuperUser = (u: any): boolean => !!u && u.role === "superadmin" && u.id === SUPER_ID;
const SUPER_ROUTES = ["state", "logout", "set-password", "super-accounts", "super-account-save", "super-password", "super-backups", "super-backup-get", "super-backup-now", "super-errors", "super-error-update", "super-audit", "super-health", "super-access", "super-access-save"]; // routes réservées au Maître de contrôle (les autres comptes : 404). Lui-même agit comme un responsable partout ailleurs
const canRoute = (role: unknown, action: string): boolean => (role === "superadmin" ? true : role === "seller" ? SELLER_ROUTES.includes(action) : role === "cashier" ? CASHIER_ROUTES.includes(action) : !MONEY_ROUTES.includes(action) || isMoneyRole(role));
const cleanTeam = (v: unknown): string => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
const sameTeam = (a: any, b: any): boolean => { const x = cleanTeam(a && a.team).toLowerCase(), y = cleanTeam(b && b.team).toLowerCase(); return !!x && x === y; };
const canDecidePost = (me: any, owner: any): boolean => !!me && !!owner && (me.role === "admin" || (me.role === "team_lead" && isOperator(owner.role) && owner.id !== me.id && sameTeam(me, owner)));
// ===== END ROLES =====

// ===== BEGIN DECIDE (décision sur une session : valider ou refuser ; ce bloc est contrôlé par scripts/check-team-lead.ts) =====
const decValidPrice = (n: unknown): boolean => typeof n === "number" && isFinite(n) && n >= 0;
const decNum = (v: unknown): number => { const n = Number(v); return isFinite(n) ? n : 0; };
// Paie d'une session validée (module 26, M26.4). Copie de src/utils/postPay.ts, comparée par scripts/check-payroll-modes.ts.
// Une mission NORMALE (sans work_type) est payée exactement comme avant (prix fixe par mission). Une LIGNE DE TRAVAIL est payée selon le mode : celui de l'employé, sinon celui de l'entreprise, sinon « par mission ».
const DEC_PAY_MODES = ["mission", "day", "hour", "piece", "commission", "fixed"];
const DEC_ABSENCE = ["sick", "leave", "none", "other"];
const decIsMode = (v: unknown): boolean => typeof v === "string" && DEC_PAY_MODES.includes(v);
const decRate = (v: unknown): number => (typeof v === "number" && isFinite(v) && v > 0 && v <= 1e8 ? v : 0);
const decUnits = (v: unknown, max: number): number => (typeof v === "number" && isFinite(v) && v > 0 && v <= max ? v : 0);
const decIsWorkLine = (post: any): boolean => !!post && typeof post === "object" && typeof post.work_type === "string" && post.work_type.length > 0;
function decPostPay(post: any, employee: any, settings: any): number {
  const missionPay = Math.max(0, Math.round(decNum(settings && settings.price_per_mission)));
  if (!decIsWorkLine(post)) return missionPay;
  const work = (settings && settings.company && settings.company.work) || {};
  const mode = decIsMode(employee && employee.pay_mode) ? employee.pay_mode : decIsMode(work.pay_default) ? work.pay_default : "mission";
  if (mode === "mission") return missionPay;
  if (mode === "fixed") return 0;
  const own = decRate(employee && employee.pay_rate_ar);
  const rate = own > 0 ? own : decRate(work["rate_" + mode + "_ar"]);
  let units = 0;
  if (mode === "day") { const p = post.presence; units = p === "present" || p === "late" ? 1 : p === "half" ? 0.5 : 0; }
  else if (mode === "hour") units = decUnits(post.hours, 24);
  else if (mode === "commission") units = decUnits(post.sales_ar, 1e9); // commission : le « tarif » est un pourcentage du montant vendu
  else { const q = decUnits(post.quantity, 1e5), r = Math.min(decUnits(post.rejected, 1e5), q); units = Math.max(0, q - r); }
  const amount = mode === "commission" ? Math.round(units * Math.min(rate, 100) / 100) : Math.round(units * rate);
  const base = isFinite(amount) && amount > 0 ? amount : 0;
  // M27.8 : absence payée (selon le motif) et retard retiré (selon le réglage), paie « par jour » ou « par heure » seulement.
  if (mode === "day" || mode === "hour") {
    if (post.presence === "absent" && DEC_ABSENCE.includes(post.absence_reason) && (work["absence_paid_" + post.absence_reason] === undefined ? post.absence_reason === "leave" : work["absence_paid_" + post.absence_reason] === true)) return rate > 0 ? Math.round(mode === "day" ? rate : rate * 8) : 0;
    const m = decUnits(post.late_minutes, 600);
    if (mode === "day" && post.presence === "late" && m > 0 && (work.late_rule === "per_minute" || work.late_rule === "per_15")) {
      const minutes = work.late_rule === "per_15" ? Math.ceil(m / 15) * 15 : m;
      return Math.max(0, base - Math.round((rate / 8) * (minutes / 60)));
    }
  }
  return base;
}
function decisionClientPrice(contract: any, settings: any): number {
  if (contract && decValidPrice(contract.client_price_ar)) return Math.round(contract.client_price_ar);
  const byType = (settings && settings.client_prices_by_type) || {};
  const t = contract && contract.post_type;
  if (t && decValidPrice(byType[t])) return Math.round(byType[t]);
  return settings && decValidPrice(settings.client_price_default_ar) ? Math.round(settings.client_price_default_ar) : 0;
}
function planPostDecision(post: any, contract: any, settings: any, employee: any, approve: boolean, reason: unknown, nowIso: string): any {
  if (!post || typeof post !== "object") return { ok: false, error: "missing" };
  if (post.status !== "pending_start" && post.status !== "pending_end") return { ok: false, error: "not_pending" };
  if (!approve) {
    const why = String(reason ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300);
    if (!why) return { ok: false, error: "reason" };
    return { ok: true, kind: "refused", post: { ...post, status: "rejected", rejection_reason: why, updated_at: nowIso } };
  }
  if (post.status === "pending_start") return { ok: true, kind: "start_ok", post: { ...post, status: "active", start_validated_at: nowIso, updated_at: nowIso } };
  const finalScore = decNum(post.final_score ?? post.current_score);
  const gained = Math.max(0, finalScore - decNum(post.initial_score));
  const pay = decPostPay(post, employee, settings);
  return {
    ok: true, kind: "end_ok", payAr: pay,
    post: { ...post, status: "completed", calculated_ar: pay, client_price_ar: decIsWorkLine(post) ? 0 : decisionClientPrice(contract, settings), end_validated_at: nowIso, updated_at: nowIso },
    contract: contract ? { ...contract, current_score: finalScore } : undefined,
    employee: employee ? { ...employee, total_score_boosted: decNum(employee.total_score_boosted) + gained, total_earnings_ar: decNum(employee.total_earnings_ar) + pay } : undefined,
  };
}
// Heures des étapes d'une mission (demande de BTK, 2026-11-01) : demande de début envoyée, début validé, fin envoyée, fin validée. Posées PAR LE SERVEUR au moment du changement d'état ;
// ce qu'envoie un navigateur est toujours ignoré (on garde seulement ce qui était déjà enregistré). Copie : src/utils/postDecision.ts (`stampPostTimes`).
const POST_STAMP_KEYS = ["start_sent_at", "start_validated_at", "end_sent_at", "end_validated_at"];
function stampPostTimes(existing: any, next: any, nowIso: string): any {
  if (!next || typeof next !== "object") return next;
  const out: any = { ...next };
  for (const k of POST_STAMP_KEYS) { delete out[k]; if (existing && typeof existing[k] === "string" && existing[k]) out[k] = existing[k]; }
  const was = existing ? existing.status : undefined;
  const now = next.status;
  if (now === "pending_start" && was !== "pending_start") out.start_sent_at = nowIso;
  if (now === "active" && was === "pending_start") out.start_validated_at = nowIso;
  if (now === "pending_end" && was !== "pending_end") out.end_sent_at = nowIso;
  if (now === "completed" && was === "pending_end") out.end_validated_at = nowIso;
  return out;
}
// ===== END DECIDE =====
// ===== BEGIN CUSTOMWORK (types de travail créés à la main, module 26 M26.6b : copie de src/utils/customWorkTypes.ts, contrôlée par scripts/check-custom-work-types.ts) =====
const CW_MAX_TYPES = 12;
const cwMeasures = ["proof", "presence", "quantity", "tasks", "sales", "none"];
const cwPays = ["mission", "day", "hour", "piece", "commission", "fixed"];
const cwEntries = ["employee", "team_lead", "admin", "paper"];
const cwText = (v: unknown, max: number): string => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
/** Ce qui va ensemble : une quantité se paie à la pièce ; la présence au jour ou à l'heure ; des preuves ou des tâches à la mission ; un salaire fixe va avec tout. */
const cwCompatible = (measure: string, pay: string): boolean => pay === "fixed" ? true : pay === "piece" ? measure === "quantity" : pay === "commission" ? measure === "sales" : pay === "day" || pay === "hour" ? measure === "presence" : measure === "proof" || measure === "tasks";
/** Lien facultatif avec le stock (réglé par chaque entreprise, jamais imposé) : « in » = la production fait monter le stock d'un produit, « out » = le travail consomme un produit, « gap » = seulement un signal d'écart. Seulement pour un type mesuré par une quantité. Rien de valable = pas de lien. */
const cwStock = (s: any, measure: string): { ok: boolean; value?: any } => {
  if (s === undefined || s === null) return { ok: true };
  if (typeof s !== "object" || measure !== "quantity") return { ok: false };
  if (s.mode === "gap") return { ok: true, value: { mode: "gap" } };
  if (s.mode !== "in" && s.mode !== "out") return { ok: false };
  const pid = typeof s.product_id === "string" ? s.product_id.trim() : "";
  if (!/^prod-[a-z0-9]{3,30}$/.test(pid)) return { ok: false };
  const pu = Number(s.per_unit);
  if (!isFinite(pu) || pu <= 0 || pu > 1000000) return { ok: false };
  return { ok: true, value: { mode: s.mode, product_id: pid, per_unit: Math.round(pu * 1000) / 1000 } };
};
/** Un type de travail créé à la main : identifiant « c-… » (jamais celui d'un type du modèle), nom en français et en anglais, mesure, paie compatible, qui saisit, unité si on compte des pièces. */
function cwValidate(x: any): { ok: true; value: any } | { ok: false; error: string } {
  if (!x || typeof x !== "object") return { ok: false, error: "id" };
  const id = typeof x.id === "string" ? x.id.trim() : "";
  if (!/^c-[a-z0-9][a-z0-9-]{1,28}$/.test(id)) return { ok: false, error: "id" };
  const fr = cwText(x.name && x.name.fr, 60), en = cwText(x.name && x.name.en, 60);
  if (!fr || !en) return { ok: false, error: "name" };
  if (typeof x.measure !== "string" || !cwMeasures.includes(x.measure)) return { ok: false, error: "measure" };
  if (typeof x.pay !== "string" || !cwPays.includes(x.pay)) return { ok: false, error: "pay" };
  const entry = Array.isArray(x.entry) ? cwEntries.filter(e => x.entry.includes(e)) : [];
  if (entry.length === 0) return { ok: false, error: "entry" };
  if (!cwCompatible(x.measure, x.pay)) return { ok: false, error: "incompatible" };
  const needsUnit = x.measure === "quantity" || x.pay === "piece";
  const ufr = cwText(x.unit && x.unit.fr, 20), uen = cwText(x.unit && x.unit.en, 20);
  if (needsUnit && (!ufr || !uen)) return { ok: false, error: "unit" };
  const st = cwStock(x.stock, x.measure);
  if (!st.ok) return { ok: false, error: "stock" };
  return { ok: true, value: { id, name: { fr, en }, measure: x.measure, pay: x.pay, entry, ...(needsUnit ? { unit: { fr: ufr, en: uen } } : {}), ...(st.value ? { stock: st.value } : {}) } };
}
/** La liste enregistrée : seuls les types valides, sans doublon d'identifiant, 12 au plus. Jamais d'erreur : ce qui est faux est ignoré. */
function cleanCustomTypes(list: unknown): any[] {
  if (!Array.isArray(list)) return [];
  const out: any[] = [];
  for (const x of list) {
    const v = cwValidate(x);
    if (v.ok && !out.some(o => o.id === v.value.id)) out.push(v.value);
    if (out.length >= CW_MAX_TYPES) break;
  }
  return out;
}
// ===== END CUSTOMWORK =====
// ===== BEGIN ENTRYONLY (employé suivi par saisie seulement, module 26 M26.7 : copie de src/utils/entryOnly.ts, contrôlée par scripts/check-entry-only.ts) =====
/** Employé « suivi par saisie seulement » : sans compte, sans mot de passe, sans téléphone. Il ne se connecte jamais, n'est jamais « en ligne » ; le responsable ou le Chef d'équipe saisit son travail. */
const isEntryOnly = (u: any): boolean => !!u && u.entry_only === true;
/** Le dossier créé par le responsable : toujours un opérateur actif, jamais en ligne, un pseudo interne qui ne sert à rien (aucun mot de passe n'existe). Refus : nom de moins de 2 lettres. */
function entryOnlyRecord(user: any, nowMs: number): { ok: true; rec: any } | { ok: false; error: string } {
  const name = String((user && user.name) ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (name.length < 2) return { ok: false, error: "name" };
  const team = String((user && user.team) ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  const shift = user && user.shift === "night" ? "night" : "day";
  const id = "user-emp-" + nowMs;
  return { ok: true, rec: { id, username: "saisie-" + nowMs, name, phone: "", shift, role: "employee", team, status: "active", is_online: false, avatar_url: "", performance_badge: "Standard", entry_only: true, total_score_boosted: 0, total_earnings_ar: 0, pending_advance_ar: 0 } };
}
// ===== END ENTRYONLY =====
// Un jour est-il dans une période de paie déjà clôturée (ou payée) ? Copie de src/utils/payrollClosed.ts (`npm run check:work-closed` compare)
const dayInClosedPeriod = (periods: any[], date: string): boolean => (periods || []).some((r: any) => {
  const d = r && typeof r === 'object' ? (r.data ?? r) : null;
  return !!d && (d.status === 'closed' || d.status === 'paid') && String(d.period_start) <= String(date) && String(date) <= String(d.period_end);
});
// ===== BEGIN WORKENTRY (feuille du jour, module 26 M26.5a : copie de src/utils/workEntry.ts, contrôlée par scripts/check-work-entry.ts) =====
const wePay = decPostPay;
const WE_MAX_LINES = 100;
const WE_DAYS_BACK = 31;
const WE_EMP_MAX_LINES = 20; // l'employé qui envoie lui-même sa journée : 20 lignes au plus
const WE_EMP_DAYS_BACK = 1; // ... et seulement aujourd'hui ou hier
const WE_PRESENCE = ["present", "late", "half", "absent"];
const WE_ABSENCE = ["sick", "leave", "none", "other"];
const weIsoDate = (s: unknown): boolean => { if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + "T00:00:00Z"); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const weDayNo = (s: string): number => Math.round(new Date(s + "T00:00:00Z").getTime() / 86400000);
/** Aujourd'hui ou les 31 derniers jours ; jamais le futur, jamais un jour qui n'existe pas. */
const weDateOk = (date: unknown, today: string): boolean => weIsoDate(date) && weIsoDate(today) && weDayNo(date as string) <= weDayNo(today) && weDayNo(today) - weDayNo(date as string) <= WE_DAYS_BACK;
/** Nombre tapé à la main : « 12 500 », « 12,5 ». Texte, négatif, « 1e3 », infini, trop grand : null. Vide : undefined (pas de valeur). */
const weNum = (v: unknown, max: number): number | null | undefined => {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return undefined;
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") { const t = v.replace(/[\s  ]/g, "").replace(",", "."); if (!/^\d+(\.\d{1,2})?$/.test(t)) return null; n = Number(t); }
  else return null;
  if (!isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 100) / 100;
};
/** Qui peut saisir pour qui : le responsable pour tout opérateur ; le Chef d'équipe pour les opérateurs de SON équipe (jamais lui-même) ; l'employé pour LUI SEUL (et seulement si l'entreprise l'a permis : voir `planWorkEntries`) ; personne d'autre. */
const weCanEnterFor = (me: any, emp: any): boolean => !!me && !!emp && (isOperator(me.role) ? emp.id === me.id : isOperator(emp.role) && emp.id !== me.id && (me.role === "admin" || (me.role === "team_lead" && sameTeam(me, emp))));
const weSafe = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, "_");
/**
 * Une feuille du jour : { date, type_label?, lines: [{ employee_id, work_type, presence?, hours?, quantity?, rejected?, sales_ar?, late_minutes?, absence_reason? }] }.
 * Renvoie { ok:false, error } si la feuille entière est refusée, sinon { ok:true, saved, failed, users, validated } : chaque ligne est enregistrée ou refusée avec son numéro et sa raison.
 * Un employé, un jour, un type de travail = UNE seule ligne (identifiant fixe) ; une ligne refusée avant peut être ressaisie.
 * Saisie du responsable : validée tout de suite (montant calculé maintenant). Saisie du Chef d'équipe : en attente du responsable (personne ne valide sa propre saisie : voir `weSelfEntered`).
 */
function planWorkEntries(me: any, users: any[], existing: any[], sheet: any, settings: any, nowIso: string, today: string): any {
  // L'employé qui envoie sa propre journée : seulement si l'entreprise l'a permis (réglage « employee_entry », NON par défaut) ; sa ligne attend toujours une validation.
  const selfEntry = !!me && isOperator(me.role);
  if (!me || (me.role !== "admin" && me.role !== "team_lead" && !(selfEntry && settings && settings.company && settings.company.work && settings.company.work.employee_entry === true))) return { ok: false, error: "role" };
  if (!sheet || typeof sheet !== "object") return { ok: false, error: "bad" };
  if (!weDateOk(sheet.date, today)) return { ok: false, error: "date" };
  if (selfEntry && weDayNo(today) - weDayNo(sheet.date) > WE_EMP_DAYS_BACK) return { ok: false, error: "date" };
  const lines = sheet.lines;
  if (!Array.isArray(lines) || lines.length === 0) return { ok: false, error: "empty" };
  if (lines.length > (selfEntry ? WE_EMP_MAX_LINES : WE_MAX_LINES)) return { ok: false, error: "too_many" };
  const label = String(sheet.type_label ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const byId = new Map<string, any>();
  for (const u of users || []) if (u && typeof u.id === "string") byId.set(u.id, { ...u });
  const taken = new Set<string>();
  for (const p of existing || []) if (p && typeof p.id === "string" && p.status !== "rejected") taken.add(p.id);
  const admin = me.role === "admin";
  const saved: any[] = [];
  const failed: { line: number; error: string }[] = [];
  const touched = new Set<string>();
  lines.forEach((raw: any, i: number) => {
    const line = i + 1;
    const bad = (error: string) => { failed.push({ line, error }); };
    if (!raw || typeof raw !== "object") return bad("bad");
    const empId = typeof raw.employee_id === "string" ? raw.employee_id : "";
    const emp = byId.get(empId);
    if (!weCanEnterFor(me, emp)) return bad("employee");
    const type = typeof raw.work_type === "string" ? raw.work_type : "";
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(type)) return bad("type");
    let presence: string | undefined;
    if (raw.presence !== undefined && raw.presence !== null && raw.presence !== "") { if (typeof raw.presence !== "string" || !WE_PRESENCE.includes(raw.presence)) return bad("presence"); presence = raw.presence; }
    const hours = weNum(raw.hours, 24); if (hours === null) return bad("hours");
    const quantity = weNum(raw.quantity, 100000); if (quantity === null) return bad("quantity");
    const rejected = weNum(raw.rejected, 100000); if (rejected === null) return bad("rejected");
    const sales = weNum(raw.sales_ar, 1e9); if (sales === null || (sales !== undefined && sales !== Math.floor(sales))) return bad("sales_ar"); // montant vendu en Ar (commission), entier
    if ((rejected || 0) > (quantity || 0)) return bad("rejected");
    const lateMin = weNum(raw.late_minutes, 600); if (lateMin === null || (lateMin !== undefined && lateMin !== Math.floor(lateMin))) return bad("late_minutes");
    let reason: string | undefined;
    if (raw.absence_reason !== undefined && raw.absence_reason !== null && raw.absence_reason !== "") { if (typeof raw.absence_reason !== "string" || !WE_ABSENCE.includes(raw.absence_reason)) return bad("absence_reason"); reason = raw.absence_reason; }
    if (presence === undefined && !(hours && hours > 0) && !(quantity && quantity > 0) && !(sales && sales > 0)) return bad("empty");
    const id = "we-" + sheet.date + "-" + weSafe(empId) + "-" + type;
    if (id.length > 80) return bad("bad");
    if (taken.has(id)) return bad("duplicate");
    taken.add(id);
    const e = byId.get(empId);
    const post: any = {
      id, employee_id: empId, employee_name: String(e.name ?? ""), client_name: label || type, account_tag: "", target_score: 0, initial_score: 0, current_score: 0, remaining_score: 0,
      status: admin ? "completed" : "pending_end", shift_type: "day", date: sheet.date, start_time: "00:00:00", start_proof_url: "", calculated_ar: 0, client_price_ar: 0,
      work_type: type, entered_by: me.id, entered_by_name: String(me.name ?? ""), created_at: nowIso, updated_at: nowIso,
    };
    if (presence !== undefined) post.presence = presence;
    if (hours !== undefined) post.hours = hours;
    if (quantity !== undefined) post.quantity = quantity;
    if (sales !== undefined) post.sales_ar = sales;
    if (rejected !== undefined) post.rejected = rejected;
    if (presence === "late" && lateMin !== undefined && lateMin > 0) post.late_minutes = lateMin; // retard en minutes (retiré de la paie selon le réglage)
    if (presence === "absent" && reason !== undefined) post.absence_reason = reason; // motif (payé ou non selon le réglage)
    if (admin) {
      const pay = wePay(post, e, settings);
      post.calculated_ar = pay; post.start_validated_at = nowIso; post.end_validated_at = nowIso;
      e.total_earnings_ar = Math.round((Number(e.total_earnings_ar) || 0) + pay);
      touched.add(empId);
    }
    saved.push(post);
  });
  return { ok: true, saved, failed, users: [...touched].map(id => byId.get(id)), validated: admin };
}
/** Annuler une ligne de la feuille du jour (point faible T2) : le responsable ; le chef d'équipe seulement pour SA ligne encore en attente. La paie ajoutée à la validation est retirée ; la ligne disparaît et peut être saisie à nouveau. Période de paie déjà clôturée (`closed`) : refusé. */
function planWorkCancel(me: any, post: any, employee: any, closed: boolean): { ok: true; id: string; user: any } | { ok: false; error: "role" | "notline" | "closed" } {
  if (!me || (me.role !== "admin" && me.role !== "team_lead")) return { ok: false, error: "role" };
  if (!post || typeof post !== "object" || typeof post.id !== "string" || !post.id.startsWith("we-") || typeof post.work_type !== "string" || !post.work_type) return { ok: false, error: "notline" };
  if (post.status !== "completed" && post.status !== "pending_end") return { ok: false, error: "notline" };
  if (me.role === "team_lead" && (post.status !== "pending_end" || post.entered_by !== me.id)) return { ok: false, error: "role" }; // le chef : seulement SA ligne encore en attente
  if (closed) return { ok: false, error: "closed" };
  let user: any = null;
  if (post.status === "completed" && employee && typeof employee === "object") {
    const pay = Math.max(0, Math.round(Number(post.calculated_ar) || 0));
    user = { ...employee, total_earnings_ar: Math.max(0, Math.round((Number(employee.total_earnings_ar) || 0) - pay)) };
  }
  return { ok: true, id: post.id, user };
}
/** Personne ne valide sa propre saisie. */
const weSelfEntered = (me: any, post: any): boolean => !!me && !!post && typeof post.entered_by === "string" && post.entered_by === me.id;
// ===== END WORKENTRY =====
// ===== BEGIN NEWSACCESS (actualités : qui publie, modifie, voit ; copie de src/utils/newsAccess.ts, contrôlée par scripts/check-news-access.ts) =====
const NEWS_AUDIENCE_ROLES = ["employee", "team_lead", "accountant"];
const newsIsMode = (v: unknown): boolean => v === "off" || v === "review" || v === "direct";
const cleanNewsPolicy = (v: any): any => {
  if (!v || typeof v !== "object") return { employee: "review", team_lead: "review", accountant: "review", allow_edit: false, users: [], story: { all: false, roles: [], users: [] } }; // réglage jamais touché : comme avant (les trois rôles proposent, le responsable valide)
  const o = v;
  return { employee: newsIsMode(o.employee) ? o.employee : "off", team_lead: newsIsMode(o.team_lead) ? o.team_lead : "off", accountant: newsIsMode(o.accountant) ? o.accountant : "off", allow_edit: o.allow_edit === true, users: cleanAudienceUsers(o.users), story: cleanStoryWho(o.story) };
};
const cleanStoryWho = (v: any): any => {
  const o = v && typeof v === "object" ? v : {};
  return { all: o.all === true, roles: Array.isArray(o.roles) ? NEWS_AUDIENCE_ROLES.filter((r) => o.roles.includes(r)) : [], users: cleanAudienceUsers(o.users) };
};
const cleanAudience = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = NEWS_AUDIENCE_ROLES.filter((r) => v.includes(r));
  return out.length === 0 || out.length === NEWS_AUDIENCE_ROLES.length ? undefined : out;
};
const NEWS_AUDIENCE_USERS_MAX = 200;
const cleanAudienceUsers = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) { const id = typeof x === "string" ? x.trim() : ""; if (id && id.length <= 80 && !out.includes(id)) out.push(id); if (out.length >= NEWS_AUDIENCE_USERS_MAX) break; }
  return out;
};
const newsAudience = (post: any): { roles: string[]; users: string[]; open: boolean } => {
  const raw = post && Array.isArray(post.audience) ? NEWS_AUDIENCE_ROLES.filter((r) => post.audience.includes(r)) : [];
  const users = cleanAudienceUsers(post?.audience_users);
  const open = raw.length === NEWS_AUDIENCE_ROLES.length || (raw.length === 0 && users.length === 0);
  return { roles: open ? [] : raw, users: open ? [] : users, open };
};
const pickAudience = (roles: unknown, users: unknown): any => {
  const a = newsAudience({ audience: roles, audience_users: users });
  if (a.open) return {};
  return { ...(a.roles.length ? { audience: a.roles } : {}), ...(a.users.length ? { audience_users: a.users } : {}) };
};
const publishModeFor = (role: unknown, policy: unknown, userId?: unknown): string => {
  if (role === "admin") return "direct";
  if (role !== "employee" && role !== "team_lead" && role !== "accountant") return "off";
  const p = cleanNewsPolicy(policy);
  if (typeof userId === "string" && p.users.includes(userId)) return "direct";
  return p[role as string];
};
const canPostStory = (me: any, policy: unknown): boolean => {
  if (!me) return false;
  if (me.role === "admin") return true;
  if (me.role !== "employee" && me.role !== "team_lead" && me.role !== "accountant") return false;
  const w = cleanNewsPolicy(policy).story;
  return w.all || w.roles.includes(me.role) || (!!me.id && w.users.includes(me.id));
};
const canSeeNews = (post: any, me: any): boolean => {
  if (!post || !me) return false;
  if (me.role === "admin") return true;
  if (post.author_id && post.author_id === me.id) return true;
  if (post.status !== undefined && post.status !== "published") return false;
  const a = newsAudience(post);
  if (a.open) return true;
  return (!!me.id && a.users.includes(me.id)) || ((me.role === "employee" || me.role === "team_lead" || me.role === "accountant") && a.roles.includes(me.role));
};
const canEditNews = (post: any, me: any, policy: unknown): boolean => {
  if (!post || !me) return false;
  if (me.role === "admin") return true;
  if (post.author_id !== me.id) return false;
  if (post.status !== undefined && post.status !== "published") return false;
  return cleanNewsPolicy(policy).allow_edit && publishModeFor(me.role, policy, me.id) !== "off";
};
// ===== END NEWSACCESS =====

// ===== BEGIN LEADLIMIT (plafond du Chef d'équipe, M15.6 : copie exacte de src/utils/approvalLimit.ts ; ce bloc est contrôlé par scripts/check-approval-limit.ts) =====
const TEAM_LEAD_LIMIT_MAX = 1000000000;

/** Le plafond du réglage : un nombre entier d'Ar. 0, absent ou valeur fausse = pas de plafond. */
function cleanTeamLeadLimit(v: unknown): number {
  return typeof v === 'number' && isFinite(v) && v >= 1 ? Math.min(Math.round(v), TEAM_LEAD_LIMIT_MAX) : 0;
}

/** Vrai si la décision doit venir du responsable : c'est un Chef d'équipe, un plafond est réglé et le prix de la mission est STRICTEMENT au-dessus. Le responsable n'est jamais bloqué. */
function decisionNeedsAdmin(role: unknown, price: unknown, limit: unknown): boolean {
  const l = cleanTeamLeadLimit(limit);
  return role === 'team_lead' && l > 0 && typeof price === 'number' && isFinite(price) && price > l;
}
// ===== END LEADLIMIT =====

// ===== BEGIN CASH (finances : réservé à l'administrateur ; ce bloc est contrôlé par scripts/check-cash.ts) =====
// Collections qu'un employé ne reçoit JAMAIS (lecture) : journal de sécurité des autres et finances.
const ADMIN_ONLY_READ: string[] = ["securityLogs", "cash", "products", "stock", "clients", "suppliers", "purchases", "invoices", "quotes", "entries"];
// Collections qu'un employé ne peut JAMAIS écrire ni supprimer (le journal de sécurité reste écrivable pour ses propres lignes).
const ADMIN_ONLY_WRITE: string[] = ["cash", "products", "stock", "clients", "suppliers", "purchases", "invoices", "quotes", "entries"];

/** Vérifie et nettoie une ligne d'argent envoyée par l'admin. Le serveur ne fait jamais confiance au navigateur. */
function cleanCash(rec: any, existing: any, meId: string, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  const kind = rec && (rec.kind === "in" || rec.kind === "out") ? rec.kind : null;
  if (!kind) return { ok: false, reason: "kind" };
  const amount = Number(rec.amount_ar);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000_000) return { ok: false, reason: "amount" };
  const date = String(rec.date || "");
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + "T00:00:00Z") : null;
  if (!parsed || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return { ok: false, reason: "date" };
  const category = String(rec.category || "").trim().slice(0, 40);
  if (!category) return { ok: false, reason: "category" };
  return {
    ok: true,
    save: {
      id: rec.id, kind, category, amount_ar: Math.round(amount), date,
      note: String(rec.note || "").slice(0, 300), client_name: String(rec.client_name || "").slice(0, 80),
      ...(typeof rec.payment_method === "string" && rec.payment_method.trim() ? { payment_method: rec.payment_method.trim().slice(0, 40) } : {}), // moyen de paiement d'une vente de la Caisse (C9) : espèces, mobile money, carte, mixte
      ...(rec.mission_id ? { mission_id: String(rec.mission_id).slice(0, 80) } : {}),
      ...(typeof rec.supplier_id === "string" && rec.supplier_id ? { supplier_id: rec.supplier_id.slice(0, 80) } : {}), // fournisseur d'un achat (module 4) : l'existence est contrôlée dans sync
      ...(typeof rec.po_id === "string" && rec.po_id ? { po_id: rec.po_id.slice(0, 80) } : {}),
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
    },
  };
}
// ===== END CASH =====

// ===== BEGIN STOCK (produits et mouvements de stock : réservé à l'administrateur ; ce bloc est contrôlé par scripts/check-stock.ts) =====
const STOCK_MAX_QTY = 1_000_000_000;
const STOCK_MAX_MONEY = 1_000_000_000_000;
const stockDate = (d: unknown): string | null => {
  const date = String(d || "");
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + "T00:00:00Z") : null;
  return parsed && !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
};
const round2s = (n: number) => Math.round(n * 100) / 100;

/** Vérifie et nettoie un produit envoyé par l'admin. */
function cleanProduct(rec: any, existing: any, meId: string, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  const name = String(rec?.name || "").trim().slice(0, 80);
  if (!name) return { ok: false, reason: "name" };
  const buy = rec.buy_price_ar === undefined || rec.buy_price_ar === null || rec.buy_price_ar === "" ? 0 : Number(rec.buy_price_ar);
  if (!Number.isFinite(buy) || buy < 0 || buy > STOCK_MAX_MONEY) return { ok: false, reason: "buy" };
  const sell = rec.sell_price_ar === undefined || rec.sell_price_ar === null || rec.sell_price_ar === "" ? 0 : Number(rec.sell_price_ar);
  if (!Number.isFinite(sell) || sell < 0 || sell > STOCK_MAX_MONEY) return { ok: false, reason: "sell" };
  const thr = rec.alert_threshold === undefined || rec.alert_threshold === null || rec.alert_threshold === "" ? 0 : Number(rec.alert_threshold);
  if (!Number.isFinite(thr) || thr < 0 || thr > STOCK_MAX_QTY) return { ok: false, reason: "threshold" };
  // Photo : vide, ou une adresse envoyée par notre serveur (Cloudinary du site, ou à défaut le stockage Supabase du site)
  const photo = typeof rec.photo_url === "string" ? rec.photo_url.trim() : "";
  if (photo && (photo.length > 500 || !(photo.startsWith(CLD_PREFIX) || photo.includes(`/object/public/${BUCKET}/`)))) return { ok: false, reason: "photo" };
  const sid = typeof rec.storage_id === "string" && /^[a-z0-9_-]{1,32}$/.test(rec.storage_id) ? rec.storage_id : ""; // le stockage du produit (vide = le premier)
  // Code produit (C7) : 32 caractères au plus, sans espace ni caractère de contrôle ; vide = pas de code (même règle que `cleanProductCode` du site)
  const code = typeof rec.code === "string" ? rec.code.trim() : rec.code === undefined || rec.code === null ? "" : null;
  if (code === null || code.length > 32 || /[\s\u0000-\u001f\u007f]/.test(code)) return { ok: false, reason: "code" };
  // Favori de la Caisse (C13 / P4) : partagé. Si l'envoi n'en parle pas (ancienne version du site), on garde ce qui est déjà enregistré : jamais effacé par oubli.
  const favorite = rec.favorite === undefined || rec.favorite === null ? existing?.favorite === true : rec.favorite === true;
  // Zone du plan de zones : l'envoi n'en parle pas (ancienne version du site) = on garde la zone déjà enregistrée ; une zone valide = elle ; vide ou fausse = « Accueil » (pas de zone). Une zone inconnue du plan est de toute façon dans « Accueil ».
  const zone = rec.zone_id === undefined || rec.zone_id === null ? (typeof existing?.zone_id === "string" ? existing.zone_id : "") : typeof rec.zone_id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(rec.zone_id) && rec.zone_id !== "home" ? rec.zone_id : "";
  // Numéro du produit dans sa zone (1 à 9999) : même logique que la zone — absent de l'envoi = on garde celui qui est enregistré ; valide = lui ; vide, 0 ou faux = pas de numéro.
  const ordOk = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 9999;
  const zoneOrder = rec.zone_order === undefined || rec.zone_order === null ? (ordOk(existing?.zone_order) ? existing.zone_order : 0) : ordOk(rec.zone_order) ? rec.zone_order : 0;
  return {
    ok: true,
    save: {
      id: rec.id, name, photo_url: photo, code, favorite, storage_id: sid, ...(zone ? { zone_id: zone } : {}), ...(zoneOrder ? { zone_order: zoneOrder } : {}), category: String(rec.category || "").trim().slice(0, 40), unit: String(rec.unit || "").trim().slice(0, 16) || "unité",
      buy_price_ar: Math.round(buy), sell_price_ar: Math.round(sell), alert_threshold: round2s(thr),
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
      ...(existing?.archived === true ? { archived: true, archived_at: existing.archived_at || now } : {}), // un produit archivé le reste : une ancienne copie du site ne le « désarchive » jamais
    },
  };
}

/** Vérifie et nettoie un mouvement de stock (le produit doit exister : contrôlé dans sync). La quantité en stock n'est jamais envoyée : elle se calcule. */
function cleanStockMove(rec: any, existing: any, meId: string, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  const type = rec && (rec.type === "in" || rec.type === "out" || rec.type === "adjust") ? rec.type : null;
  if (!type) return { ok: false, reason: "type" };
  const productId = String(rec.product_id || "").slice(0, 80);
  if (!productId) return { ok: false, reason: "product" };
  const qty = round2s(Number(rec.qty));
  if (!Number.isFinite(qty) || qty === 0 || Math.abs(qty) > STOCK_MAX_QTY || (type !== "adjust" && qty < 0)) return { ok: false, reason: "qty" };
  const date = stockDate(rec.date);
  if (!date) return { ok: false, reason: "date" };
  let cost: number | undefined;
  if (type === "in" && rec.unit_cost_ar !== undefined && rec.unit_cost_ar !== null && rec.unit_cost_ar !== "") {
    cost = Number(rec.unit_cost_ar);
    if (!Number.isFinite(cost) || cost < 0 || cost > STOCK_MAX_MONEY) return { ok: false, reason: "cost" };
    cost = Math.round(cost);
  }
  // Coût du jour d'une VENTE (sortie) : gardé tel quel pour figer le bénéfice
  let saleCost: number | undefined;
  if (type === "out" && rec.cost_ar !== undefined && rec.cost_ar !== null && rec.cost_ar !== "") {
    saleCost = Number(rec.cost_ar);
    if (!Number.isFinite(saleCost) || saleCost < 0 || saleCost > STOCK_MAX_MONEY) return { ok: false, reason: "cost" };
    saleCost = Math.round(saleCost);
  }
  // Inventaire (module 4) : un ajustement peut porter la quantité comptée et celle que le stock indiquait.
  let inv: { reason: "inventory"; counted_qty: number; expected_qty: number } | undefined;
  if (rec.reason !== undefined && rec.reason !== null && rec.reason !== "") {
    if (rec.reason !== "inventory" || type !== "adjust") return { ok: false, reason: "reason" };
    const counted = Number(rec.counted_qty), expected = Number(rec.expected_qty);
    const bad = (n: number, v: unknown) => typeof v === "boolean" || Array.isArray(v) || v === null || v === "" || !Number.isFinite(n) || n < 0 || n > STOCK_MAX_QTY;
    if (bad(counted, rec.counted_qty) || bad(expected, rec.expected_qty)) return { ok: false, reason: "count" };
    inv = { reason: "inventory", counted_qty: round2s(counted), expected_qty: round2s(expected) };
  }
  return {
    ok: true,
    save: {
      id: rec.id, product_id: productId, type, qty, date, note: String(rec.note || "").slice(0, 300),
      ...(cost !== undefined ? { unit_cost_ar: cost } : {}),
      ...(saleCost !== undefined && saleCost > 0 ? { cost_ar: saleCost } : {}),
      ...(rec.cash_id ? { cash_id: String(rec.cash_id).slice(0, 80) } : {}),
      ...(typeof rec.supplier_id === "string" && rec.supplier_id ? { supplier_id: rec.supplier_id.slice(0, 80) } : {}), // module 4 : l'existence est contrôlée dans sync
      ...(typeof rec.po_id === "string" && rec.po_id ? { po_id: rec.po_id.slice(0, 80) } : {}),
      ...((type === "in" || type === "out") && typeof rec.work_post_id === "string" && rec.work_post_id ? { work_post_id: rec.work_post_id.slice(0, 80) } : {}), // E8 : la ligne de travail validée qui a créé ce mouvement
      ...(inv || {}),
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
    },
  };
}
// ===== END STOCK =====

// ===== BEGIN INVOICES (factures : réservé à l'administrateur, numéros attribués par le serveur ; ce bloc est contrôlé par scripts/check-invoices-server.ts) =====
// Mêmes règles de calcul que src/utils/invoices.ts (un test compare les deux sur 300 factures au hasard).
const INV_MAX = 100_000_000_000; // plafond d'une facture : au-delà, les calculs ne seraient plus exacts
const INV_MAX_LINES = 200;
const INV_MAX_QTY = 1_000_000;
const INV_MAX_REFS = 2000;
const invRound2 = (n: number) => Math.round(n * 100) / 100;
const invNum = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(/[\s\u00a0]/g, "").replace(",", ".")) : NaN);
const invDate = (d: unknown): string | null => {
  const date = String(d || "");
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + "T00:00:00Z") : null;
  return parsed && !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
};
const invAddDays = (iso: string, days: number): string => new Date(new Date(iso + "T00:00:00Z").getTime() + Math.round(days) * 86400000).toISOString().slice(0, 10);
const invDaysBetween = (a: string, b: string): number => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
const invTodayMada = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "Indian/Antananarivo" });

/** Sous-total, TVA (arrondie UNE fois, en entiers) et total. La TVA vient des Conditions de l'entreprise, jamais du navigateur. */
function invTotals(lines: { total_ar: number }[], vatEnabled: boolean, vatRate: number) {
  const subtotal = lines.reduce((t, l) => t + l.total_ar, 0);
  const rate = vatEnabled && Number.isFinite(vatRate) ? Math.min(100, Math.max(0, invRound2(vatRate))) : 0;
  const tax = rate > 0 ? Math.round((subtotal * Math.round(rate * 100)) / 10000) : 0;
  return { subtotal_ar: subtotal, tax_rate: rate, tax_ar: tax, total_ar: subtotal + tax };
}

/** Vérifie et nettoie un BROUILLON de facture envoyé par l'admin. Les totaux, la TVA, le statut, le numéro et les copies du client et de l'entreprise ne viennent jamais du navigateur. */
function cleanInvoice(rec: any, existing: any, meId: string, now: string, company: any): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== "object") return { ok: false, reason: "invoice" };
  const clientId = String(rec.client_id || "").trim().slice(0, 80);
  if (!clientId) return { ok: false, reason: "client" };
  const issue = invDate(rec.issue_date); if (!issue) return { ok: false, reason: "issue_date" };
  const due = invDate(rec.due_date); if (!due) return { ok: false, reason: "due_date" };
  if (due < issue) return { ok: false, reason: "due_before" };
  if (!Array.isArray(rec.lines) || rec.lines.length === 0) return { ok: false, reason: "lines" };
  if (rec.lines.length > INV_MAX_LINES) return { ok: false, reason: "too_many_lines" };
  const lines: any[] = [];
  for (let i = 0; i < rec.lines.length; i++) {
    const l = rec.lines[i];
    const description = String(l?.description ?? "").trim().slice(0, 200);
    if (!description) return { ok: false, reason: "description" };
    const qty = invRound2(invNum(l.qty));
    if (!Number.isFinite(qty) || qty <= 0 || qty > INV_MAX_QTY) return { ok: false, reason: "qty" };
    const unitRaw = invNum(l.unit_price_ar);
    if (!Number.isFinite(unitRaw) || unitRaw < 0 || unitRaw > INV_MAX) return { ok: false, reason: "price" };
    const unit = Math.round(unitRaw);
    const total = Math.round(qty * unit); // jamais le total envoyé : toujours recalculé
    if (!Number.isFinite(total) || total > INV_MAX) return { ok: false, reason: "total" };
    const refs = Array.isArray(l.refs) ? [...new Set(l.refs.map((r: unknown) => String(r).slice(0, 80)).filter(Boolean))].slice(0, INV_MAX_REFS) : [];
    lines.push({ id: `l${i + 1}`, description, qty, unit_price_ar: unit, total_ar: total, ...(refs.length ? { refs } : {}) });
  }
  const t = invTotals(lines, company?.tax?.vat_enabled === true, Number(company?.tax?.vat_rate));
  if (t.total_ar <= 0 || t.total_ar > INV_MAX) return { ok: false, reason: "total" };
  return {
    ok: true,
    save: {
      id: rec.id, type: "invoice", status: "draft", client_id: clientId, issue_date: issue, due_date: due,
      lines, ...t, note: String(rec.note || "").slice(0, 500),
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
    },
  };
}

/** Ce que l'émission écrit en plus : date du jour (heure de Madagascar), échéance de même durée, copies du client et de l'entreprise, totaux recalculés avec la TVA ACTUELLE. */
function invoiceIssuePatch(draft: any, client: any, company: any, today: string) {
  const term = Math.max(0, invDaysBetween(draft.issue_date, draft.due_date));
  const t = invTotals(draft.lines, company?.tax?.vat_enabled === true, Number(company?.tax?.vat_rate));
  const id = company?.identity || {}, lg = company?.legal || {}, bl = company?.billing || {}, tx = company?.tax || {};
  return {
    issue_date: today, due_date: invAddDays(today, term), ...t,
    client: {
      name: String(client?.name || "").slice(0, 80), address: String(client?.address || "").slice(0, 200), contact_name: String(client?.contact || "").slice(0, 80),
      email: String(client?.email || "").slice(0, 120), phone: String(client?.phone || "").slice(0, 40),
    },
    issuer: {
      name: String(id.name || ""), address: String(id.address || ""), phone: String(id.phone || ""), email: String(id.email || ""), logo_url: String(id.logo_url || ""), currency: String(id.currency || "Ar"),
      tax_id: String(lg.tax_id || ""), register_id: String(lg.register_id || ""), notes: Array.isArray(lg.notes) ? lg.notes.slice(0, 10) : [],
      vat_enabled: tx.vat_enabled === true, vat_exempt_text: String(tx.vat_exempt_text || ""),
      payment_days: Number(bl.payment_days) || 0, late_penalty_text: String(bl.late_penalty_text || ""), payment_methods_text: String(bl.payment_methods_text || ""), footer: String(bl.invoice_footer || ""),
      terms: String(company?.texts?.customer_terms || ""),
    },
  };
}

/** Messages des codes d'erreur renvoyés par les fonctions SQL df_issue_invoice, df_cancel_invoice et df_pay_invoice. */
const INVOICE_ERRORS: Record<string, [number, string]> = {
  invoice_missing: [404, "Facture introuvable."],
  changed: [409, "Cette facture vient d'être modifiée. Recharge la page et réessaie."],
  not_draft: [409, "Seul un brouillon peut être émis."],
  not_issued: [409, "Cette opération n'est possible que sur une facture émise."],
  no_lines: [422, "Une facture doit avoir au moins une ligne."],
  no_total: [422, "Le total de la facture doit être supérieur à 0."],
  refs_taken: [409, "Une mission de cette facture est déjà dans une autre facture."],
  refs_missing: [409, "Une mission de cette facture n'existe plus ou n'est pas validée."],
  has_payments: [409, "Cette facture a déjà reçu un paiement : elle ne peut pas être annulée par un avoir."],
  bad_amount: [400, "Montant invalide (un nombre entier d'Ar supérieur à 0)."],
  payment_missing: [404, "Paiement introuvable pour cette facture."],
  already_voided: [409, "Ce paiement est déjà annulé."],
  bad_reason: [400, "Indique le motif de l'annulation (10 caractères au moins)."],
};
function invoiceErrorOf(message: string): { status: number; error: string; max?: number } {
  const m = /too_much:(\d+)/.exec(message || "");
  if (m) return { status: 409, error: "Ce paiement dépasse ce qui reste à payer.", max: Number(m[1]) };
  const code = Object.keys(INVOICE_ERRORS).find(k => (message || "").includes(k));
  return code ? { status: INVOICE_ERRORS[code][0], error: INVOICE_ERRORS[code][1] } : { status: 500, error: "L'opération a échoué." };
}
// ===== END INVOICES =====

// ===== BEGIN POS (Caisse, étape C8 : la vente passe par une fonction SQL atomique ; ce bloc est contrôlé par scripts/check-pos-server.ts) =====
// Mêmes règles que src/utils/pos.ts (un test les compare sur les mêmes cas) et que les fonctions SQL df_make_sale / df_return_sale (supabase/migrations/20261129_create_df_sales.sql).
// Le serveur ne croit RIEN du navigateur sauf « quel produit, quelle quantité, combien reçu » : prix, total, monnaie, stock, date et numéro sont recalculés ici et dans la base.
let ARCH_CACHE: { at: number; ids: string[] } | null = null;
/** Produits ARCHIVÉS (supprimés mais déjà vendus : leurs ventes restent lisibles et un retour reste possible). Invisibles du site ; lecture gardée 5 secondes pour ne pas alourdir chaque synchro. */
async function archivedProductIds(): Promise<string[]> {
  if (ARCH_CACHE && Date.now() - ARCH_CACHE.at < 5000) return ARCH_CACHE.ids;
  const { data, error } = await sb.from(T.products).select("id").eq("data->>archived", "true");
  if (error) throw error;
  ARCH_CACHE = { at: Date.now(), ids: (data || []).map((r: any) => String(r.id)) };
  return ARCH_CACHE.ids;
}
const POS_SALES = "df_sales"; // JAMAIS dans T : ni la synchro ni state ne la lisent ni ne l'écrivent ; seulement les routes pos-* et les fonctions SQL
const POS_MAX_LINES = 200;
const POS_MAX_QTY = 1_000_000_000;
const POS_MAX_AMOUNT = 1_000_000_000_000;
const posRound2 = (n: number): number => Math.round(n * 100) / 100;
const posIdOk = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(v);
/** Qui peut vendre : le responsable, un Vendeur (rôle « seller »), ou un opérateur / chef d'équipe autorisé par lui (`can_sell`). Jamais un compte « suivi par saisie ». */
const posCanSell = (me: any): boolean => !!me && me.entry_only !== true && (posCanManage(me) || me.role === "seller" || ((me.role === "employee" || me.role === "team_lead") && me.can_sell === true));
/** Retour et annulation : le responsable seulement. */
const posCanReturn = (me: any): boolean => posCanManage(me);
type PosLine = { product_id: string; qty: number; paid?: number }; // paid : prix payé par pièce (entier d'Ar), seulement quand le vendeur baisse le prix d'un article

function posCleanLines(raw: unknown): { ok: true; lines: PosLine[] } | { ok: false; code: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, code: "empty" };
  if (raw.length > POS_MAX_LINES) return { ok: false, code: "too_many" };
  const lines: PosLine[] = [];
  for (const l of raw) {
    if (!l || typeof l !== "object" || typeof (l as any).product_id !== "string" || !(l as any).product_id || (l as any).product_id.length > 80 || typeof (l as any).qty !== "number" || !Number.isFinite((l as any).qty)) return { ok: false, code: "bad_line" };
    const q = posRound2((l as any).qty);
    if (!(q > 0) || q > POS_MAX_QTY) return { ok: false, code: "bad_qty" };
    const pd = (l as any).paid;
    if (pd !== undefined && pd !== null && (typeof pd !== "number" || !Number.isInteger(pd) || pd < 1 || pd > POS_MAX_AMOUNT)) return { ok: false, code: "bad_paid" };
    lines.push(pd === undefined || pd === null ? { product_id: (l as any).product_id, qty: q } : { product_id: (l as any).product_id, qty: q, paid: pd });
  }
  return { ok: true, lines };
}
/** Heure d'une vente faite SANS réseau (C14), envoyée plus tard : reprise seulement si elle est lisible, pas dans le futur (10 min de tolérance pour l'horloge de l'appareil) et pas plus vieille que 8 jours.
 *  Sinon `null` : on garde l'heure du serveur. `date` et `time` = jour et heure de Madagascar (UTC+3). Copie exacte de `soldAtInfo` de src/utils/posSeller.ts (contrôlée par scripts/check-pos-seller.tsx). */
function posSoldAt(raw: unknown, nowMs: number, floorMs?: number): { iso: string; date: string; time: string } | null {
  if (typeof raw !== "string" || raw.length < 20 || raw.length > 40) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || ms > nowMs + 10 * 60_000 || ms < nowMs - 8 * 86_400_000) return null;
  if (floorMs !== undefined && ms < floorMs - 5 * 60_000) return null; // plus ancienne que la dernière vente déjà écrite de ce vendeur : horloge du téléphone reculée, on garde l'heure du serveur
  const mada = new Date(ms + 3 * 3_600_000).toISOString();
  return { iso: new Date(ms).toISOString(), date: mada.slice(0, 10), time: mada.slice(11, 16) };
}
/** Vente : identifiant choisi par l'appareil (une même vente renvoyée ne s'écrit qu'une fois), lignes (produit + quantité), montant reçu entier en Ar. */
function posCleanSale(body: any): { ok: true; sale_id: string; lines: PosLine[]; received: number; discount: number } | { ok: false; code: string } {
  if (!body || typeof body !== "object") return { ok: false, code: "bad_line" };
  if (!posIdOk(body.sale_id)) return { ok: false, code: "bad_id" };
  const l = posCleanLines(body.lines);
  if (!l.ok) return l;
  const r = body.received;
  if (typeof r !== "number" || !Number.isFinite(r) || r < 0 || r > POS_MAX_AMOUNT) return { ok: false, code: "bad_received" };
  const d = body.discount === undefined || body.discount === null ? 0 : body.discount; // remise sur toute la vente, en Ar entiers ; la base la revérifie (réglage allumé, plafond)
  if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > POS_MAX_AMOUNT) return { ok: false, code: "bad_discount" };
  return { ok: true, sale_id: body.sale_id, lines: l.lines, received: Math.round(r), discount: d };
}
/** Retour (lignes choisies) ou annulation (tout ce qui reste). */
const POS_REASON_MAX = 120;
/** Raison d'un retour : un texte court, espaces nettoyés (la base exige 3 lettres pour un vendeur). */
const posCleanReason = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, POS_REASON_MAX) : "");
function posCleanReturn(body: any): { ok: true; return_id: string; sale_id: string; kind: "return" | "cancel"; picks: PosLine[]; reason: string; restock: boolean } | { ok: false; code: string } {
  if (!body || typeof body !== "object") return { ok: false, code: "bad_line" };
  if (!posIdOk(body.return_id) || !posIdOk(body.sale_id)) return { ok: false, code: "bad_id" };
  if (body.kind !== "return" && body.kind !== "cancel") return { ok: false, code: "bad_kind" };
  const reason = posCleanReason(body.reason), restock = body.restock !== false; // « remettre en stock ? » : seul un vrai « false » dit non (produit abîmé)
  if (body.kind === "cancel") return { ok: true, return_id: body.return_id, sale_id: body.sale_id, kind: "cancel", picks: [], reason, restock };
  const l = posCleanLines(body.picks);
  if (!l.ok) return l.code === "empty" ? l : { ok: false, code: l.code === "bad_qty" ? "qty" : l.code };
  return { ok: true, return_id: body.return_id, sale_id: body.sale_id, kind: "return", picks: l.lines, reason, restock };
}
/** Échange : le retour de lignes choisies ET la nouvelle vente, ensemble. `paid` = ce que le client donne en plus (Ar entiers) ; la base ajoute la valeur rendue. */
function posCleanExchange(body: any): { ok: true; exchange_id: string; sale_id: string; picks: PosLine[]; new_sale_id: string; lines: PosLine[]; paid: number; reason: string; restock: boolean } | { ok: false; code: string } {
  if (!body || typeof body !== "object") return { ok: false, code: "bad_line" };
  if (!posIdOk(body.exchange_id) || !posIdOk(body.sale_id) || !posIdOk(body.new_sale_id)) return { ok: false, code: "bad_id" };
  const p = posCleanLines(body.picks);
  if (!p.ok) return p.code === "empty" ? p : { ok: false, code: p.code === "bad_qty" ? "qty" : p.code };
  const l = posCleanLines(body.lines);
  if (!l.ok) return l;
  const paid = body.paid;
  if (typeof paid !== "number" || !Number.isFinite(paid) || paid < 0 || paid > POS_MAX_AMOUNT) return { ok: false, code: "bad_received" };
  return { ok: true, exchange_id: body.exchange_id, sale_id: body.sale_id, picks: p.lines, new_sale_id: body.new_sale_id, lines: l.lines, paid: Math.round(paid), reason: posCleanReason(body.reason), restock: body.restock !== false };
}
const POS_ERRORS: Record<string, [number, string]> = {
  bad_id: [400, "Demande invalide."], bad_kind: [400, "Demande invalide."], bad_date: [400, "Demande invalide."],
  bad_line: [400, "Une ligne du ticket est invalide."], bad_qty: [422, "Quantité refusée."], too_many: [422, "Trop de lignes dans le ticket."],
  bad_received: [400, "Montant reçu invalide (un nombre entier d'Ar)."], empty: [422, "Le ticket est vide."],
  product_missing: [409, "Un produit du ticket n'existe plus."], price_missing: [409, "Un produit du ticket n'a pas de prix de vente."],
  qty_decimal: [422, "Une quantité décimale n'est permise que pour kg, litre ou mètre."], stock: [409, "Stock insuffisant."],
  bad_discount: [400, "Remise invalide (un nombre entier d'Ar)."], bad_paid: [422, "Un prix payé est invalide (entier ; plus haut que le prix normal seulement si le réglage le permet)."], discount_off: [403, "Les remises ne sont pas permises."], discount_cap: [422, "Remise trop grande."],
  total: [422, "Le total de la vente doit être supérieur à 0."], short: [409, "Le montant reçu est plus petit que le total."],
  sale_missing: [404, "Vente introuvable."], sale: [422, "Une ligne du retour n'est pas dans cette vente."],
  qty: [422, "On ne peut pas rendre plus que le reste retournable."], already: [409, "Il n'y a plus rien à rendre sur cette vente."],
  bad_items: [400, "Liste de produits invalide."], too_many: [422, "50 produits au plus à la fois."], bad_zone: [422, "Cette zone n'existe pas dans le plan."], bad_order: [422, "Le numéro doit être un nombre entier de 1 à 9999."], no_product: [404, "Un produit n'existe plus."],
  add_off: [403, "Le responsable ne vous a pas autorisé à ajouter des produits."], bad_name: [400, "Écrivez le nom du produit."], bad_price: [400, "Le prix de vente doit être un nombre entier d'Ar, plus grand que 0."], bad_photo: [400, "Photo refusée (image JPG, PNG ou WebP, pas trop lourde)."], name_taken: [409, "Un produit porte déjà ce nom dans votre stockage."], id_taken: [409, "Demande invalide."], space: [403, "Ce produit n'est pas dans votre stockage. Demandez au responsable de le changer."], bad_space: [400, "Stockage inconnu."], same_space: [409, "Vous vendez déjà sur ce stockage."], no_request: [404, "Cette demande n'existe plus."], not_yours: [403, "Cette vente a été faite par quelqu'un d'autre."], reason: [400, "Dis pourquoi (au moins 3 lettres)."], too_old: [422, "Trop tard pour cette vente : demande au responsable."],
  over_limit: [422, "Montant trop grand : demande au responsable."], seller_off: [403, "Les retours et échanges par le vendeur ne sont pas permis."],
};
/** Traduit le texte d'une erreur de la base (« stock:<id>:<reste> », « short:<total> », « empty »…) en réponse claire. Une erreur inconnue ne montre jamais le texte technique. */
function posErrorOf(message: string): { status: number; error: string; code: string; id?: string; have?: number; total?: number } {
  const m = String(message || "").trim();
  const p = /^(stock|short|bad_qty|bad_paid|product_missing|price_missing|qty_decimal):(.*)$/.exec(m);
  const code = p ? p[1] : m;
  const e = Object.prototype.hasOwnProperty.call(POS_ERRORS, code) ? POS_ERRORS[code] : null;
  if (!e) return { status: 500, error: "La vente n'a pas pu être enregistrée. Rien n'a été écrit.", code: "error" };
  const out: { status: number; error: string; code: string; id?: string; have?: number; total?: number } = { status: e[0], error: e[1], code };
  if (p) {
    if (code === "stock") { const i = p[2].lastIndexOf(":"); out.id = p[2].slice(0, i); out.have = Number(p[2].slice(i + 1)); }
    else if (code === "short") out.total = Number(p[2]);
    else out.id = p[2];
  }
  return out;
}
/** Ce que le vendeur voit d'un produit : nom, photo, prix de vente, unité, stock. JAMAIS le prix d'achat, le fournisseur ni autre chose (liste blanche). */
function posSellerProduct(p: any, qty: number): any {
  return {
    id: String(p.id), name: String(p.name || ""), category: String(p.category || ""), unit: String(p.unit || "unité"),
    sell_price_ar: Math.round(Number(p.sell_price_ar) || 0), photo_url: typeof p.photo_url === "string" ? p.photo_url : "",
    storage_id: typeof p.storage_id === "string" ? p.storage_id : "", alert_threshold: Number(p.alert_threshold) || 0, qty: posRound2(qty),
    favorite: p.favorite === true, // favori de la Caisse (C13 / P5) : partagé, rien de secret ; seul le vrai booléen true compte
    zone_id: typeof p.zone_id === "string" ? p.zone_id : "", // zone du plan de zones (vide = « Accueil »), rien de secret
    zone_order: typeof p.zone_order === "number" && Number.isInteger(p.zone_order) && p.zone_order >= 1 && p.zone_order <= 9999 ? p.zone_order : 0, // numéro dans la zone (0 = aucun)
  };
}
const posDelta = (m: any): number => (m && m.type === "out" ? -Math.abs(Number(m.qty) || 0) : m && m.type === "in" ? Math.abs(Number(m.qty) || 0) : Number(m && m.qty) || 0);
/** Jour demandé pour la liste des ventes : le vendeur ne voit QUE le jour même et QUE ses ventes ; le responsable choisit le jour. */
function posSalesScope(me: any, wanted: unknown, today: string): { date: string; onlyMine: boolean } | null {
  if (posCanManage(me)) { const d = typeof wanted === "string" && /^\d{4}-\d{2}-\d{2}$/.test(wanted) ? wanted : today; return { date: d, onlyMine: false }; }
  if (posCanSell(me)) return { date: today, onlyMine: true };
  return null;
}
/**
 * Ce que `state` renvoie à un Vendeur : SA fiche et rien d'autre (aucune collection : ni messages, ni missions, ni collègues, ni argent, ni réglages), même forme que pour les autres rôles
 * pour que le site n'y voie qu'un état presque vide. `strip` = stripUser (jamais le mot de passe ni les champs réservés).
 */
function posSellerState(cols: string[], me: any, serverTime: string, strip: (u: any) => any): any {
  const collections: Record<string, { changed: any[]; ids: string[] }> = {};
  for (const c of cols) collections[c] = c === "users" ? { changed: [strip(me)], ids: [String(me.id)] } : { changed: [], ids: [] };
  return { serverTime, me, collections, reads: [], resets: [], accessRequests: [], signups: [], profileRequests: [], presence: undefined, queue: undefined };
}
// ===== END POS =====

// ===== BEGIN QUOTES (devis, module 2 M2.9 : réservé à l'administrateur et au Comptable ; ce bloc est contrôlé par scripts/check-quotes.ts) =====
// Règles de src/utils/quotes.ts. Un devis réutilise cleanInvoice (client, lignes, totaux recalculés). Brouillon → Envoyé → Accepté ou Refusé ; ensuite le contenu est figé.
function cleanQuote(rec: any, existing: any, meId: string, now: string, company: any): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== "object" || typeof rec.id !== "string" || !rec.id || rec.id.length > 80) return { ok: false, reason: "id" };
  const ref = typeof rec.ref === "string" && /^DV-\d{1,9}$/.test(rec.ref) ? rec.ref : null;
  if (!ref || (existing && existing.ref !== ref)) return { ok: false, reason: "ref" };
  const status = ["draft", "sent", "accepted", "refused"].includes(rec.status) ? (rec.status as string) : null;
  if (!status) return { ok: false, reason: "status" };
  const untilRaw = rec.valid_until == null ? "" : String(rec.valid_until).trim();
  const v = cleanInvoice({ id: rec.id, client_id: rec.client_id, issue_date: rec.date, due_date: untilRaw || rec.date, lines: rec.lines, note: rec.note }, null, meId, now, company);
  if (!v.ok) return { ok: false, reason: v.reason === "issue_date" ? "date" : v.reason === "due_date" ? "valid_until" : v.reason === "due_before" ? "valid_before" : v.reason };
  const inv: any = v.save;
  let invoiceId: string | undefined;
  if (rec.invoice_id != null && rec.invoice_id !== "") {
    if (typeof rec.invoice_id !== "string" || rec.invoice_id.length > 80) return { ok: false, reason: "invoice" };
    invoiceId = rec.invoice_id;
  }
  const note = String(rec.note ?? "").slice(0, 500);
  let body: any = { client_id: inv.client_id, date: inv.issue_date, lines: inv.lines, subtotal_ar: inv.subtotal_ar, tax_rate: inv.tax_rate, tax_ar: inv.tax_ar, total_ar: inv.total_ar, ...(untilRaw ? { valid_until: inv.due_date } : {}) };
  if (!existing) {
    if (status !== "draft" && status !== "sent") return { ok: false, reason: "status" };
    if (invoiceId) return { ok: false, reason: "invoice" };
  } else if (existing.status === "draft") {
    if (status !== "draft" && status !== "sent") return { ok: false, reason: "status" };
    if (invoiceId) return { ok: false, reason: "invoice" };
  } else {
    // Envoyé, Accepté, Refusé : le contenu est figé (on garde les lignes et les totaux d'origine, même si la TVA a changé depuis).
    const keep = (l: any) => ({ d: l.description, q: l.qty, u: l.unit_price_ar });
    const same = inv.client_id === existing.client_id && inv.issue_date === existing.date && (untilRaw ? inv.due_date : "") === (existing.valid_until || "") &&
      JSON.stringify(inv.lines.map(keep)) === JSON.stringify((existing.lines || []).map(keep));
    if (!same) return { ok: false, reason: "frozen" };
    body = { client_id: existing.client_id, date: existing.date, lines: existing.lines, subtotal_ar: existing.subtotal_ar, tax_rate: existing.tax_rate, tax_ar: existing.tax_ar, total_ar: existing.total_ar, ...(existing.valid_until ? { valid_until: existing.valid_until } : {}) };
    if (existing.status === "sent") { if (status !== "sent" && status !== "accepted" && status !== "refused") return { ok: false, reason: "status" }; if (invoiceId) return { ok: false, reason: "invoice" }; }
    else if (status !== existing.status) return { ok: false, reason: "final" }; // Accepté et Refusé sont définitifs
    if (existing.status === "refused" && invoiceId) return { ok: false, reason: "invoice" };
  }
  const clientName = String(rec.client?.name ?? existing?.client?.name ?? "").slice(0, 80);
  return {
    ok: true,
    save: {
      id: rec.id, ref, status, ...body, ...(clientName ? { client: { name: clientName } } : {}), note, ...(invoiceId ? { invoice_id: invoiceId } : {}),
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
    },
  };
}
// ===== END QUOTES =====

// ===== BEGIN CLIENTS (fiches clients : réservé à l'administrateur ; ce bloc est contrôlé par scripts/check-clients-server.ts) =====
const CLIENT_MAX_MONEY = 1_000_000_000_000;
const CLIENT_MAX_TERMS = 365;
const CLIENT_MAX_TYPES = 20;
const CLIENT_BAD_KEYS = ["__proto__", "constructor", "prototype"];
/** Vérifie et nettoie une fiche client envoyée par l'admin. Le statut n'est jamais stocké : il se calcule sur le site. */
function cleanClient(rec: any, existing: any, meId: string, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== "object" || typeof rec.id !== "string" || !rec.id || rec.id.length > 80) return { ok: false, reason: "id" };
  const name = String(rec.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, reason: "name" };
  const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const email = text(rec.email, 120);
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return { ok: false, reason: "email" };
  const none = (v: unknown) => v === undefined || v === null || v === "";
  // Un nombre ou un texte non vide : jamais un tableau, un booléen ou un objet (Number([5]) vaudrait 5, Number(true) vaudrait 1).
  const numIn = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim() !== "");
  let terms: number | undefined;
  if (!none(rec.payment_terms_days)) {
    if (!numIn(rec.payment_terms_days)) return { ok: false, reason: "terms" };
    const t = Number(rec.payment_terms_days);
    if (!Number.isFinite(t) || t < 0 || t > CLIENT_MAX_TERMS) return { ok: false, reason: "terms" };
    terms = Math.round(t);
  }
  let price: number | undefined;
  if (!none(rec.price_default_ar)) {
    if (!numIn(rec.price_default_ar)) return { ok: false, reason: "price" };
    const p = Number(rec.price_default_ar);
    if (!Number.isFinite(p) || p < 0 || p > CLIENT_MAX_MONEY) return { ok: false, reason: "price" };
    price = Math.round(p);
  }
  let byType: Record<string, number> | undefined;
  if (!none(rec.price_by_type)) {
    const src = rec.price_by_type;
    if (typeof src !== "object" || Array.isArray(src)) return { ok: false, reason: "price_by_type" };
    const entries = Object.entries(src);
    if (entries.length > CLIENT_MAX_TYPES) return { ok: false, reason: "price_by_type" };
    byType = {};
    for (const [k, v] of entries) {
      const key = String(k).trim().slice(0, 40);
      const p = numIn(v) ? Number(v) : NaN; // un prix vide (« ») n'est pas 0 : il est refusé
      if (!key || CLIENT_BAD_KEYS.includes(key) || !Number.isFinite(p) || p < 0 || p > CLIENT_MAX_MONEY) return { ok: false, reason: "price_by_type" };
      byType[key] = Math.round(p);
    }
  }
  return {
    ok: true,
    save: {
      id: rec.id, name,
      contact_name: text(rec.contact_name, 80), phone: text(rec.phone, 40), email, address: text(rec.address, 200), note: text(rec.note, 500),
      ...(terms !== undefined ? { payment_terms_days: terms } : {}),
      ...(price !== undefined ? { price_default_ar: price } : {}),
      ...(byType !== undefined && Object.keys(byType).length ? { price_by_type: byType } : {}),
      active: rec.active === false ? false : true,
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
    },
  };
}
/** Lien mission ou session → client : vide, ou un texte court. L'existence de la fiche est contrôlée dans sync. */
function cleanClientRef(v: unknown): { ok: true; id: string | null } | { ok: false } {
  if (v === undefined || v === null || v === "") return { ok: true, id: null };
  if (typeof v !== "string" || v.length > 80) return { ok: false };
  return { ok: true, id: v };
}
// ===== END CLIENTS =====

// ===== BEGIN HR (dossier du salarié : visible par l'admin et le salarié concerné seulement ; ce bloc est contrôlé par scripts/check-hr.ts) =====
// BEGIN HRCLEAN
const HR_CONTRACTS = ['permanent', 'fixed', 'trial', 'intern', 'freelance', 'other'];
const HR_MAX_DOCS = 10;
const HR_MAX_RATES = 50;
const HR_MAX_MONEY = 1_000_000_000_000;
const hrDate = (v: unknown): string | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  return v >= '1990-01-01' && v <= '2100-12-31' ? v : null;
};
/** Vérifie et nettoie un dossier salarié. Vide ou absent = « pas de dossier » (hr: null). Un champ faux refuse tout le dossier. */
function cleanHrFile(raw: any): { ok: true; hr: any } | { ok: false; reason: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, hr: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'hr' };
  const text = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
  const none = (v: unknown) => v === undefined || v === null || v === '';
  const out: any = {};
  const position = text(raw.position, 80);
  if (position) out.position = position;
  if (!none(raw.hire_date)) { const d = hrDate(raw.hire_date); if (!d) return { ok: false, reason: 'hire_date' }; out.hire_date = d; }
  if (!none(raw.contract_type)) {
    if (typeof raw.contract_type !== 'string' || !HR_CONTRACTS.includes(raw.contract_type)) return { ok: false, reason: 'contract_type' };
    out.contract_type = raw.contract_type;
  }
  if (!none(raw.contract_end)) {
    const d = hrDate(raw.contract_end);
    if (!d || (out.hire_date && d < out.hire_date)) return { ok: false, reason: 'contract_end' };
    out.contract_end = d;
  }
  if (!none(raw.trial_end)) {
    const d = hrDate(raw.trial_end);
    if (!d || (out.hire_date && d < out.hire_date)) return { ok: false, reason: 'trial_end' };
    out.trial_end = d;
  }
  if (!none(raw.emergency)) {
    const e = raw.emergency;
    if (typeof e !== 'object' || Array.isArray(e)) return { ok: false, reason: 'emergency' };
    const em: any = {};
    const name = text(e.name, 80), phone = text(e.phone, 40), relation = text(e.relation, 40);
    if (phone && !/^[0-9 +().-]{3,40}$/.test(phone)) return { ok: false, reason: 'emergency' };
    if (phone && !name) return { ok: false, reason: 'emergency' }; // un numéro sans nom ne sert à rien en urgence
    if (name) em.name = name;
    if (phone) em.phone = phone;
    if (relation) em.relation = relation;
    if (Object.keys(em).length) out.emergency = em;
  }
  if (!none(raw.documents)) {
    if (!Array.isArray(raw.documents) || raw.documents.length > HR_MAX_DOCS) return { ok: false, reason: 'documents' };
    const seen = new Set<string>();
    const docs: any[] = [];
    for (const d of raw.documents) {
      if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, reason: 'documents' };
      const id = text(d.id, 80), name = text(d.name, 80), url = typeof d.url === 'string' ? d.url.trim() : '';
      if (!id || !name || seen.has(id) || url.length > 500 || !/^https:\/\/[^\s<>"']+$/.test(url)) return { ok: false, reason: 'documents' };
      seen.add(id);
      const doc: any = { id, name, url };
      if (typeof d.added_at === 'string' && !isNaN(Date.parse(d.added_at))) doc.added_at = new Date(d.added_at).toISOString();
      docs.push(doc);
    }
    if (docs.length) out.documents = docs;
  }
  if (!none(raw.rate_history)) {
    if (!Array.isArray(raw.rate_history) || raw.rate_history.length > HR_MAX_RATES) return { ok: false, reason: 'rate_history' };
    const seen = new Set<string>();
    const rows: any[] = [];
    const money = (v: unknown): number | null => {
      if (!(typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''))) return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= HR_MAX_MONEY ? Math.round(n) : null;
    };
    for (const r of raw.rate_history) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, reason: 'rate_history' };
      const id = text(r.id, 80), date = hrDate(r.date), to = money(r.to_ar);
      if (!id || seen.has(id) || !date || to === null) return { ok: false, reason: 'rate_history' };
      seen.add(id);
      const row: any = { id, date, to_ar: to };
      if (!none(r.from_ar)) { const f = money(r.from_ar); if (f === null) return { ok: false, reason: 'rate_history' }; row.from_ar = f; }
      const reason = text(r.reason, 200);
      if (reason) row.reason = reason;
      rows.push(row);
    }
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
    if (rows.length) out.rate_history = rows;
  }
  return { ok: true, hr: Object.keys(out).length ? out : null };
}
// END HRCLEAN
// ===== END HR =====

// ===== BEGIN LEAVES (congés : le salarié ne crée et n'annule que SA demande, l'admin décide ; ce bloc est contrôlé par scripts/check-leaves.ts) =====
// BEGIN LEAVECLEAN
const LV_TYPES = ['paid', 'unpaid', 'sick', 'other'];
const LV_STATUS = ['pending', 'approved', 'rejected', 'cancelled'];
const LV_MAX_SPAN = 90;
const lvDate = (v: unknown): string | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  return v >= '2000-01-01' && v <= '2100-12-31' ? v : null;
};
const lvShift = (v: string, n: number): string => { const d = new Date(v + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Jours ouvrés de `start` à `end` compris. perWeek = jours travaillés par semaine (Conditions) : 6 (défaut, dimanche = repos), 5 (samedi aussi), 7 (aucun repos) ; 0 ou faux = 6. Limité à l'année `year` si fourni. */
function leaveWorkingDays(start: string, end: string, perWeek: number, year?: number): number {
  const pw = perWeek === 5 || perWeek === 7 ? perWeek : 6;
  let n = 0, d = start, guard = 0;
  while (d <= end && guard++ < 400) {
    const dow = new Date(d + 'T00:00:00Z').getUTCDay(); // 0 = dimanche, 6 = samedi
    const off = pw === 7 ? false : pw === 6 ? dow === 0 : dow === 0 || dow === 6;
    if (!off && (year === undefined || Number(d.slice(0, 4)) === year)) n++;
    d = lvShift(d, 1);
  }
  return n;
}
/** Jours de congé PAYÉ déjà pris ou demandés (acceptés ou en attente) pendant l'année `year`, sans la demande `exceptId`. */
function leavePaidUsed(others: any[], year: number, perWeek: number, exceptId: string): number {
  let used = 0;
  for (const o of others || []) {
    if (!o || o.id === exceptId || o.type !== 'paid' || (o.status !== 'approved' && o.status !== 'pending')) continue;
    if (!lvDate(o.start_date) || !lvDate(o.end_date)) continue;
    used += leaveWorkingDays(o.start_date, o.end_date, perWeek, year);
  }
  return used;
}
/**
 * Vérifie une demande de congé et applique le changement demandé. Le serveur ne fait jamais confiance au navigateur.
 * actor : { id, name, admin } (admin = responsable). ctx : { today, allowance (jours par an, 0 = pas de solde), perWeek, others (les autres demandes du même salarié) }.
 * Création : le salarié ne crée que SA demande « en attente » ; l'admin peut créer pour un salarié (en attente ou déjà acceptée). Dates, type et motif ne changent plus après la création.
 * Changement d'état : en attente → acceptée / refusée (admin ; refus = motif de 3 caractères ou plus) ; en attente → annulée (le salarié ou l'admin) ;
 * acceptée → annulée (le salarié seulement si le congé n'a pas commencé ; l'admin avec un motif). Refusée et annulée ne changent plus.
 */
function cleanLeave(rec: any, existing: any, actor: { id: string; name: string; admin: boolean }, now: string, ctx: { today: string; allowance: number; perWeek: number; others: any[] }): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec) || typeof rec.id !== 'string' || !rec.id || rec.id.length > 80) return { ok: false, reason: 'id' };
  const text = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
  const status = typeof rec.status === 'string' && LV_STATUS.includes(rec.status) ? rec.status : null;
  if (!status) return { ok: false, reason: 'status' };
  if (!existing) {
    const empId = actor.admin ? (typeof rec.employee_id === 'string' ? rec.employee_id : '') : actor.id;
    if (!empId || empId.length > 80) return { ok: false, reason: 'employee' };
    if (!actor.admin && rec.employee_id !== actor.id) return { ok: false, reason: 'employee' };
    if (!actor.admin && status !== 'pending') return { ok: false, reason: 'status' };
    if (actor.admin && status !== 'pending' && status !== 'approved') return { ok: false, reason: 'status' };
    if (typeof rec.type !== 'string' || !LV_TYPES.includes(rec.type)) return { ok: false, reason: 'type' };
    const start = lvDate(rec.start_date), end = lvDate(rec.end_date);
    if (!start || !end || end < start) return { ok: false, reason: 'dates' };
    if (lvShift(start, LV_MAX_SPAN) < end) return { ok: false, reason: 'span' };
    if (start < lvShift(ctx.today, -30)) return { ok: false, reason: 'past' }; // au plus 30 jours en arrière (maladie déclarée en retard)
    if (start > lvShift(ctx.today, 365)) return { ok: false, reason: 'future' };
    const days = leaveWorkingDays(start, end, ctx.perWeek);
    if (days < 1) return { ok: false, reason: 'no_working_day' };
    for (const o of ctx.others || []) {
      if (o && o.id !== rec.id && (o.status === 'pending' || o.status === 'approved') && lvDate(o.start_date) && lvDate(o.end_date) && o.start_date <= end && start <= o.end_date) return { ok: false, reason: 'overlap' };
    }
    if (rec.type === 'paid' && ctx.allowance > 0) {
      for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
        const want = leaveWorkingDays(start, end, ctx.perWeek, y);
        if (want > 0 && leavePaidUsed(ctx.others, y, ctx.perWeek, rec.id) + want > ctx.allowance) return { ok: false, reason: 'balance' };
      }
    }
    const reason = text(rec.reason, 300);
    const save: any = { id: rec.id, employee_id: empId, employee_name: text(actor.admin ? (rec.employee_name || '') : actor.name, 80), type: rec.type, start_date: start, end_date: end, days, status, created_by: actor.id, created_at: now, updated_at: now };
    if (reason) save.reason = reason;
    if (status === 'approved') { save.decided_by = actor.id; save.decided_at = now; }
    return { ok: true, save };
  }
  // Modification d'une demande qui existe : seul l'état peut changer.
  if (!actor.admin && existing.employee_id !== actor.id) return { ok: false, reason: 'forbidden' };
  if (status === existing.status) return { ok: true, save: existing }; // rien ne change (les autres champs envoyés sont ignorés)
  const decision = text(rec.decision_reason, 300);
  const from = existing.status;
  const started = lvDate(existing.start_date) !== null && existing.start_date <= ctx.today;
  let allowed = false;
  if (from === 'pending' && status === 'approved') allowed = actor.admin;
  else if (from === 'pending' && status === 'rejected') { allowed = actor.admin; if (allowed && decision.length < 3) return { ok: false, reason: 'decision_reason' }; }
  else if (from === 'pending' && status === 'cancelled') allowed = true;
  else if (from === 'approved' && status === 'cancelled') {
    allowed = actor.admin || !started;
    if (actor.admin && decision.length < 3) return { ok: false, reason: 'decision_reason' };
  }
  if (!allowed) return { ok: false, reason: 'transition' };
  if (status === 'approved') {
    const start = existing.start_date, end = existing.end_date;
    for (const o of ctx.others || []) {
      if (o && o.id !== existing.id && o.status === 'approved' && lvDate(o.start_date) && lvDate(o.end_date) && o.start_date <= end && start <= o.end_date) return { ok: false, reason: 'overlap' };
    }
    if (existing.type === 'paid' && ctx.allowance > 0) {
      for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
        const want = leaveWorkingDays(start, end, ctx.perWeek, y);
        if (want > 0 && leavePaidUsed(ctx.others, y, ctx.perWeek, existing.id) + want > ctx.allowance) return { ok: false, reason: 'balance' };
      }
    }
  }
  const save: any = { ...existing, status, updated_at: now };
  if (actor.admin && (status === 'approved' || status === 'rejected' || status === 'cancelled')) {
    save.decided_by = actor.id; save.decided_at = now;
    if (decision) save.decision_reason = decision; else delete save.decision_reason;
  }
  if (!actor.admin && status === 'cancelled') { save.decided_by = actor.id; save.decided_at = now; delete save.decision_reason; }
  return { ok: true, save };
}
// END LEAVECLEAN
// ===== END LEAVES =====

// ===== BEGIN SHEETS (« Mes tableaux » : l'opérateur écrit et lit SES tableaux, l'admin lit tous ; ce bloc est contrôlé par scripts/check-sheets-shared.ts, copie de src/utils/sheets.ts) =====
const SHEET_MAX_CHARS = 1_500_000;
const SHEETS_MAX_RECORDS = 60;
const SHEET_LIMITS = { missionSheets: 400, sheetsPerPerson: 20, columns: 200, rows: 5000, cellLen: 500, title: 80, colName: 60, prefix: 12, digits: 8, rules: 20, options: 50 };
const SHEET_COLORS = ["red", "green", "amber", "blue"];
const SHEET_OPS = [">", "<", "=", "<>", "contains", "empty"];
const SHEET_TYPES = ["text", "number", "date", "list", "check", "code", "phone", "money", "time"];
const sheetClip = (v: unknown, n: number): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").slice(0, n);
const sheetChars = (s: unknown): number => { try { return JSON.stringify(s).length; } catch { return Infinity; } };
function cleanSheet(raw: unknown, now: string): any | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || r.id.length > 60) return null;
  const columns: any[] = [];
  const seen = new Set<string>();
  for (const c of Array.isArray(r.columns) ? r.columns.slice(0, SHEET_LIMITS.columns) : []) {
    if (!c || typeof c !== "object") continue;
    const x = c as Record<string, unknown>;
    const id = sheetClip(x.id, 60);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const type = SHEET_TYPES.includes(x.type as string) ? (x.type as string) : "text";
    const col: any = { id, name: sheetClip(x.name, SHEET_LIMITS.colName) || "Colonne", type };
    if (type === "list") col.options = (Array.isArray(x.options) ? x.options : []).map((o: unknown) => sheetClip(o, 60)).filter(Boolean).slice(0, SHEET_LIMITS.options);
    if (x.required === true) col.required = true;
    if (x.unique === true) col.unique = true;
    if (type === "code") { const pf = sheetClip(x.prefix, SHEET_LIMITS.prefix).trim(); if (pf) col.prefix = pf; const dg = Number(x.digits); if (Number.isInteger(dg) && dg >= 1 && dg <= SHEET_LIMITS.digits) col.digits = dg; }
    if (x.repeat === true) col.repeat = true;
    if (typeof x.deleted_at === "string") col.deleted_at = x.deleted_at.slice(0, 40);
    columns.push(col);
  }
  const rows: any[] = [];
  const rowIds = new Set<string>();
  for (const w of Array.isArray(r.rows) ? r.rows.slice(0, SHEET_LIMITS.rows) : []) {
    if (!w || typeof w !== "object") continue;
    const x = w as Record<string, unknown>;
    const id = sheetClip(x.id, 60);
    if (!id || rowIds.has(id)) continue;
    rowIds.add(id);
    const cells: Record<string, string> = {};
    if (x.cells && typeof x.cells === "object") for (const c of columns) { const v = (x.cells as Record<string, unknown>)[c.id]; const t = sheetClip(v, SHEET_LIMITS.cellLen); if (t !== "") cells[c.id] = t; }
    const row: any = { id, cells };
    if (typeof x.deleted_at === "string") row.deleted_at = x.deleted_at.slice(0, 40);
    rows.push(row);
  }
  const rules: any[] = [];
  for (const q of Array.isArray(r.rules) ? r.rules.slice(0, SHEET_LIMITS.rules) : []) {
    if (!q || typeof q !== "object") continue;
    const x = q as Record<string, unknown>;
    if (!seen.has(sheetClip(x.col, 60)) || !SHEET_OPS.includes(x.op as string) || !SHEET_COLORS.includes(x.color as string)) continue;
    rules.push({ id: sheetClip(x.id, 60) || `r${rules.length + 1}`, col: sheetClip(x.col, 60), op: x.op, value: sheetClip(x.value, 100), color: x.color });
  }
  const s: any = {
    id: r.id, title: sheetClip(r.title, SHEET_LIMITS.title) || "Sans titre", columns, rows, rules,
    created_at: sheetClip(r.created_at, 40) || now, updated_at: sheetClip(r.updated_at, 40) || now,
  };
  if (typeof r.deleted_at === "string") s.deleted_at = r.deleted_at.slice(0, 40);
  if (typeof r.owner_id === "string" && r.owner_id) s.owner_id = r.owner_id.slice(0, 60);
  if (typeof r.owner_name === "string" && r.owner_name) s.owner_name = r.owner_name.slice(0, 80);
  if (typeof r.post_id === "string" && r.post_id) s.post_id = r.post_id.slice(0, 60);
  return s;
}
/** Écriture d'un tableau : opérateur seulement, jamais celui d'un autre ; le propriétaire est celui qui écrit. `counts` = ses tableaux PERSONNELS déjà au serveur (hors celui-ci, hors tableaux de mission) ; `counts.mission` = ses tableaux de mission déjà au serveur.
 *  Tableau de mission (M18.6, `post_id`) : l'identifiant est imposé (`sp-` + id de la session, donc UN seul par session), la session doit être la SIENNE (`post`), le lien ne change jamais et ne s'ajoute jamais après coup ; ces tableaux ont leur propre limite (400) et ne comptent pas dans les 20 tableaux personnels. */
function cleanSheetWrite(rec: any, existing: any, me: { id: string; name: string; role: string }, now: string, counts: { active: number; total: number; mission?: number }, post?: { employee_id?: unknown } | null): { ok: true; save: any } | { ok: false; reason: string } {
  if (me.role !== "employee") return { ok: false, reason: "forbidden" };
  if (existing && existing.owner_id !== me.id) return { ok: false, reason: "forbidden" };
  const s = cleanSheet(rec, now);
  if (!s) return { ok: false, reason: "format" };
  if (existing && typeof existing.post_id === "string" && existing.post_id) s.post_id = existing.post_id;
  else if (existing) delete s.post_id;
  if (s.post_id) {
    if (s.id !== "sp-" + s.post_id) return { ok: false, reason: "post" };
    if (!existing && (!post || String(post.employee_id || "") !== me.id)) return { ok: false, reason: "post" };
  }
  s.owner_id = me.id;
  s.owner_name = String(me.name || "").slice(0, 80);
  if (existing && typeof existing.created_at === "string") s.created_at = existing.created_at;
  if (sheetChars(s) > SHEET_MAX_CHARS) return { ok: false, reason: "size" };
  if (s.post_id) {
    if (!existing && (counts.mission || 0) >= SHEET_LIMITS.missionSheets) return { ok: false, reason: "limit" };
    return { ok: true, save: s };
  }
  if (!existing) {
    if (counts.total >= SHEETS_MAX_RECORDS) return { ok: false, reason: "limit" };
    if (!s.deleted_at && counts.active >= SHEET_LIMITS.sheetsPerPerson) return { ok: false, reason: "limit" };
  } else if (!s.deleted_at && existing.deleted_at && counts.active >= SHEET_LIMITS.sheetsPerPerson) return { ok: false, reason: "limit" };
  return { ok: true, save: s };
}
// ===== END SHEETS =====

// ===== BEGIN REVIEWS (évaluations : le responsable écrit, le salarié lit les fiches partagées et accuse lecture ; ce bloc est contrôlé par scripts/check-reviews.ts) =====
// BEGIN REVIEWCLEAN
const RV_BADGES = ['quality', 'punctuality', 'regularity', 'rendement', 'versatility', 'rookie'];
const RV_MAX_SPAN = 400;
const rvDate = (v: unknown): string | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  return v >= '2000-01-01' && v <= '2100-12-31' ? v : null;
};
const rvText = (v: unknown, max: number): string => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
const rvPct = (v: unknown): number | null | undefined => { // undefined = invalide, null = vide
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) return undefined;
  return Math.round(v);
};
function rvSnapshot(raw: any): { ok: true; snap: any } | { ok: false } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
  const score = rvPct(raw.score), rate = rvPct(raw.rate);
  const c = raw.components && typeof raw.components === 'object' && !Array.isArray(raw.components) ? raw.components : null;
  if (score === undefined || rate === undefined || !c) return { ok: false };
  const comps: any = {};
  for (const k of ['quality', 'volume', 'punctuality', 'regularity']) { const x = rvPct(c[k]); if (x === undefined) return { ok: false }; comps[k] = x; }
  if (!Array.isArray(raw.badges) || raw.badges.length > RV_BADGES.length) return { ok: false };
  const seen = new Set<string>();
  const badges: any[] = [];
  for (const b of raw.badges) {
    if (!b || typeof b !== 'object' || !RV_BADGES.includes(b.id) || seen.has(b.id) || !(b.level === 1 || b.level === 2 || b.level === 3)) return { ok: false };
    seen.add(b.id); badges.push({ id: b.id, level: b.level });
  }
  const cnt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null);
  const done = cnt(raw.done), decided = cnt(raw.decided);
  if (done === null || decided === null || typeof raw.taken_at !== 'string' || isNaN(Date.parse(raw.taken_at))) return { ok: false };
  return { ok: true, snap: { score, components: comps, badges, done, decided, rate, taken_at: new Date(raw.taken_at).toISOString() } };
}
/**
 * Vérifie une fiche d'évaluation et applique le changement. Le serveur ne fait jamais confiance au navigateur.
 * actor : { id, admin }. Le responsable crée et modifie ; il ne repasse jamais une fiche partagée en brouillon.
 * Après partage : la période et la photo des scores sont figées ; tout changement de ce que le salarié voit (objectifs, forces, commentaires, note) efface son « lu ».
 * Le salarié ne peut qu'accuser lecture (« lu ») de SA fiche partagée ; une fois lu, cela ne s'annule pas.
 */
function cleanReview(rec: any, existing: any, actor: { id: string; admin: boolean }, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec) || typeof rec.id !== 'string' || !rec.id || rec.id.length > 80) return { ok: false, reason: 'id' };
  if (!actor.admin) {
    if (!existing || existing.employee_id !== actor.id || existing.status !== 'shared') return { ok: false, reason: 'forbidden' };
    if (existing.acknowledged_at || !rec.acknowledged_at) return { ok: true, save: existing }; // rien d'autre ne change : tout autre champ envoyé est ignoré
    return { ok: true, save: { ...existing, acknowledged_at: now, acknowledged_by: actor.id, updated_at: now } };
  }
  const status = rec.status === 'draft' || rec.status === 'shared' ? rec.status : null;
  if (!status) return { ok: false, reason: 'status' };
  if (existing && existing.status === 'shared' && status === 'draft') return { ok: false, reason: 'transition' };
  if (existing && rec.employee_id !== undefined && rec.employee_id !== existing.employee_id) return { ok: false, reason: 'employee' };
  const empId = existing ? existing.employee_id : (typeof rec.employee_id === 'string' ? rec.employee_id : '');
  if (!empId || empId.length > 80) return { ok: false, reason: 'employee' };
  const frozen = !!existing && existing.status === 'shared'; // période et photo figées après partage
  let start = frozen ? existing.period_start : rvDate(rec.period_start), end = frozen ? existing.period_end : rvDate(rec.period_end);
  if (!start || !end || end < start) return { ok: false, reason: 'period' };
  if (Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z') > RV_MAX_SPAN * 86400000) return { ok: false, reason: 'period' };
  if (!Array.isArray(rec.objectives) || rec.objectives.length > 10) return { ok: false, reason: 'objectives' };
  const seen = new Set<string>();
  const objectives: any[] = [];
  for (const o of rec.objectives) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, reason: 'objectives' };
    const id = rvText(o.id, 80), text = rvText(o.text, 200);
    if (!id || !text || seen.has(id)) return { ok: false, reason: 'objectives' };
    seen.add(id);
    objectives.push(o.done === true ? { id, text, done: true } : { id, text });
  }
  let rating: number | undefined;
  if (rec.rating !== undefined && rec.rating !== null && rec.rating !== '') {
    if (typeof rec.rating !== 'number' || !Number.isInteger(rec.rating) || rec.rating < 1 || rec.rating > 5) return { ok: false, reason: 'rating' };
    rating = rec.rating;
  }
  let snapshot = existing ? existing.snapshot : undefined;
  if (!frozen && rec.snapshot !== undefined && rec.snapshot !== null) {
    const sv = rvSnapshot(rec.snapshot);
    if (!sv.ok) return { ok: false, reason: 'snapshot' };
    snapshot = sv.snap;
  }
  const strengths = rvText(rec.strengths, 1000), comments = rvText(rec.comments, 2000), improvements = rvText(rec.improvements, 1000);
  const save: any = {
    id: rec.id, employee_id: empId, employee_name: rvText(existing ? existing.employee_name : rec.employee_name, 80), period_start: start, period_end: end, status, objectives,
    created_by: existing ? existing.created_by : actor.id, created_at: existing ? existing.created_at : now, updated_at: now,
  };
  if (strengths) save.strengths = strengths;
  if (comments) save.comments = comments;
  if (improvements) save.improvements = improvements;
  if (rating !== undefined) save.rating = rating;
  if (snapshot) save.snapshot = snapshot;
  if (status === 'shared') save.shared_at = existing && existing.shared_at ? existing.shared_at : now;
  if (existing && existing.acknowledged_at) {
    const visible = (r: any) => JSON.stringify([r.objectives || [], r.strengths || '', r.comments || '', r.rating ?? null]);
    if (visible(existing) === visible(save)) { save.acknowledged_at = existing.acknowledged_at; save.acknowledged_by = existing.acknowledged_by; } // sinon : le salarié relit
  }
  return { ok: true, save };
}
// END REVIEWCLEAN
// ===== END REVIEWS =====

// ===== BEGIN ACCOUNTING (comptabilité : écritures à partie double ; ce bloc est contrôlé par scripts/check-accounting-server.ts) =====
// (L'ACCT — règles pures — est maintenant dans accounting.ts ; importé tout en haut du fichier.)

/** Clé opaque d'une pièce de paie ou d'avance : le Comptable lit les écritures mais ne doit pas pouvoir remonter à un salarié (l'identifiant d'une fiche contient celui du salarié). */
async function acctKey(id: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`df-acct:${id}`));
  return Array.from(new Uint8Array(d)).slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}
const acctFail = (res: any, msg: string, code = 400) => res.status(code).json({ error: msg });

/** Clôture en cours (lue À CHAQUE FOIS dans la base, jamais dans le cache) : { through, log }. Écrite seulement par la route accounting-close. */
async function acctCloseState(): Promise<{ through: string; log: any[]; rec: any }> {
  const { data } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  const rec: any = (data as any)?.data || {};
  const c = rec.acct_close || {};
  return { through: typeof c.through === 'string' && ACCT.isMonthEnd(c.through) ? c.through : '', log: Array.isArray(c.log) ? c.log : [], rec };
}
const ACCT_CLOSE_REASON: Record<string, string> = {
  date: 'La clôture se fait à une fin de mois (exemple : 2026-10-31).', future: 'On ne peut pas clôturer une période qui n\'est pas encore finie.', already: 'Cette période est déjà close.',
  nothing: 'Aucune période n\'est close.', reason: 'Écris un motif (3 caractères au moins).', later: 'Pour rouvrir, choisis une date plus ancienne que la clôture actuelle.',
};

/** Génère les écritures de toutes les pièces (factures, avoirs, argent, paie, avances). Idempotent : une écriture qui existe déjà n'est ni refaite ni modifiée. Réservé à l'admin et au Comptable. */
async function accountingSync(_req: any, res: any, me: any) {
  const [invoices, cash, slipRows, advRows] = await Promise.all([
    fetchAll((a, b) => sb.from(T.invoices).select('id, data').order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(T.cash).select('id, data').order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(PAYROLL).select('id, data').eq('data->>kind', 'slip').order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(T.advances).select('id, data').eq('data->>status', 'approved').order('id', { ascending: true }).range(a, b)),
  ]);
  const keys = new Map<string, string>();
  for (const r of [...slipRows, ...advRows]) keys.set(String(r.data?.id ?? r.id), await acctKey(String(r.data?.id ?? r.id)));
  const built = ACCT.buildEntries({
    invoices: invoices.map((r: any) => r.data), cash: cash.map((r: any) => r.data),
    slips: slipRows.map((r: any) => r.data), advances: advRows.map((r: any) => r.data),
  }, (id: string) => keys.get(id) || id);
  let created = 0, existing = 0;
  const closed = (await acctCloseState()).through;
  if (closed) { // une pièce datée dans une période close n'est PAS écrite (elle est signalée)
    const keep = built.entries.filter((e: any) => e.date > closed);
    for (const e of built.entries) if (e.date <= closed) built.skipped.push({ type: String(e.source?.type || 'entry'), id: String(e.source?.id || e.id), reason: 'closed' });
    built.entries = keep;
  }
  for (let i = 0; i < built.entries.length; i += 200) {
    const { data, error } = await sb.rpc('df_post_entries', { p_entries: built.entries.slice(i, i + 200), p_by: me.id });
    if (error) return acctFail(res, "Impossible d'enregistrer les écritures : " + error.message, 500);
    created += Number(data?.created) || 0; existing += Number(data?.existing) || 0;
  }
  await auditLog(me, 'accounting_sync', { type: 'entries', id: 'sync', label: 'Écritures' }, `${created} créée(s), ${existing} déjà là, ${built.skipped.length} pièce(s) refusée(s)`);
  // les pièces refusées de paie ou d'avance sont citées par leur clé opaque, jamais par l'identifiant du salarié
  const skipped = built.skipped.map((x: any) => ({ type: x.type, id: /^(slip|advance)/.test(x.type) ? (keys.get(x.id) || 'x') : x.id, reason: x.reason }));
  return res.json({ ok: true, created, existing, total: built.entries.length, skipped });
}

/** Saisie manuelle d'une écriture (capital, report à nouveau, opérations diverses…). Vérifiée comme toutes les autres. Réservé à l'admin et au Comptable. */
async function accountingPost(req: any, res: any, me: any) {
  const b = req.body || {};
  const id = `je-manual-${newDocId('m')}`;
  const v = ACCT.cleanEntry({ id, date: b.date, journal: b.journal, ref: b.ref, label: b.label, lines: b.lines, source: { type: 'manual', id } }, (await acctCloseState()).through);
  if (!v.ok) return acctFail(res, `Écriture refusée (${v.reason}).`, 400);
  const { data, error } = await sb.rpc('df_post_entries', { p_entries: [v.entry], p_by: me.id });
  if (error) return acctFail(res, "Impossible d'enregistrer l'écriture : " + error.message, 500);
  await auditLog(me, 'accounting_post', { type: 'entries', id, label: v.entry.label }, `${v.entry.date} ${v.entry.journal}`);
  return res.json({ ok: true, id, created: Number(data?.created) || 0 });
}

/** Contre-passation (annulation) : réservée à l'admin. Motif de 3 caractères au moins, date jamais avant l'écriture. L'originale n'est jamais modifiée sauf la marque « annulée par ». */
async function accountingReverse(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const id = String(req.body?.id || ''), reason = String(req.body?.reason || '').replace(/[<>]/g, '').trim().slice(0, 150), date = String(req.body?.date || '');
  if (!id) return acctFail(res, 'Écriture manquante.');
  if (reason.length < 3) return acctFail(res, "Écris un motif (3 caractères au moins).");
  const { data: row } = await sb.from(T.entries).select('data').eq('id', id).maybeSingle();
  if (!row) return acctFail(res, "Cette écriture n'existe pas.", 404);
  const orig = row.data as any;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < orig.date) return acctFail(res, "Date incorrecte (pas avant l'écriture annulée).");
  const rev = ACCT.reverseEntry(orig, date, `${id}-rev`);
  rev.label = `${rev.label} (${reason})`.slice(0, 200);
  const v = ACCT.cleanEntry(rev, (await acctCloseState()).through);
  if (!v.ok) return acctFail(res, `Annulation refusée (${v.reason}).`);
  const { data, error } = await sb.rpc('df_reverse_entry', { p_id: id, p_rev: v.entry, p_by: me.id });
  if (error) {
    const m = String(error.message || '');
    if (m.includes('already_reversed')) return acctFail(res, 'Cette écriture est déjà annulée.', 409);
    if (m.includes('is_reversal')) return acctFail(res, "Une annulation ne s'annule pas : saisis une nouvelle écriture.", 409);
    if (m.includes('not_found')) return acctFail(res, "Cette écriture n'existe pas.", 404);
    return acctFail(res, "Impossible d'annuler l'écriture : " + m, 500);
  }
  await auditLog(me, 'accounting_reverse', { type: 'entries', id, label: orig.label }, reason);
  return res.json({ ok: true, ...data });
}
/** Clôture et réouverture d'une période (admin seulement). Clôturer = on n'écrit plus à cette date ni avant ; au 31 décembre, le résultat de l'exercice est reporté au compte 110. Rouvrir demande un motif et annule les reports à nouveau des exercices rouverts. Tout est noté dans le journal. */
async function accountingClose(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const b = req.body || {};
  const cur = await acctCloseState();
  const now = new Date().toISOString();
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); // jour de Madagascar (UTC+3)
  const who = { by: String(me.id), by_name: String(me.name || me.username || '').slice(0, 80) };
  const save = async (through: string, entry: any) => {
    const log = [...cur.log, entry].slice(-100);
    const { error } = await sb.from(T.settings).update({ data: { ...cur.rec, acct_close: { through, log } }, updated_at: now }).eq('id', 'general');
    stCache = null;
    return error;
  };
  const { data: rows, error: rerr } = await sb.from(T.entries).select('id, data').order('id', { ascending: true });
  if (rerr) return acctFail(res, 'Lecture des écritures impossible.', 500);
  const all: any[] = (rows || []).map((r: any) => r.data);
  if (b.action === 'close') {
    const through = String(b.through || '');
    const p = ACCT.planClose(cur.through, through, today);
    if (!p.ok) return acctFail(res, ACCT_CLOSE_REASON[p.reason] || 'Clôture refusée.');
    let posted = 0;
    if (p.yearEnd) {
      const n = all.filter((e: any) => e.source?.type === 'closing' && e.source?.id === through && !e.reversal_of).length;
      const ce = ACCT.closingEntry(all, `${through.slice(0, 4)}-01-01`, through, `je-closing-${through}-${n + 1}`);
      if (ce) {
        const v = ACCT.cleanEntry(ce, cur.through);
        if (!v.ok) return acctFail(res, `Report à nouveau refusé (${v.reason}).`);
        const { error } = await sb.rpc('df_post_entries', { p_entries: [v.entry], p_by: me.id });
        if (error) return acctFail(res, "Impossible d'écrire le report à nouveau : " + error.message, 500);
        posted = 1;
      }
    }
    const err = await save(through, { at: now, ...who, action: 'close', through });
    if (err) return acctFail(res, "Impossible d'enregistrer la clôture : " + err.message, 500);
    await auditLog(me, 'accounting_close', { type: 'entries', id: through, label: 'Clôture' }, `jusqu'au ${through}${posted ? ' (report à nouveau passé)' : ''}`);
    return res.json({ ok: true, through, carried: posted });
  }
  if (b.action === 'reopen') {
    const through = b.through === undefined || b.through === null ? '' : String(b.through);
    const reason = String(b.reason ?? '').replace(/[<>]/g, '').trim().slice(0, 150);
    const p = ACCT.planReopen(cur.through, through, reason);
    if (!p.ok) return acctFail(res, ACCT_CLOSE_REASON[p.reason] || 'Réouverture refusée.');
    // Les reports à nouveau des exercices rouverts sont annulés d'abord (si la suite échoue, la période reste close : c'est le côté prudent).
    let undone = 0;
    for (const e of all.filter((x: any) => x.source?.type === 'closing' && !x.reversal_of && !x.reversed_by && x.date > through)) {
      const rev = ACCT.reverseEntry(e, e.date, `${e.id}-rev`);
      rev.label = `${rev.label} (réouverture : ${reason})`.slice(0, 200);
      const v = ACCT.cleanEntry(rev, through);
      if (!v.ok) return acctFail(res, `Annulation du report à nouveau refusée (${v.reason}).`);
      const { error } = await sb.rpc('df_reverse_entry', { p_id: e.id, p_rev: v.entry, p_by: me.id });
      if (error) return acctFail(res, "Impossible d'annuler le report à nouveau : " + error.message, 500);
      undone++;
    }
    const err = await save(through, { at: now, ...who, action: 'reopen', through, reason });
    if (err) return acctFail(res, "Impossible d'enregistrer la réouverture : " + err.message, 500);
    await auditLog(me, 'accounting_reopen', { type: 'entries', id: through || 'tout', label: 'Réouverture' }, `${through ? `jusqu'au ${through}` : 'tout rouvert'} · ${reason}${undone ? ` · ${undone} report(s) à nouveau annulé(s)` : ''}`);
    return res.json({ ok: true, through, undone });
  }
  return acctFail(res, 'Action inconnue.');
}
// ===== END ACCOUNTING =====

// ===== BEGIN MISSIONS (date limite et priorité d'une mission : le serveur revérifie ; ce bloc est contrôlé par scripts/check-deadlines.ts) =====
const MISSION_PRIORITIES = ['Normale', 'Haute', 'Urgente'];
const isRealMissionDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
function cleanMissionDeadline(c: any): { ok: true; save: any } | { ok: false; reason: string } {
  const save: any = { ...c };
  const date = save.due_date === undefined || save.due_date === null ? '' : save.due_date;
  const time = save.due_time === undefined || save.due_time === null ? '' : save.due_time;
  const prio = save.priority === undefined || save.priority === null || save.priority === '' ? 'Normale' : save.priority;
  if (typeof prio !== 'string' || !MISSION_PRIORITIES.includes(prio)) return { ok: false, reason: 'mission_priority' };
  if (date !== '' && !isRealMissionDate(date)) return { ok: false, reason: 'mission_date' };
  if (time !== '' && !(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return { ok: false, reason: 'mission_time' };
  if (date === '' && time !== '') return { ok: false, reason: 'mission_time' };
  save.priority = prio;
  if (date === '') delete save.due_date; else save.due_date = date;
  if (time === '') delete save.due_time; else save.due_time = time;
  return { ok: true, save };
}
// Modèles de mission (M6.2) : nom, titre, type, consigne, justificatif. Mêmes règles que src/utils/missionTemplates.ts (contrôlé par scripts/check-templates.ts).
const TPL_PROOFS = ['type', 'none', 'photo', 'note', 'both'];
const tplClean = (v: unknown, max: number): string => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
function cleanMissionTemplates(list: unknown): any[] {
  if (!Array.isArray(list)) return [];
  const out: any[] = [];
  const ids = new Set<string>();
  for (const raw of list) {
    if (out.length >= 30) break;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    if (Object.keys(raw).some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) continue;
    const d: any = raw;
    if (['name', 'title', 'post_type', 'description', 'id'].some((k) => d[k] !== undefined && d[k] !== null && typeof d[k] !== 'string')) continue;
    const name = tplClean(d.name ?? '', 60);
    if (!name) continue;
    const proof = d.proof_mode === undefined || d.proof_mode === null || d.proof_mode === '' ? 'type' : d.proof_mode;
    if (typeof proof !== 'string' || !TPL_PROOFS.includes(proof)) continue;
    const id = tplClean(d.id ?? '', 40);
    if (!id || ids.has(id)) continue;
    if (out.some((o) => o.name.trim().toLowerCase() === name.toLowerCase())) continue;
    const title = tplClean(d.title ?? '', 80), type = tplClean(d.post_type ?? '', 40), desc = tplClean(d.description ?? '', 500);
    ids.add(id);
    out.push({ id, name, title, ...(type ? { post_type: type } : {}), ...(desc ? { description: desc } : {}), proof_mode: proof });
  }
  return out;
}
// Liste de tâches d'une mission (M6.3). Mêmes règles que src/utils/taskList.ts (contrôlé par scripts/check-tasks.ts).
const tkClean = (v: unknown, max: number): string => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const tkBad = (o: any) => Object.keys(o).some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype');
function cleanMissionTasks(c: any): { ok: true; save: any } | { ok: false; reason: string } {
  const save: any = { ...c };
  const list = save.tasks === undefined || save.tasks === null ? [] : save.tasks;
  if (!Array.isArray(list)) return { ok: false, reason: 'mission_tasks' };
  if (list.length > 20) return { ok: false, reason: 'mission_tasks' };
  if (save.tasks_required !== undefined && save.tasks_required !== null && typeof save.tasks_required !== 'boolean') return { ok: false, reason: 'mission_tasks' };
  const out: any[] = [];
  const ids = new Set<string>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || tkBad(raw)) return { ok: false, reason: 'mission_tasks' };
    if (typeof (raw as any).id !== 'string' || typeof (raw as any).text !== 'string') return { ok: false, reason: 'mission_tasks' };
    const id = tkClean((raw as any).id, 24), text = tkClean((raw as any).text, 120);
    if (!id || !text || ids.has(id)) return { ok: false, reason: 'mission_tasks' };
    ids.add(id);
    out.push({ id, text });
  }
  if (save.tasks_required === true && out.length === 0) return { ok: false, reason: 'mission_tasks' };
  if (out.length) save.tasks = out; else delete save.tasks;
  if (save.tasks_required === true) save.tasks_required = true; else delete save.tasks_required;
  return { ok: true, save };
}
/** Cases cochées d'une session : seulement les identifiants de la mission, sans doublon. `tasks` = liste de la mission. */
function cleanTasksDone(done: unknown, tasks: any[]): string[] {
  if (!Array.isArray(done)) return [];
  const set = new Set(done.filter((x) => typeof x === 'string'));
  return tasks.filter((t) => set.has(t.id)).map((t) => t.id);
}
/** Envoi de fin de mission par un opérateur : refusé si la mission exige tout coché et que ce n'est pas le cas. */
function tasksBlockSubmit(contract: any, done: unknown): boolean {
  if (!contract || contract.tasks_required !== true || !Array.isArray(contract.tasks) || contract.tasks.length === 0) return false;
  return cleanTasksDone(done, contract.tasks).length !== contract.tasks.length;
}
// ===== END MISSIONS =====

// ===== BEGIN DEEP_LINK (adresse exacte d'une notification externe ; ce bloc est contrôlé par scripts/check-deep-link.ts) =====
interface DeepLink { go: string; tab?: string; filter?: string; nav?: string; space?: string; sfilter?: string; product?: string; thread?: string }
const DL_VIEW = /^[a-z][a-z-]{0,29}$/;
const DL_ID = /^[A-Za-z0-9_:.-]{1,80}$/;
const DL_FIELDS: [keyof DeepLink, string][] = [["go", "go"], ["tab", "tab"], ["filter", "f"], ["nav", "nav"], ["space", "sp"], ["sfilter", "sf"], ["product", "pr"], ["thread", "th"]];
/** « /?go=<page>&nav=<élément>… » : l'appli ouvre la bonne page et fait clignoter l'élément. Pas de page valable = l'accueil. */
function deepLinkUrl(link: DeepLink): string {
  if (!link || typeof link.go !== "string" || !DL_VIEW.test(link.go)) return "/";
  const p = new URLSearchParams();
  for (const [k, q] of DL_FIELDS) { const v = (link as any)[k]; if (typeof v === "string" && (k === "go" ? DL_VIEW.test(v) : DL_ID.test(v))) p.set(q, v); }
  return `/?${p.toString()}`;
}
// ===== END DEEP_LINK =====
// ===== BEGIN PUSH (notifications : règles, chiffrement Web Push et signature VAPID ; ce bloc est contrôlé par scripts/check-push.ts) =====
// La partie « règles » est copiée de src/utils/pushRules.ts ; `npm run check:push` vérifie qu'elle donne les mêmes résultats que le site.
const isRealDate = isRealMissionDate;
const isRealTime = (s: unknown): boolean => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
type PushKind = 'start_ok' | 'end_ok' | 'refused' | 'due_24h' | 'due_1h' | 'late';
interface PushText { fr: { title: string; body: string }; en: { title: string; body: string } }
const pushCut = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

/** Texte d'une notification (les deux langues : l'appareil choisit selon sa langue). `m.title` = titre de la mission. */
function pushText(kind: PushKind, m: { post_number?: number; title?: string; reason?: string; due?: string }): PushText {
  const n = Number.isFinite(m.post_number) ? `#${m.post_number} ` : '';
  const t = pushCut(m.title, 60) || '—';
  const label = `${n}${t}`.trim();
  const reason = pushCut(m.reason, 120);
  switch (kind) {
    case 'start_ok': return { fr: { title: 'Début validé', body: `${label} : tu peux commencer.` }, en: { title: 'Start approved', body: `${label}: you can start.` } };
    case 'end_ok': return { fr: { title: 'Mission validée', body: `${label} a été validée.` }, en: { title: 'Mission approved', body: `${label} was approved.` } };
    case 'refused': return { fr: { title: 'Mission refusée', body: reason ? `${label} : ${reason}` : `${label} a été refusée.` }, en: { title: 'Mission refused', body: reason ? `${label}: ${reason}` : `${label} was refused.` } };
    case 'due_24h': return { fr: { title: 'Échéance dans moins de 24 h', body: `${label} est à rendre ${pushCut(m.due, 20)}.` }, en: { title: 'Due within 24 h', body: `${label} is due ${pushCut(m.due, 20)}.` } };
    case 'due_1h': return { fr: { title: 'Échéance dans moins d\'1 h', body: `${label} est à rendre ${pushCut(m.due, 20)}.` }, en: { title: 'Due within 1 h', body: `${label} is due ${pushCut(m.due, 20)}.` } };
    case 'late': return { fr: { title: 'Mission en retard', body: `${label} devait être rendue ${pushCut(m.due, 20)}.` }, en: { title: 'Mission late', body: `${label} was due ${pushCut(m.due, 20)}.` } };
  }
}

/** Moment limite en millisecondes : la date + l'heure (23:59 s'il n'y a pas d'heure), à l'heure de Madagascar (UTC+3). NaN si la date est fausse. */
function dueAtMs(due_date: unknown, due_time?: unknown): number {
  if (!isRealDate(due_date)) return NaN;
  const t = isRealTime(due_time) ? due_time : '23:59';
  return Date.parse(`${due_date}T${t}:00+03:00`);
}

interface ReminderContract { id: string; post_number: number; client_name: string; no_account?: boolean; due_date?: string; due_time?: string; initial_score: number; target_score: number; current_score?: number }
interface ReminderPost { employee_id: string; status: string; post_number?: number; client_name: string }
interface Reminder { key: string; kind: 'due_24h' | 'due_1h' | 'late'; contract_id: string; post_number: number; title: string; due: string; user_ids: string[]; admins: boolean }

const LATE_WINDOW_MS = 3 * 24 * 3600 * 1000; // un retard plus vieux que 3 jours n'est plus signalé (évite une avalanche au premier passage)

/**
 * Rappels à envoyer maintenant. Règles :
 *  - « dans moins de 24 h » (et plus d'1 h) et « dans moins d'1 h » (seulement si la mission a une heure) : prévient l'opérateur qui a une session ouverte sur la mission ;
 *  - « en retard » (jusqu'à 3 jours de retard) : l'opérateur et les responsables ;
 *  - une mission terminée, sans titre ou « sans compte » ne déclenche rien ;
 *  - la clé identifie rappel + échéance : changer la date limite remet le rappel à zéro.
 */
function dueReminders(contracts: ReminderContract[], posts: ReminderPost[], nowMs: number): Reminder[] {
  if (!Number.isFinite(nowMs)) return [];
  const out: Reminder[] = [];
  for (const c of Array.isArray(contracts) ? contracts : []) {
    if (!c || c.no_account || !String(c.client_name || '').trim()) continue;
    const at = dueAtMs(c.due_date, c.due_time);
    if (!Number.isFinite(at)) continue;
    if (c.target_score > c.initial_score && (c.current_score ?? c.initial_score) >= c.target_score) continue;
    const left = at - nowMs;
    let kind: Reminder['kind'] | null = null;
    if (left < 0) kind = -left <= LATE_WINDOW_MS ? 'late' : null;
    else if (isRealTime(c.due_time) && left <= 3600 * 1000) kind = 'due_1h';
    else if (left <= 24 * 3600 * 1000 && left > 3600 * 1000) kind = 'due_24h';
    else if (left <= 24 * 3600 * 1000 && !isRealTime(c.due_time)) kind = 'due_24h';
    if (!kind) continue;
    const users = [...new Set((Array.isArray(posts) ? posts : []).filter(p => p && (p.status === 'active' || p.status === 'pending_start') && (p.post_number === c.post_number || (!!c.client_name && p.client_name === c.client_name))).map(p => String(p.employee_id)))];
    const admins = kind === 'late';
    if (!users.length && !admins) continue;
    out.push({ key: `${c.id}:${kind}:${c.due_date}:${c.due_time || ''}`, kind, contract_id: c.id, post_number: c.post_number, title: String(c.client_name).trim(), due: `${(c.due_date as string).split('-').reverse().join('/')}${c.due_time ? ' ' + c.due_time : ''}`, user_ids: users, admins });
  }
  return out;
}

const B64U = /^[A-Za-z0-9_-]+$/;
/** Abonnement envoyé par un téléphone : adresse https, deux clés base64url de la bonne taille. Rend null si quelque chose est faux. */
function cleanPushSubscription(raw: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof r.endpoint === 'string' ? r.endpoint.trim() : '';
  if (endpoint.length < 20 || endpoint.length > 600 || !/^https:\/\/[^\s/]+\/\S*$/.test(endpoint)) return null;
  const k = r.keys && typeof r.keys === 'object' ? r.keys : null;
  if (!k || typeof k.p256dh !== 'string' || typeof k.auth !== 'string') return null;
  if (!B64U.test(k.p256dh) || k.p256dh.length !== 87 || !B64U.test(k.auth) || k.auth.length < 20 || k.auth.length > 24) return null;
  return { endpoint, p256dh: k.p256dh, auth: k.auth };
}

// ---- Chiffrement Web Push (RFC 8291, aes128gcm) et signature VAPID (RFC 8292) : WebCrypto, aucune dépendance ----
const b64uEnc = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
const b64uDec = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'base64url'));
const pushHmac = (key: Uint8Array, data: Uint8Array): Uint8Array => new Uint8Array(createHmac('sha256', key).update(data).digest());
const hkdfExpand = (prk: Uint8Array, info: Uint8Array, len: number): Uint8Array => pushHmac(prk, new Uint8Array([...info, 1])).slice(0, len);
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const concatBytes = (...parts: Uint8Array[]): Uint8Array => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** Corps chiffré d'une notification. `fixed` : valeurs imposées (seulement pour le contrôle avec l'exemple du standard). */
async function encryptPush(uaPublic: Uint8Array, authSecret: Uint8Array, plaintext: Uint8Array, fixed?: { asPrivate: Uint8Array; asPublic: Uint8Array; salt: Uint8Array }): Promise<Uint8Array> {
  const S = crypto.subtle;
  let priv: CryptoKey, asPublic: Uint8Array;
  if (fixed) {
    asPublic = fixed.asPublic;
    priv = await S.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64uEnc(asPublic.slice(1, 33)), y: b64uEnc(asPublic.slice(33, 65)), d: b64uEnc(fixed.asPrivate) }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } else {
    const kp = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    priv = kp.privateKey;
    asPublic = new Uint8Array(await S.exportKey('raw', kp.publicKey));
  }
  const uaKey = await S.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: uaKey }, priv, 256));
  const ikm = hkdfExpand(pushHmac(authSecret, secret), concatBytes(utf8('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = fixed ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  const prk = pushHmac(salt, ikm);
  const cek = hkdfExpand(prk, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdfExpand(prk, utf8('Content-Encoding: nonce\0'), 12);
  const aes = await S.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concatBytes(plaintext, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return concatBytes(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

/** Paire de clés VAPID (publique 65 octets, privée 32 octets, en base64url). */
async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const jwk: any = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { publicKey: b64uEnc(concatBytes(new Uint8Array([4]), b64uDec(jwk.x), b64uDec(jwk.y))), privateKey: jwk.d };
}

/** En-tête « Authorization » VAPID pour une adresse de service push. */
async function vapidHeader(endpoint: string, subject: string, publicKey: string, privateKey: string, nowSec: number): Promise<string> {
  const pub = b64uDec(publicKey);
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64uEnc(pub.slice(1, 33)), y: b64uEnc(pub.slice(33, 65)), d: privateKey }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64uEnc(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEnc(utf8(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${b64uEnc(sig)}, k=${publicKey}`;
}
// ===== END PUSH =====
// ===== BEGIN NOTIFY (notifications externes, partie 2a : textes, catégories ; ce bloc est contrôlé par scripts/check-push-events.ts) =====
type NotifyKind = "val_start" | "val_end" | "advance_new" | "advance_ok" | "advance_no" | "signup" | "reset" | "profile" | "security" | "message" | "access" | "news_new" | "news_pending" | "news_ok" | "news_no" | "news_comment" | "sheet_missing" | "news_reply";
const PUSH_CATS = ["missions", "validations", "advances", "security", "messages", "stock", "invoices", "news"] as const;
type PushCat = typeof PUSH_CATS[number];
const ncut = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
function notifyCat(kind: NotifyKind): PushCat {
  if (kind === "advance_ok" || kind === "advance_no") return "advances";
  if (kind === "security") return "security";
  if (kind === "message") return "messages";
  if (kind === "news_new" || kind === "news_ok" || kind === "news_no" || kind === "news_comment" || kind === "news_reply") return "news";
  return "validations"; // « news_pending » (publication à valider) reste avec les validations du responsable
}
/** Texte d'un push (les deux langues). Jamais de montant ni de contenu de message : un push s'affiche sur l'écran verrouillé. */
function notifyText(kind: NotifyKind, m: { name?: string; client?: string; reason?: string; group?: boolean; count?: number }): PushText {
  const name = ncut(m.name, 60) || "—";
  const client = ncut(m.client, 60);
  const who = client ? `${name} · ${client}` : name;
  switch (kind) {
    case "val_start": return { fr: { title: "Début à valider", body: who }, en: { title: "Start to approve", body: who } };
    case "val_end": return { fr: { title: "Fin à valider", body: who }, en: { title: "End to approve", body: who } };
    case "advance_new": return { fr: { title: "Avance à valider", body: name }, en: { title: "Advance to approve", body: name } };
    case "advance_ok": return { fr: { title: "Avance acceptée", body: "Ta demande d'avance a été acceptée." }, en: { title: "Advance approved", body: "Your advance request was approved." } };
    case "advance_no": { const r = ncut(m.reason, 100); return { fr: { title: "Avance refusée", body: r ? `Motif : ${r}` : "Ta demande d'avance a été refusée." }, en: { title: "Advance refused", body: r ? `Reason: ${r}` : "Your advance request was refused." } }; }
    case "signup": return { fr: { title: "Inscription à valider", body: name }, en: { title: "Sign-up to approve", body: name } };
    case "reset": return { fr: { title: "Mot de passe oublié (urgent)", body: name }, en: { title: "Forgotten password (urgent)", body: name } };
    case "access": return { fr: { title: "Connexion hors horaires à valider", body: name }, en: { title: "Out-of-hours login to approve", body: name } };
    case "profile": return { fr: { title: "Changement de profil à valider", body: name }, en: { title: "Profile change to approve", body: name } };
    case "security": return { fr: { title: "Alerte de sécurité", body: name }, en: { title: "Security alert", body: name } };
    case "message": { const t = m.group ? `${name} · groupe` : name; const te = m.group ? `${name} · group` : name; return { fr: { title: t, body: "Nouveau message" }, en: { title: te, body: "New message" } }; }
    // Publications : jamais le titre ni le texte de la publication ou du commentaire (un push s'affiche sur l'écran verrouillé) ; seulement qui, et quoi.
    case "news_new": return { fr: { title: "Nouvelle publication", body: name }, en: { title: "New post", body: name } };
    case "news_pending": return { fr: { title: "Publication à valider", body: name }, en: { title: "Post to approve", body: name } };
    case "news_ok": return { fr: { title: "Publication validée", body: "Ta publication est en ligne." }, en: { title: "Post approved", body: "Your post is now live." } };
    case "news_no": { const r = ncut(m.reason, 100); return { fr: { title: "Publication refusée", body: r ? `Motif : ${r}` : "Ta publication a été refusée." }, en: { title: "Post refused", body: r ? `Reason: ${r}` : "Your post was refused." } }; }
    case "news_comment": return { fr: { title: "Nouveau commentaire", body: `${name} a commenté ta publication` }, en: { title: "New comment", body: `${name} commented on your post` } };
    case "sheet_missing": { const n = Math.max(0, Math.min(999, Math.round(Number(m.count) || 0))); return { fr: { title: "Feuille du jour", body: `${n} sans ligne` }, en: { title: "Daily sheet", body: `${n} without a line` } }; }
    case "news_reply": return { fr: { title: "Nouvelle réponse", body: `${name} a répondu à ton commentaire` }, en: { title: "New reply", body: `${name} replied to your comment` } };
  }
}
/** Les catégories coupées sur un appareil : seulement des catégories connues, sans doublon. */
function cleanPushOff(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const known = PUSH_CATS as readonly string[];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && known.includes(x)))];
}
// ===== END NOTIFY =====
// ===== BEGIN ALERTS_PUSH (notifications externes, partie 2b : alertes calculées ; copie exacte de src/utils/pushAlerts.ts ; ce bloc est contrôlé par scripts/check-push-alerts.ts) =====
type AlertKind = 'stock_empty' | 'stock_low' | 'adv_wait' | 'val_wait' | 'inv_late';
type AlertCat = 'stock' | 'validations' | 'invoices';
interface AlertInput {
  products: { id: string; name: string; alert_threshold: number; storage_id?: string }[];
  moves: { product_id: string; type: string; qty: number }[];
  spaces: { id: string; name: string }[];
  advances: { id: string; employee_name: string; status: string; request_date: string }[];
  posts: { id: string; employee_name: string; client_name: string; status: string; updated_at?: string; created_at?: string }[];
  invoices: { id: string; type?: string; status: string; number?: string; total_ar: number; due_date: string; client?: { name?: string } }[];
  cash: { kind: string; amount_ar: number; invoice_id?: string; void_of?: string }[];
}
interface AlertItem { key: string; id: string; name: string; sub: string; days: number; status: string; space: string }
interface AlertLink { go: string; filter?: string; nav?: string; space?: string; sfilter?: string; product?: string }
interface AlertSend { kind: AlertKind; group: string; cat: AlertCat; health_id: string; total: number; fresh: AlertItem[]; text: PushText; link: AlertLink; tag: string }
interface AckLike { id?: unknown; status?: unknown; at?: unknown; until?: unknown; value_at?: unknown }

const DEFAULT_SPACE = 'main';
const ADVANCE_DAYS = 3; // même valeur de départ que la Santé du site (« avance en attente depuis plus de N jours »)
const VALIDATE_HOURS = 24; // idem (« mission à valider depuis plus de N heures »)
const IGNORE_DAYS = 14; // idem (« Ignorer » sans date : N jours)
const r2 = (n: number) => Math.round(n * 100) / 100;
const cut = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const list3 = (xs: string[]) => `${xs.slice(0, 3).join(', ')}${xs.length > 3 ? '…' : ''}`;

/** Produits épuisés (quantité à 0 ou moins, déjà approvisionnés ou avec un seuil) et produits bas (sous le seuil, encore en stock), stockage par stockage. */
function stockPushItems(products: AlertInput['products'], moves: AlertInput['moves'], spaces: AlertInput['spaces']): (AlertItem & { state: 'empty' | 'low' })[] {
  const qty = new Map<string, number>(products.map(p => [p.id, 0]));
  const hasMove = new Set<string>();
  for (const m of moves) {
    if (!qty.has(m.product_id)) continue;
    hasMove.add(m.product_id);
    qty.set(m.product_id, r2((qty.get(m.product_id) || 0) + (m.type === 'out' ? -Math.abs(m.qty) : m.type === 'in' ? Math.abs(m.qty) : m.qty)));
  }
  const out: (AlertItem & { state: 'empty' | 'low' })[] = [];
  for (const p of products) {
    const q = qty.get(p.id) || 0;
    const space = p.storage_id || DEFAULT_SPACE;
    const spaceName = spaces.find(s => s.id === space)?.name || space;
    if (q <= 0 && (p.alert_threshold > 0 || hasMove.has(p.id))) out.push({ key: `alert:stk:${p.id}:empty`, id: p.id, name: cut(p.name, 60), sub: spaceName, days: 0, status: '', space, state: 'empty' });
    else if (p.alert_threshold > 0 && q > 0 && q <= p.alert_threshold) out.push({ key: `alert:stk:${p.id}:low`, id: p.id, name: cut(p.name, 60), sub: spaceName, days: 0, status: '', space, state: 'low' });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function advWaitItems(advances: AlertInput['advances'], today: string): AlertItem[] {
  return advances.filter(a => a.status === 'pending' && /^\d{4}-\d{2}-\d{2}/.test(a.request_date || ''))
    .map(a => ({ a, d: dayDiff(a.request_date.slice(0, 10), today) })).filter(x => x.d >= ADVANCE_DAYS).sort((x, y) => y.d - x.d)
    .map(x => ({ key: `alert:adv:${x.a.id}`, id: x.a.id, name: cut(x.a.employee_name, 60), sub: '', days: x.d, status: '', space: '' }));
}

function valWaitItems(posts: AlertInput['posts'], nowMs: number): AlertItem[] {
  return posts.filter(p => p.status === 'pending_start' || p.status === 'pending_end')
    .map(p => ({ p, ms: Date.parse(p.status === 'pending_end' ? (p.updated_at || '') : (p.updated_at || p.created_at || '')) }))
    .filter(x => Number.isFinite(x.ms) && (nowMs - x.ms) / 3600_000 > VALIDATE_HOURS).sort((a, b) => a.ms - b.ms)
    .map(x => ({ key: `alert:val:${x.p.id}:${x.p.status}`, id: x.p.id, name: cut(x.p.employee_name, 60), sub: cut(x.p.client_name, 60), days: 0, status: x.p.status, space: '' }));
}

function invLateItems(invoices: AlertInput['invoices'], cash: AlertInput['cash'], today: string): AlertItem[] {
  const paid = new Map<string, number>();
  for (const e of cash) {
    if (!e.invoice_id || !Number.isFinite(e.amount_ar) || !(e.amount_ar > 0)) continue;
    if (e.kind === 'in') paid.set(e.invoice_id, (paid.get(e.invoice_id) || 0) + Math.round(e.amount_ar));
    else if (e.kind === 'out' && e.void_of) paid.set(e.invoice_id, (paid.get(e.invoice_id) || 0) - Math.round(e.amount_ar)); // paiement annulé
  }
  return invoices.filter(i => i.type !== 'credit_note' && i.status === 'issued' && i.due_date < today && Math.max(0, i.total_ar - (paid.get(i.id) || 0)) > 0)
    .map(i => ({ i, d: dayDiff(i.due_date, today) })).sort((a, b) => b.d - a.d)
    .map(x => ({ key: `alert:inv:${x.i.id}`, id: x.i.id, name: cut(x.i.client?.name, 60), sub: cut(x.i.number, 40), days: x.d, status: '', space: '' }));
}

/** Vrai si une marque « Ignorer / Vérifié » cache encore cette alerte (même règle que la Santé du site : elle revient si la mesure a grandi ou si la marque a expiré). */
function ackHidden(acks: AckLike[], id: string, value: number, today: string): boolean {
  let ack: AckLike | null = null;
  for (const a of acks) if (a && a.id === id && (a.status === 'ignored' || a.status === 'checked') && typeof a.at === 'string' && !Number.isNaN(Date.parse(a.at))) ack = a;
  if (!ack) return false;
  const grew = typeof ack.value_at === 'number' && value > ack.value_at;
  const until = typeof ack.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ack.until) ? ack.until : '';
  const expired = until ? today >= until : ack.status === 'ignored' && dayDiff((ack.at as string).slice(0, 10), today) >= IGNORE_DAYS;
  return !(grew || expired);
}

function textOf(kind: AlertKind, fresh: AlertItem[], multi: boolean): PushText {
  const n = fresh.length, one = fresh[0];
  const where = multi && one.sub && (kind === 'stock_empty' || kind === 'stock_low') ? `${one.sub} : ` : '';
  const names = list3(fresh.map(x => x.name));
  switch (kind) {
    case 'stock_empty': return n === 1 ? { fr: { title: 'Stock épuisé', body: `${where}${one.name}` }, en: { title: 'Out of stock', body: `${where}${one.name}` } } : { fr: { title: `${n} produits épuisés`, body: `${where}${names}` }, en: { title: `${n} products out of stock`, body: `${where}${names}` } };
    case 'stock_low': return n === 1 ? { fr: { title: 'Stock bas', body: `${where}${one.name}` }, en: { title: 'Low stock', body: `${where}${one.name}` } } : { fr: { title: `${n} produits sous le seuil`, body: `${where}${names}` }, en: { title: `${n} products below the threshold`, body: `${where}${names}` } };
    case 'adv_wait': return n === 1 ? { fr: { title: 'Avance en attente', body: `${one.name} · depuis ${one.days} j` }, en: { title: 'Advance waiting', body: `${one.name} · for ${one.days} d` } } : { fr: { title: `${n} avances en attente`, body: names }, en: { title: `${n} advances waiting`, body: names } };
    case 'val_wait': return n === 1 ? { fr: { title: 'Validation en attente', body: one.sub ? `${one.name} · ${one.sub}` : one.name }, en: { title: 'Approval waiting', body: one.sub ? `${one.name} · ${one.sub}` : one.name } } : { fr: { title: `${n} missions à valider`, body: names }, en: { title: `${n} missions to approve`, body: names } };
    case 'inv_late': { const lab = (x: AlertItem) => [x.sub, x.name].filter(Boolean).join(' · '); return n === 1 ? { fr: { title: 'Facture en retard', body: `${lab(one)} · ${one.days} j` }, en: { title: 'Overdue invoice', body: `${lab(one)} · ${one.days} d` } } : { fr: { title: `${n} factures en retard`, body: list3(fresh.map(x => x.name || x.sub)) }, en: { title: `${n} overdue invoices`, body: list3(fresh.map(x => x.name || x.sub)) } }; }
  }
}

function linkOf(kind: AlertKind, fresh: AlertItem[]): AlertLink {
  const one = fresh[0], single = fresh.length === 1;
  switch (kind) {
    case 'stock_empty': return { go: 'storage', space: one.space, sfilter: 'empty', product: one.id };
    case 'stock_low': return { go: 'storage', space: one.space, sfilter: 'low', product: one.id };
    case 'adv_wait': return single ? { go: 'validations', filter: 'advances', nav: `val-adv-${one.id}` } : { go: 'validations', filter: 'advances' };
    case 'val_wait': return { go: 'validations', filter: one.status === 'pending_start' ? 'starts' : 'ends', ...(single ? { nav: `val-post-${one.id}` } : {}) };
    case 'inv_late': return single ? { go: 'invoices', nav: `inv-${one.id}` } : { go: 'invoices' };
  }
}

/** Ce que la tâche planifiée doit envoyer maintenant. `seen` = clés déjà envoyées. `current` = toutes les clés en alerte (les autres clés du journal sont oubliées). */
function planAlertPush(inp: AlertInput, today: string, nowMs: number, seen: string[], acks: AckLike[]): { current: string[]; sends: AlertSend[] } {
  const seenSet = new Set(seen);
  const multi = inp.spaces.length > 1;
  type G = { kind: AlertKind; group: string; cat: AlertCat; health_id: string; items: AlertItem[] };
  const groups: G[] = [];
  const stock = stockPushItems(inp.products, inp.moves, inp.spaces);
  const spaceIds = [...new Set(stock.map(x => x.space))];
  for (const sp of spaceIds) for (const state of ['empty', 'low'] as const) {
    const items = stock.filter(x => x.space === sp && x.state === state);
    if (items.length) groups.push({ kind: state === 'empty' ? 'stock_empty' : 'stock_low', group: sp, cat: 'stock', health_id: `stock:${state}${multi ? `:${sp}` : ''}`, items });
  }
  const adv = advWaitItems(inp.advances, today); if (adv.length) groups.push({ kind: 'adv_wait', group: 'all', cat: 'validations', health_id: 'payroll:advance-pending-old', items: adv });
  const val = valWaitItems(inp.posts, nowMs); if (val.length) groups.push({ kind: 'val_wait', group: 'all', cat: 'validations', health_id: 'missions:validation-wait', items: val });
  const inv = invLateItems(inp.invoices, inp.cash, today); if (inv.length) groups.push({ kind: 'inv_late', group: 'all', cat: 'invoices', health_id: 'invoices:overdue', items: inv });
  const current = groups.flatMap(g => g.items.map(x => x.key));
  const sends: AlertSend[] = [];
  for (const g of groups) {
    const fresh = g.items.filter(x => !seenSet.has(x.key));
    if (!fresh.length) continue;
    if (ackHidden(acks, g.health_id, g.items.length, today)) continue;
    sends.push({ kind: g.kind, group: g.group, cat: g.cat, health_id: g.health_id, total: g.items.length, fresh, text: textOf(g.kind, fresh, multi), link: linkOf(g.kind, fresh), tag: `${g.kind}:${g.group}`.slice(0, 60) });
  }
  return { current, sends };
}
// ===== END ALERTS_PUSH =====

// ===== BEGIN SUPPLIERS (fournisseurs, bons de commande et budgets : réservé à l'administrateur ; ce bloc est contrôlé par scripts/check-purchasing-server.ts) =====
const PUR_MAX_LEAD = 365;
const PUR_MAX_LINES = 50;
const PUR_MAX_BUDGETS = 30;
const PUR_BAD_KEYS = ["__proto__", "constructor", "prototype"];
const purNone = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
// Un nombre ou un texte non vide : jamais un tableau, un booléen ou un objet (Number([5]) vaudrait 5, Number(true) vaudrait 1).
const purNumIn = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim() !== "");
const purNum = (v: unknown): number => (typeof v === "number" ? v : Number(String(v).replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")));

/** Vérifie et nettoie une fiche fournisseur envoyée par l'admin. */
function cleanSupplier(rec: any, existing: any, meId: string, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== "object" || typeof rec.id !== "string" || !rec.id || rec.id.length > 80) return { ok: false, reason: "id" };
  const name = String(rec.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, reason: "name" };
  let lead: number | undefined;
  if (!purNone(rec.lead_days)) {
    if (!purNumIn(rec.lead_days)) return { ok: false, reason: "lead" };
    const n = purNum(rec.lead_days);
    if (!Number.isFinite(n) || n < 0 || n > PUR_MAX_LEAD) return { ok: false, reason: "lead" };
    lead = Math.round(n);
  }
  return {
    ok: true,
    save: {
      id: rec.id, name, contact: String(rec.contact ?? "").trim().slice(0, 120), ...(lead !== undefined ? { lead_days: lead } : {}), note: String(rec.note ?? "").trim().slice(0, 500),
      active: rec.active === false ? false : true,
      created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now,
    },
  };
}

/**
 * Vérifie et nettoie un bon de commande. États : Brouillon → Commandé → Reçu, ou Annulé (jamais de retour en arrière).
 * Une fois commandé, le fournisseur, la date, les produits et les quantités sont figés ; seule la quantité reçue avance (jamais en arrière),
 * et le prix d'une ligne peut encore changer tant que rien n'en a été reçu. « Reçu » = tout reçu, jamais autrement. Reçu et Annulé sont définitifs (la note seule reste modifiable).
 * L'existence du fournisseur et des produits est contrôlée dans sync.
 */
function cleanPurchase(rec: any, existing: any, meId: string, now: string): { ok: true; save: any } | { ok: false; reason: string } {
  if (!rec || typeof rec !== "object" || typeof rec.id !== "string" || !rec.id || rec.id.length > 80) return { ok: false, reason: "id" };
  const ref = typeof rec.ref === "string" && /^BC-\d{1,9}$/.test(rec.ref) ? rec.ref : null;
  if (!ref || (existing && existing.ref !== ref)) return { ok: false, reason: "ref" };
  const supplier = typeof rec.supplier_id === "string" ? rec.supplier_id : "";
  if (!supplier || supplier.length > 80) return { ok: false, reason: "supplier" };
  const date = stockDate(rec.date);
  if (!date) return { ok: false, reason: "date" };
  let expected: string | undefined;
  if (!purNone(rec.expected_date)) {
    const e = stockDate(rec.expected_date);
    if (!e || e < date) return { ok: false, reason: "expected" };
    expected = e;
  }
  const status = ["draft", "ordered", "received", "cancelled"].includes(rec.status) ? (rec.status as string) : null;
  if (!status) return { ok: false, reason: "status" };
  if (!Array.isArray(rec.lines) || rec.lines.length < 1 || rec.lines.length > PUR_MAX_LINES) return { ok: false, reason: "lines" };
  const seen = new Set<string>();
  const lines: { product_id: string; qty: number; unit_cost_ar: number; received_qty: number }[] = [];
  for (const l of rec.lines) {
    const pid = typeof l?.product_id === "string" ? l.product_id : "";
    if (!pid || pid.length > 80) return { ok: false, reason: "product" };
    if (seen.has(pid)) return { ok: false, reason: "duplicate" };
    seen.add(pid);
    if (!purNumIn(l.qty)) return { ok: false, reason: "qty" };
    const qty = round2s(purNum(l.qty));
    if (!Number.isFinite(qty) || qty <= 0 || qty > STOCK_MAX_QTY) return { ok: false, reason: "qty" };
    const cost = purNone(l.unit_cost_ar) ? 0 : purNumIn(l.unit_cost_ar) ? purNum(l.unit_cost_ar) : NaN;
    if (!Number.isFinite(cost) || cost < 0 || cost > STOCK_MAX_MONEY) return { ok: false, reason: "cost" };
    const got = purNone(l.received_qty) ? 0 : purNumIn(l.received_qty) ? round2s(purNum(l.received_qty)) : NaN;
    if (!Number.isFinite(got) || got < 0 || got > qty) return { ok: false, reason: "received" };
    lines.push({ product_id: pid, qty, unit_cost_ar: Math.round(cost), received_qty: got });
  }
  const allReceived = lines.every((l) => l.received_qty === l.qty);
  const anyReceived = lines.some((l) => l.received_qty > 0);
  const note = String(rec.note ?? "").slice(0, 300);
  // « Solder le reste » : bon reçu en partie dont le reste est abandonné (date du solde obligatoire, au moins une quantité reçue)
  let shortClosed: string | undefined;
  if (!purNone(rec.short_closed)) {
    const sc = stockDate(rec.short_closed);
    if (!sc || sc < date) return { ok: false, reason: "status" };
    shortClosed = sc;
  }
  if (shortClosed && (status !== "received" || allReceived || !anyReceived)) return { ok: false, reason: "status" };
  if (status === "received" && !allReceived && !shortClosed) return { ok: false, reason: "status" };
  if (!existing) {
    if (status !== "draft" && status !== "ordered") return { ok: false, reason: "status" };
    if (anyReceived) return { ok: false, reason: "received" };
  } else if (existing.status === "received" || existing.status === "cancelled") {
    // Définitif : seule la note peut changer.
    const same = status === existing.status && supplier === existing.supplier_id && date === existing.date && (expected || "") === (existing.expected_date || "") && (shortClosed || "") === (existing.short_closed || "") &&
      JSON.stringify(lines) === JSON.stringify((existing.lines || []).map((l: any) => ({ product_id: l.product_id, qty: l.qty, unit_cost_ar: l.unit_cost_ar, received_qty: l.received_qty })));
    if (!same) return { ok: false, reason: "final" };
  } else if (existing.status === "draft") {
    if (status !== "draft" && status !== "ordered" && status !== "cancelled") return { ok: false, reason: "status" };
    if (anyReceived) return { ok: false, reason: "received" };
  } else {
    // Commandé : tout est figé sauf la quantité reçue (qui n'avance que), la livraison prévue et le prix des lignes pas encore reçues.
    if (supplier !== existing.supplier_id || date !== existing.date) return { ok: false, reason: "frozen" };
    const old: any[] = existing.lines || [];
    if (old.length !== lines.length) return { ok: false, reason: "frozen" };
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].product_id !== old[i].product_id || lines[i].qty !== old[i].qty) return { ok: false, reason: "frozen" };
      if (lines[i].received_qty < old[i].received_qty) return { ok: false, reason: "received" };
      if (old[i].received_qty > 0 && lines[i].unit_cost_ar !== old[i].unit_cost_ar) return { ok: false, reason: "frozen" };
    }
    if (status === "cancelled") { if (anyReceived) return { ok: false, reason: "received" }; }
    else if (status === "draft") return { ok: false, reason: "status" };
    else if (allReceived ? status !== "received" : shortClosed ? status !== "received" : status !== "ordered") return { ok: false, reason: "status" };
  }
  const base = { id: rec.id, ref, supplier_id: supplier, date, ...(expected ? { expected_date: expected } : {}), status, ...(shortClosed ? { short_closed: shortClosed } : {}), lines, note };
  return { ok: true, save: { ...base, created_by: existing?.created_by || meId, created_at: existing?.created_at || now, updated_at: now } };
}

/** Budgets mensuels par catégorie (Ar). Une valeur vide ou 0 retire le plafond. Si quelque chose est faux, on garde l'existant. */
function cleanBudgets(input: any, fallback: any): Record<string, number> {
  const keep = fallback && typeof fallback === "object" && !Array.isArray(fallback) ? fallback : {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return keep;
  const entries = Object.entries(input);
  if (entries.length > PUR_MAX_BUDGETS) return keep;
  const out: Record<string, number> = {};
  for (const [k, v] of entries) {
    const cat = String(k).trim().slice(0, 40);
    if (!cat || PUR_BAD_KEYS.includes(cat)) return keep;
    if (purNone(v)) continue;
    if (!purNumIn(v)) return keep;
    const n = purNum(v);
    if (!Number.isFinite(n) || n < 0 || n > STOCK_MAX_MONEY) return keep;
    if (Math.round(n) > 0) out[cat] = Math.round(n);
  }
  return out;
}
/** Réglages écrits par l'admin : les budgets sont revérifiés ; absents (ancien site) = l'existant est gardé. */
function applyBudgets(saved: any, rec: any, existing: any): any {
  const out = { ...saved };
  const b = rec && rec.budgets === undefined ? existing?.budgets : cleanBudgets(rec?.budgets, existing?.budgets);
  if (b && Object.keys(b).length) out.budgets = b; else delete out.budgets;
  return out;
}
// ===== END SUPPLIERS =====

// ===== BEGIN HEALTH_ACKS (marques « Ignorer / Vérifié » de la Santé du site, partagées entre appareils : le serveur revérifie tout ; ce bloc est contrôlé par scripts/check-health-acks-shared.ts et copie src/utils/health/acks.ts + registry.ts) =====
const HEALTH_ACK_MAX = 300;
function cleanHealthAck(a: any): any | null {
  if (!a || typeof a.id !== "string" || !/^[a-z]+:[a-z0-9_-]+(:[a-z0-9_-]+)?$/.test(a.id)) return null;
  if (a.status !== "ignored" && a.status !== "checked") return null;
  if (!["info", "watch", "urgent"].includes(a.severity_at)) return null;
  if (typeof a.at !== "string" || Number.isNaN(Date.parse(a.at))) return null;
  if (a.until !== undefined && a.until !== null && !(typeof a.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.until))) return null;
  if (a.value_at !== undefined && !(typeof a.value_at === "number" && Number.isFinite(a.value_at))) return null;
  return { id: a.id, status: a.status, reason: String(a.reason || "").trim().slice(0, 200), at: a.at, ...(a.until ? { until: a.until } : {}), severity_at: a.severity_at, ...(a.value_at !== undefined ? { value_at: a.value_at } : {}) };
}
function cleanHealthAckList(raw: any): any[] | null {
  if (!Array.isArray(raw)) return null;
  const byId = new Map<string, any>();
  for (const x of raw) { const c = cleanHealthAck(x); if (!c) continue; const o = byId.get(c.id); if (!o || o.at <= c.at) byId.set(c.id, c); }
  return [...byId.values()].sort((p, q) => p.at.localeCompare(q.at)).slice(-HEALTH_ACK_MAX);
}
/** Réglages écrits par l'admin : les marques sont revérifiées ; absentes ou pas une liste (ancien site) = l'existant est gardé. */
function applyHealthAcks(saved: any, rec: any, existing: any): any {
  const out = { ...saved };
  const sent = rec ? cleanHealthAckList(rec.health_acks) : null;
  const list = sent !== null ? sent : cleanHealthAckList(existing && existing.health_acks);
  if (list) out.health_acks = list; else delete out.health_acks; // une liste vide est gardée : elle dit « tout a été remis », les autres appareils la suivent
  return out;
}
// ===== END HEALTH_ACKS =====
// ===== BEGIN STOCK_CATEGORIES (liste des catégories du Stockage : admin seulement ; ce bloc est contrôlé par scripts/check-stock-categories.ts) =====
function cleanStockCategories(raw: any): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== "string") continue;
    const name = x.replace(/\s+/g, " ").trim().slice(0, 40);
    const key = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key); out.push(name);
    if (out.length >= 30) break;
  }
  return out;
}
/** Réglages écrits par l'admin : la liste est revérifiée ; absente ou pas une liste (ancien site) = l'existant est gardé. */
function applyStockCategories(saved: any, rec: any, existing: any): any {
  const out = { ...saved };
  const sent = rec ? cleanStockCategories(rec.stock_categories) : null;
  const list = sent !== null ? sent : cleanStockCategories(existing && existing.stock_categories);
  if (list) out.stock_categories = list; else delete out.stock_categories; // une liste vide est gardée : elle dit « aucune catégorie »
  return out;
}
// ===== END STOCK_CATEGORIES =====
// ===== BEGIN STOCK_SPACES (les stockages : admin seulement ; ce bloc est contrôlé par scripts/check-stock-spaces.ts) =====
// Photo de la boutique (facultative) : JPEG, PNG ou WebP en « data: » (120 000 caractères au plus) ou adresse https (500 au plus) ; tout le reste = pas de photo. Même règle que src/utils/shopPhoto.ts.
function cleanSpacePhoto(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim();
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return s.length <= 120000 ? s : "";
  return /^https:\/\/[^\s"'<>]{1,490}$/.test(s) ? s : "";
}
function cleanStockSpaces(raw: any): { id: string; name: string; photo_url?: string }[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = new Set<string>();
  const names = new Set<string>();
  const out: { id: string; name: string; photo_url?: string }[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object" || typeof x.id !== "string" || typeof x.name !== "string") continue;
    if (!/^[a-z0-9_-]{1,32}$/.test(x.id) || ids.has(x.id)) continue;
    const name = x.name.replace(/\s+/g, " ").trim().slice(0, 40);
    const key = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!name || names.has(key)) continue;
    const photo = cleanSpacePhoto(x.photo_url);
    ids.add(x.id); names.add(key); out.push(photo ? { id: x.id, name, photo_url: photo } : { id: x.id, name });
    if (out.length >= 10) break;
  }
  return out.length ? out : null;
}
/** Réglages écrits par l'admin : la liste est revérifiée ; absente, vide ou pas une liste (ancien site) = l'existant est gardé. */
function applyStockSpaces(saved: any, rec: any, existing: any): any {
  const out = { ...saved };
  const sent = rec ? cleanStockSpaces(rec.stock_spaces) : null;
  let list = sent !== null ? sent : cleanStockSpaces(existing && existing.stock_spaces);
  // Un envoi qui ne parle PAS de la photo d'un stockage (ancienne version du site) garde la photo enregistrée ; « photo_url: '' » (ou une photo fausse) l'enlève.
  if (sent !== null && list) {
    const talked = new Set<string>((rec.stock_spaces as any[]).filter(x => x && typeof x === "object" && x.photo_url !== undefined).map(x => x.id));
    const prev = new Map<string, string>((cleanStockSpaces(existing && existing.stock_spaces) || []).filter(s => s.photo_url).map(s => [s.id, s.photo_url as string]));
    list = list.map(s => (s.photo_url || talked.has(s.id) || !prev.has(s.id) ? s : { ...s, photo_url: prev.get(s.id) }));
  }
  if (list) out.stock_spaces = list; else delete out.stock_spaces;
  return out;
}
// ===== END STOCK_SPACES =====

// ===== BEGIN PERFORMANCE (réglages de la performance des salariés : le serveur revérifie tout ; ce bloc est contrôlé par scripts/check-performance-config.ts et copie src/utils/performanceScore.ts) =====
interface PerformanceConfig {
  window_days: number; // fenêtre du score
  score_min_missions: number; // missions jugées (validées + refusées) minimum pour afficher un score
  quality_min_missions: number; // idem pour le badge Qualité, le rendement et l'employé du mois
  weights: { quality: number; volume: number; punctuality: number; regularity: number };
  quality_levels: [number, number, number]; // % de missions validées : Bronze, Argent, Or
  punctuality_levels: [number, number, number]; // % de jours sans retard
  streak_levels: [number, number, number]; // jours de travail d'affilée
  rendement_levels: [number, number, number]; // % de missions par heure au-dessus de l'équipe
  versatility_levels: [number, number, number]; // types de mission différents
  rookie_missions: number; // « Recrue prometteuse » : nombre de premières missions
  rookie_days: number; // …et première mission il y a moins de N jours
  month_min_team: number; // « Employé du mois » : salariés actifs minimum
  min_duration_min: number; // durée plus courte = absurde, ignorée
  max_duration_min: number; // durée plus longue = absurde, ignorée
  default_work_days: number; // jours travaillés par semaine si les Conditions ne le disent pas
}

const PERFORMANCE_DEFAULTS: PerformanceConfig = {
  window_days: 30, score_min_missions: 10, quality_min_missions: 20,
  weights: { quality: 40, volume: 25, punctuality: 20, regularity: 15 },
  quality_levels: [90, 95, 98], punctuality_levels: [90, 95, 100], streak_levels: [5, 10, 20],
  rendement_levels: [10, 25, 40], versatility_levels: [2, 3, 5],
  rookie_missions: 10, rookie_days: 90, month_min_team: 5,
  min_duration_min: 2, max_duration_min: 960, default_work_days: 6,
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const intIn = (v: unknown, lo: number, hi: number, d: number) => (isNum(v) && v >= lo && v <= hi ? Math.round(v) : d);
function levelsIn(v: unknown, lo: number, hi: number, d: [number, number, number]): [number, number, number] {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(x => isNum(x) && x >= lo && x <= hi)) return d;
  const a = v.map(x => Math.round((x as number) * 10) / 10) as [number, number, number];
  return a[0] < a[1] && a[1] < a[2] ? a : d; // les niveaux doivent monter : sinon on garde ceux de départ
}

/** Réglages reçus (du serveur ou du navigateur) → réglages sûrs : toute valeur invalide retombe sur celle de départ. */
function cleanPerformanceConfig(raw: unknown): PerformanceConfig {
  const d = PERFORMANCE_DEFAULTS;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const w = (r.weights && typeof r.weights === 'object' ? r.weights : {}) as Record<string, unknown>;
  const weights = {
    quality: intIn(w.quality, 0, 100, d.weights.quality), volume: intIn(w.volume, 0, 100, d.weights.volume),
    punctuality: intIn(w.punctuality, 0, 100, d.weights.punctuality), regularity: intIn(w.regularity, 0, 100, d.weights.regularity),
  };
  const sum = weights.quality + weights.volume + weights.punctuality + weights.regularity;
  return {
    window_days: intIn(r.window_days, 7, 90, d.window_days),
    score_min_missions: intIn(r.score_min_missions, 1, 200, d.score_min_missions),
    quality_min_missions: intIn(r.quality_min_missions, 1, 500, d.quality_min_missions),
    weights: sum > 0 ? weights : d.weights, // des poids tous à zéro n'ont aucun sens
    quality_levels: levelsIn(r.quality_levels, 1, 100, d.quality_levels),
    punctuality_levels: levelsIn(r.punctuality_levels, 1, 100, d.punctuality_levels),
    streak_levels: levelsIn(r.streak_levels, 1, 365, d.streak_levels),
    rendement_levels: levelsIn(r.rendement_levels, 1, 500, d.rendement_levels),
    versatility_levels: levelsIn(r.versatility_levels, 1, 50, d.versatility_levels),
    rookie_missions: intIn(r.rookie_missions, 3, 100, d.rookie_missions),
    rookie_days: intIn(r.rookie_days, 7, 365, d.rookie_days),
    month_min_team: intIn(r.month_min_team, 2, 100, d.month_min_team),
    min_duration_min: intIn(r.min_duration_min, 0, 60, d.min_duration_min),
    max_duration_min: intIn(r.max_duration_min, 60, 1440, d.max_duration_min),
    default_work_days: intIn(r.default_work_days, 1, 7, d.default_work_days),
  };
}

/** Réglages écrits par l'admin : `performance` est revérifié champ par champ (valeur invalide = valeur de départ). Aucun réglage envoyé ni existant = rien n'est écrit. */
function applyPerformance(saved: any, rec: any, existing: any): any {
  const sent = rec && rec.performance !== undefined ? rec.performance : existing && existing.performance;
  if (sent === undefined) return saved;
  return { ...saved, performance: cleanPerformanceConfig(sent) };
}
// ===== END PERFORMANCE =====

// ===== BEGIN RECURRING (missions récurrentes, M15.1 : copie exacte de src/utils/recurring.ts ; ce bloc est contrôlé par scripts/check-recurring.ts) =====
type ProofMode = 'type' | 'none' | 'photo' | 'note' | 'both';
type Frequency = 'daily' | 'weekly' | 'monthly';
type Priority = 'Normale' | 'Haute' | 'Urgente';

interface RecurringRule {
  id: string; name: string; title: string; post_type?: string; description?: string; proof_mode: ProofMode;
  objective: number; client_id?: string; priority: Priority; due_after_days?: number; due_time?: string;
  frequency: Frequency; weekdays: number[]; month_day: number; time: string; start_date: string; end_date?: string; active: boolean;
}

const RECURRING_LIMITS = { max: 20, id: 40, name: 60, title: 80, type: 40, description: 500, objective: 1000000, dueAfter: 30 };
const RECURRING_GRACE_MS = 2 * 60 * 60 * 1000; // une occurrence se crée dans les 2 h qui suivent l'heure prévue
const MADAGASCAR_OFFSET_H = 3;

const RC_PROOFS = ['type', 'none', 'photo', 'note', 'both'];
const RC_PRIORITIES = ['Normale', 'Haute', 'Urgente'];
const RC_FREQUENCIES = ['daily', 'weekly', 'monthly'];
const RC_BAD_KEYS = ['__proto__', 'constructor', 'prototype'];
const rcClean = (v: unknown, max: number): string => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

const rcIsDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const rcIsTime = (s: unknown): boolean => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

type RecurringError = 'name' | 'title' | 'duplicate' | 'limit' | 'proof' | 'priority' | 'objective' | 'due' | 'frequency' | 'weekdays' | 'month_day' | 'time' | 'start' | 'end' | 'format';
interface RecurringDraft { [k: string]: unknown }

/** Vérifie une règle saisie. `others` = les autres règles (deux noms identiques refusés, 20 au plus). */
function checkRecurring(d: RecurringDraft, others: RecurringRule[]): { ok: true; value: RecurringRule } | { ok: false; error: RecurringError } {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'format' };
  if (Object.keys(d).some((k) => RC_BAD_KEYS.includes(k))) return { ok: false, error: 'format' };
  for (const k of ['id', 'name', 'title', 'post_type', 'description', 'client_id', 'due_time', 'time', 'start_date', 'end_date']) { const v = d[k]; if (v !== undefined && v !== null && typeof v !== 'string') return { ok: false, error: 'format' }; }
  const name = rcClean(d.name ?? '', RECURRING_LIMITS.name);
  if (!name) return { ok: false, error: 'name' };
  const title = rcClean(d.title ?? '', RECURRING_LIMITS.title);
  if (!title) return { ok: false, error: 'title' };
  const id = rcClean(d.id ?? '', RECURRING_LIMITS.id);
  if (id && !/^[A-Za-z0-9_-]+$/.test(id)) return { ok: false, error: 'format' };
  if (others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase())) return { ok: false, error: 'duplicate' };
  if (!id && others.length >= RECURRING_LIMITS.max) return { ok: false, error: 'limit' };
  const proof = d.proof_mode === undefined || d.proof_mode === null || d.proof_mode === '' ? 'type' : d.proof_mode;
  if (typeof proof !== 'string' || !RC_PROOFS.includes(proof)) return { ok: false, error: 'proof' };
  const prio = d.priority === undefined || d.priority === null || d.priority === '' ? 'Normale' : d.priority;
  if (typeof prio !== 'string' || !RC_PRIORITIES.includes(prio)) return { ok: false, error: 'priority' };
  const obj = d.objective === undefined || d.objective === null || d.objective === '' ? 0 : d.objective;
  if (typeof obj !== 'number' || !Number.isFinite(obj) || obj < 0 || obj > RECURRING_LIMITS.objective) return { ok: false, error: 'objective' };
  const hasDue = d.due_after_days !== undefined && d.due_after_days !== null && d.due_after_days !== '';
  const dueDays = d.due_after_days as unknown;
  if (hasDue && (typeof dueDays !== 'number' || !Number.isInteger(dueDays) || dueDays < 0 || dueDays > RECURRING_LIMITS.dueAfter)) return { ok: false, error: 'due' };
  const dueTime = d.due_time === undefined || d.due_time === null ? '' : d.due_time;
  if (dueTime !== '' && (!rcIsTime(dueTime) || !hasDue)) return { ok: false, error: 'due' };
  const freq = d.frequency;
  if (typeof freq !== 'string' || !RC_FREQUENCIES.includes(freq)) return { ok: false, error: 'frequency' };
  let weekdays: number[] = [];
  if (freq === 'weekly') {
    const w = d.weekdays;
    if (!Array.isArray(w) || w.length < 1 || w.length > 7 || w.some((x) => typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > 7)) return { ok: false, error: 'weekdays' };
    weekdays = Array.from(new Set(w as number[])).sort((a, b) => a - b);
  }
  let monthDay = 1;
  if (freq === 'monthly') {
    const m = d.month_day;
    if (typeof m !== 'number' || !Number.isInteger(m) || m < 1 || m > 31) return { ok: false, error: 'month_day' };
    monthDay = m;
  }
  if (!rcIsTime(d.time)) return { ok: false, error: 'time' };
  if (!rcIsDate(d.start_date)) return { ok: false, error: 'start' };
  const end = d.end_date === undefined || d.end_date === null ? '' : d.end_date;
  if (end !== '' && (!rcIsDate(end) || (end as string) < (d.start_date as string))) return { ok: false, error: 'end' };
  if (d.active !== undefined && typeof d.active !== 'boolean') return { ok: false, error: 'format' };
  const value: RecurringRule = {
    id, name, title, proof_mode: proof as ProofMode, objective: Math.round(obj), priority: prio as Priority,
    frequency: freq as Frequency, weekdays, month_day: monthDay, time: d.time as string, start_date: d.start_date as string, active: d.active !== false,
  };
  const type = rcClean(d.post_type ?? '', RECURRING_LIMITS.type); if (type) value.post_type = type;
  const desc = rcClean(d.description ?? '', RECURRING_LIMITS.description); if (desc) value.description = desc;
  const cid = rcClean(d.client_id ?? '', RECURRING_LIMITS.id); if (cid) value.client_id = cid;
  if (hasDue) { value.due_after_days = dueDays as number; if (dueTime !== '') value.due_time = dueTime as string; }
  if (end !== '') value.end_date = end as string;
  return { ok: true, value };
}

/** Nettoie une liste reçue (réglages) : les règles fausses sont ignorées, jamais d'erreur. */
function cleanRecurring(list: unknown): RecurringRule[] {
  if (!Array.isArray(list)) return [];
  const out: RecurringRule[] = [];
  for (const raw of list) {
    if (out.length >= RECURRING_LIMITS.max) break;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const id = (raw as RecurringDraft).id;
    if (typeof id !== 'string' || !id) continue;
    const v = checkRecurring(raw as RecurringDraft, out.filter((o) => o.id !== id));
    if (v.ok && !out.some((o) => o.id === v.value.id)) out.push(v.value);
  }
  return out;
}

const rcDaysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const rcWeekday = (ymd: string): number => { const [y, m, d] = ymd.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 ? 7 : w; };
const rcAddDays = (ymd: string, n: number): string => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

/** Vrai si la règle tombe ce jour-là (date AAAA-MM-JJ) : dans ses dates et selon sa fréquence. L'état « actif » n'est pas regardé ici. */
function runsOn(rule: RecurringRule, ymd: string): boolean {
  if (!rcIsDate(ymd) || ymd < rule.start_date || (rule.end_date && ymd > rule.end_date)) return false;
  if (rule.frequency === 'daily') return true;
  if (rule.frequency === 'weekly') return rule.weekdays.includes(rcWeekday(ymd));
  const [y, m, d] = ymd.split('-').map(Number);
  return d === Math.min(rule.month_day, rcDaysIn(y, m)); // le 31 tombe le dernier jour des mois plus courts
}

/** Heure prévue (en millisecondes UTC) pour un jour et une heure de Madagascar. */
const scheduledMs = (ymd: string, time: string): number => {
  const [y, m, d] = ymd.split('-').map(Number); const [hh, mm] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh - MADAGASCAR_OFFSET_H, mm);
};
/** Date du jour à Madagascar. */
const madagascarDate = (nowMs: number): string => new Date(nowMs + MADAGASCAR_OFFSET_H * 3600000).toISOString().slice(0, 10);

/** Identifiant de la mission créée : toujours le même pour une règle et un jour. C'est ce qui empêche les doublons. */
const occurrenceId = (ruleId: string, ymd: string): string => `rec-${ruleId}-${ymd.replace(/-/g, '')}`;

interface Occurrence { rule: RecurringRule; date: string; id: string; at: number }

/** Les missions à créer maintenant : règle active, jour concerné, heure prévue passée depuis moins de 2 h. */
function dueOccurrences(rules: RecurringRule[], nowMs: number, graceMs: number = RECURRING_GRACE_MS): Occurrence[] {
  const today = madagascarDate(nowMs);
  const days = [rcAddDays(today, -1), today];
  const out: Occurrence[] = [];
  for (const rule of rules) {
    if (!rule.active) continue;
    for (const date of days) {
      if (!runsOn(rule, date)) continue;
      const at = scheduledMs(date, rule.time);
      if (nowMs >= at && nowMs < at + graceMs) out.push({ rule, date, id: occurrenceId(rule.id, date), at });
    }
  }
  return out;
}

/** La mission à enregistrer (même forme qu'une mission créée à la main). `postNumber` = numéro libre, `rewardAr` = prix par défaut des réglages. */
function buildContract(rule: RecurringRule, ymd: string, postNumber: number, rewardAr: number): Record<string, unknown> {
  const c: Record<string, unknown> = {
    id: occurrenceId(rule.id, ymd), post_number: postNumber, client_name: rule.title, account_tag: `ACC-${postNumber}`, game_mode: '',
    description: rule.description || '', post_type: rule.post_type || '', proof_mode: rule.proof_mode,
    current_rank: '—', target_rank: '—', initial_score: 0, target_score: rule.objective, recommended_shift: 'any',
    estimated_reward_ar: Math.round(rewardAr || 0), priority: rule.priority, region_server: '—', no_account: false,
    recurring_rule_id: rule.id, recurring_date: ymd,
  };
  if (rule.client_id) c.client_id = rule.client_id;
  if (rule.due_after_days !== undefined) { c.due_date = rcAddDays(ymd, rule.due_after_days); if (rule.due_time) c.due_time = rule.due_time; }
  return c;
}

/** Prochaine exécution après `nowMs` (millisecondes UTC), ou null (règle arrêtée, finie ou sans jour). */
function nextRun(rule: RecurringRule, nowMs: number): number | null {
  if (!rule.active) return null;
  let day = madagascarDate(nowMs);
  for (let i = 0; i < 400; i++, day = rcAddDays(day, 1)) {
    if (!runsOn(rule, day)) continue;
    const at = scheduledMs(day, rule.time);
    if (at > nowMs) return at;
  }
  return null;
}

const RC_DAYS_FR = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const RC_DAYS_EN = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Phrase courte : « Chaque jour à 08:00 », « Chaque lundi, jeudi à 08:00 », « Le 15 de chaque mois à 08:00 ». */
function describeRule(rule: RecurringRule, lang: 'fr' | 'en' = 'fr'): string {
  const fr = lang === 'fr';
  if (rule.frequency === 'daily') return fr ? `Chaque jour à ${rule.time}` : `Every day at ${rule.time}`;
  if (rule.frequency === 'weekly') return fr ? `Chaque ${rule.weekdays.map((d) => RC_DAYS_FR[d]).join(', ')} à ${rule.time}` : `Every ${rule.weekdays.map((d) => RC_DAYS_EN[d]).join(', ')} at ${rule.time}`;
  return fr ? `Le ${rule.month_day}${rule.month_day === 1 ? 'er' : ''} de chaque mois à ${rule.time}` : `On day ${rule.month_day} of each month at ${rule.time}`;
}

const RECURRING_MESSAGE: Record<RecurringError, string> = {
  name: 'Donne un nom à la règle.', title: 'Donne un titre à la mission.', duplicate: 'Une règle porte déjà ce nom.', limit: 'Maximum 20 règles.',
  proof: 'Justificatif non valide.', priority: 'Priorité non valide.', objective: 'Quantité à faire : un nombre de 0 à 1 000 000.',
  due: 'Date limite : 0 à 30 jours après la création ; l\'heure limite demande ce délai.', frequency: 'Choisis : chaque jour, chaque semaine ou chaque mois.',
  weekdays: 'Choisis au moins un jour de la semaine.', month_day: 'Jour du mois : de 1 à 31.', time: 'Heure non valide (HH:MM).',
  start: 'Date de début non valide.', end: 'La date de fin doit être égale ou après le début.', format: 'Règle non valide.',
};

/** Nouvel identifiant de règle (lettres, chiffres, tiret). */
const newRecurringId = (existing: RecurringRule[]): string => { let id = `rr-${Date.now().toString(36)}`; for (let k = 2; existing.some((r) => r.id === id); k++) id = `rr-${Date.now().toString(36)}-${k}`; return id; };
// ===== END RECURRING =====
// ===== BEGIN AUTOREPORT (rapport automatique, M15.5 : copie exacte de src/utils/autoReport.ts ; ce bloc est contrôlé par scripts/check-auto-report.ts) =====
type ReportFrequency = 'off' | 'weekly' | 'monthly';
interface AutoReportSetting { frequency: ReportFrequency; weekday: number; month_day: number; time: string }
type ReportKind = 'week' | 'month';
interface ReportPeriod { id: string; kind: ReportKind; start: string; end: string }
interface ReportRecord { id: string; kind: ReportKind; start: string; end: string; status: 'pending' | 'ready'; created_at: string; frozen_at?: string; html?: string }

const AUTO_REPORT_DEFAULT: AutoReportSetting = { frequency: 'off', weekday: 1, month_day: 1, time: '08:00' };
const AUTO_REPORT_LIMITS = { keep: 24, html: 400000 };
const AUTO_REPORT_GRACE_MS = 2 * 60 * 60 * 1000; // la fiche se crée dans les 2 h qui suivent l'heure prévue
const ARP_OFFSET_H = 3;
const ARP_FREQUENCIES = ['off', 'weekly', 'monthly'];

const arpIsDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const arpIsTime = (s: unknown): boolean => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const arpDaysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const arpWeekday = (ymd: string): number => { const [y, m, d] = ymd.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 ? 7 : w; };
const arpAddDays = (ymd: string, n: number): string => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const arpScheduledMs = (ymd: string, time: string): number => { const [y, m, d] = ymd.split('-').map(Number); const [hh, mm] = time.split(':').map(Number); return Date.UTC(y, m - 1, d, hh - ARP_OFFSET_H, mm); };
const arpMadagascarDate = (nowMs: number): string => new Date(nowMs + ARP_OFFSET_H * 3600000).toISOString().slice(0, 10);

/** Nettoie le réglage reçu : une valeur fausse devient la valeur de départ, jamais d'erreur. Rien reçu = arrêté. */
function cleanAutoReport(raw: unknown): AutoReportSetting {
  const out: AutoReportSetting = { ...AUTO_REPORT_DEFAULT };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.frequency === 'string' && ARP_FREQUENCIES.includes(r.frequency)) out.frequency = r.frequency as ReportFrequency;
  if (typeof r.weekday === 'number' && Number.isInteger(r.weekday) && r.weekday >= 1 && r.weekday <= 7) out.weekday = r.weekday;
  if (typeof r.month_day === 'number' && Number.isInteger(r.month_day) && r.month_day >= 1 && r.month_day <= 31) out.month_day = r.month_day;
  if (arpIsTime(r.time)) out.time = r.time as string;
  return out;
}

/** La période de l'identifiant (« w-2026-10-12 » = semaine du lundi 12 au dimanche 18 ; « m-2026-09 » = septembre 2026), ou null si l'identifiant est faux. */
function periodFromId(id: unknown): ReportPeriod | null {
  if (typeof id !== 'string') return null;
  let m = /^w-(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (m) {
    if (!arpIsDate(m[1]) || arpWeekday(m[1]) !== 1) return null; // une semaine commence toujours un lundi
    return { id, kind: 'week', start: m[1], end: arpAddDays(m[1], 6) };
  }
  m = /^m-(\d{4})-(\d{2})$/.exec(id);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]);
    if (y < 2000 || y > 2100 || mo < 1 || mo > 12) return null;
    return { id, kind: 'month', start: `${m[1]}-${m[2]}-01`, end: `${m[1]}-${m[2]}-${String(arpDaysIn(y, mo)).padStart(2, '0')}` };
  }
  return null;
}

/** Vrai si le réglage tombe ce jour-là (date AAAA-MM-JJ). « Arrêté » ne tombe jamais. Le 31 tombe le dernier jour des mois plus courts. */
function reportRunsOn(s: AutoReportSetting, ymd: string): boolean {
  if (!arpIsDate(ymd) || s.frequency === 'off') return false;
  if (s.frequency === 'weekly') return arpWeekday(ymd) === s.weekday;
  const [y, m, d] = ymd.split('-').map(Number);
  return d === Math.min(s.month_day, arpDaysIn(y, m));
}

/** La période FINIE que couvre un rapport lancé ce jour-là : la semaine d'avant (lundi à dimanche) ou le mois d'avant. */
function periodForRun(s: AutoReportSetting, ymd: string): ReportPeriod | null {
  if (!arpIsDate(ymd) || s.frequency === 'off') return null;
  if (s.frequency === 'weekly') {
    const thisMonday = arpAddDays(ymd, -(arpWeekday(ymd) - 1));
    return periodFromId(`w-${arpAddDays(thisMonday, -7)}`);
  }
  const [y, m] = ymd.split('-').map(Number);
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  return periodFromId(`m-${py}-${String(pm).padStart(2, '0')}`);
}

/** Le rapport à créer maintenant : réglage actif, jour concerné, heure prévue passée depuis moins de 2 h. Sinon null. */
function dueReport(s: AutoReportSetting, nowMs: number, graceMs: number = AUTO_REPORT_GRACE_MS): (ReportPeriod & { run_date: string; at: number }) | null {
  if (s.frequency === 'off') return null;
  const today = arpMadagascarDate(nowMs);
  for (const date of [arpAddDays(today, -1), today]) {
    if (!reportRunsOn(s, date)) continue;
    const at = arpScheduledMs(date, s.time);
    if (nowMs >= at && nowMs < at + graceMs) { const p = periodForRun(s, date); if (p) return { ...p, run_date: date, at }; }
  }
  return null;
}

/** Prochaine exécution après `nowMs` (millisecondes UTC), ou null (arrêté). */
function nextAutoReport(s: AutoReportSetting, nowMs: number): number | null {
  if (s.frequency === 'off') return null;
  let day = arpMadagascarDate(nowMs);
  for (let i = 0; i < 400; i++, day = arpAddDays(day, 1)) {
    if (!reportRunsOn(s, day)) continue;
    const at = arpScheduledMs(day, s.time);
    if (at > nowMs) return at;
  }
  return null;
}

type ReportRecordError = 'format' | 'id' | 'status' | 'date' | 'html';

/** Vérifie une fiche de rapport. L'identifiant décide de tout : type, début et fin sont recalculés, jamais crus. Une fiche prête demande un texte (400 000 signes au plus). */
function checkReportRecord(d: unknown): { ok: true; value: ReportRecord } | { ok: false; error: ReportRecordError } {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'format' };
  const r = d as Record<string, unknown>;
  if (['__proto__', 'constructor', 'prototype'].some((k) => Object.prototype.hasOwnProperty.call(r, k))) return { ok: false, error: 'format' };
  const p = periodFromId(r.id);
  if (!p) return { ok: false, error: 'id' };
  if (r.status !== 'pending' && r.status !== 'ready') return { ok: false, error: 'status' };
  if (typeof r.created_at !== 'string' || Number.isNaN(Date.parse(r.created_at))) return { ok: false, error: 'date' };
  const value: ReportRecord = { id: p.id, kind: p.kind, start: p.start, end: p.end, status: r.status, created_at: new Date(r.created_at).toISOString() };
  if (r.status === 'ready') {
    if (typeof r.frozen_at !== 'string' || Number.isNaN(Date.parse(r.frozen_at))) return { ok: false, error: 'date' };
    if (typeof r.html !== 'string' || !r.html.trim() || r.html.length > AUTO_REPORT_LIMITS.html) return { ok: false, error: 'html' };
    value.frozen_at = new Date(r.frozen_at).toISOString();
    value.html = r.html;
  } else if (r.html !== undefined || r.frozen_at !== undefined) return { ok: false, error: 'status' };
  return { ok: true, value };
}

/** Fige la copie : une fiche « en attente » devient « prête » avec son texte. Une fiche déjà prête ne change JAMAIS (null). */
function freezeReport(existing: ReportRecord | null | undefined, html: unknown, nowIso: string): ReportRecord | null {
  if (!existing || existing.status === 'ready') return null;
  if (typeof html !== 'string' || !html.trim() || html.length > AUTO_REPORT_LIMITS.html) return null;
  return { ...existing, status: 'ready', frozen_at: nowIso, html };
}

/** Les fiches à garder : les 24 plus récentes (par fin de période, puis identifiant). Rend les identifiants à supprimer. */
function reportsToPrune(list: { id: string; end?: string }[], keep: number = AUTO_REPORT_LIMITS.keep): string[] {
  const rows = list.map((r) => ({ id: r.id, end: periodFromId(r.id)?.end || '' })).sort((a, b) => b.end.localeCompare(a.end) || b.id.localeCompare(a.id));
  return rows.slice(keep).map((r) => r.id);
}

/** Texte de la notification (FR et EN) pour une période. */
function reportNotice(p: ReportPeriod): { fr: { title: string; body: string }; en: { title: string; body: string } } {
  const week = p.kind === 'week';
  return {
    fr: { title: week ? 'Rapport de la semaine prêt' : 'Rapport du mois prêt', body: `Période du ${p.start} au ${p.end}. Ouvre Statistiques > Rapport.` },
    en: { title: week ? 'Weekly report ready' : 'Monthly report ready', body: `Period ${p.start} to ${p.end}. Open Statistics > Report.` },
  };
}

const ARP_DAYS_FR = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const ARP_DAYS_EN = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Phrase courte : « Arrêté », « Chaque lundi à 08:00 », « Le 1er de chaque mois à 08:00 ». */
function describeAutoReport(s: AutoReportSetting, lang: 'fr' | 'en' = 'fr'): string {
  const fr = lang === 'fr';
  if (s.frequency === 'off') return fr ? 'Arrêté' : 'Off';
  if (s.frequency === 'weekly') return fr ? `Chaque ${ARP_DAYS_FR[s.weekday]} à ${s.time}` : `Every ${ARP_DAYS_EN[s.weekday]} at ${s.time}`;
  return fr ? `Le ${s.month_day}${s.month_day === 1 ? 'er' : ''} de chaque mois à ${s.time}` : `On day ${s.month_day} of each month at ${s.time}`;
}
// ===== END AUTOREPORT =====

// ===== BEGIN SHIFTS (planning des équipes, M15.2 : copie exacte du bloc de src/utils/planning.ts ; contrôlé par scripts/check-planning.ts) =====
const SH_KINDS = ['day', 'night', 'off'];
const SH_NOTE_MAX = 120;
const SH_WINDOW_DAYS = 400; // on ne planifie pas plus de 400 jours avant ou après aujourd'hui
const shClean = (v: unknown, max: number): string => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const shIsDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const shAddDays = (ymd: string, n: number): string => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

/** Identifiant d'une entrée : toujours le même pour un salarié et un jour. */
const shiftId = (employeeId: string, ymd: string): string => `sh-${employeeId}-${ymd.replace(/-/g, '')}`;

type ShiftError = 'employee' | 'date' | 'kind' | 'note' | 'id' | 'format';
/** Vérifie une entrée saisie. */
function checkShift(d: { [k: string]: unknown }): { ok: true; value: { id: string; employee_id: string; date: string; kind: string; note?: string } } | { ok: false; error: ShiftError } {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'format' };
  if (Object.keys(d).some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return { ok: false, error: 'format' };
  for (const k of ['id', 'employee_id', 'date', 'kind', 'note']) { const v = d[k]; if (v !== undefined && v !== null && typeof v !== 'string') return { ok: false, error: 'format' }; }
  const emp = typeof d.employee_id === 'string' ? d.employee_id.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(emp)) return { ok: false, error: 'employee' };
  if (!shIsDate(d.date)) return { ok: false, error: 'date' };
  const date = d.date as string;
  if (typeof d.kind !== 'string' || !SH_KINDS.includes(d.kind)) return { ok: false, error: 'kind' };
  const id = shiftId(emp, date);
  if (d.id !== undefined && d.id !== null && d.id !== id) return { ok: false, error: 'id' };
  const note = shClean(d.note ?? '', SH_NOTE_MAX);
  const value: { id: string; employee_id: string; date: string; kind: string; note?: string } = { id, employee_id: emp, date, kind: d.kind };
  if (note) value.note = note;
  return { ok: true, value };
}

/** Revérification serveur d'une entrée reçue. `ctx.today` = date du jour à Madagascar. Garde la date de création de l'entrée existante. */
function cleanShift(rec: any, existing: any, actorId: string, now: string, ctx: { today: string }): { ok: true; save: any } | { ok: false; reason: string } {
  const v = checkShift(rec);
  if (!v.ok) return { ok: false, reason: v.error };
  if (!shIsDate(ctx && ctx.today)) return { ok: false, reason: 'format' };
  if (v.value.date < shAddDays(ctx.today, -SH_WINDOW_DAYS) || v.value.date > shAddDays(ctx.today, SH_WINDOW_DAYS)) return { ok: false, reason: 'window' };
  if (existing && (existing.employee_id !== v.value.employee_id || existing.date !== v.value.date)) return { ok: false, reason: 'id' };
  const save: any = { id: v.value.id, employee_id: v.value.employee_id, date: v.value.date, kind: v.value.kind, created_at: existing && typeof existing.created_at === 'string' ? existing.created_at : now, updated_at: now, updated_by: String(actorId).slice(0, 60) };
  if (v.value.note) save.note = v.value.note;
  return { ok: true, save };
}
// ===== END SHIFTS =====

// ===== BEGIN TEAMGOALS (objectifs par salarié et par équipe, M15.3 : copie exacte du bloc de src/utils/teamGoals.ts ; contrôlé par scripts/check-team-goals.ts) =====
const TG_MAX = 40;
const TG_NAME_MAX = 60;
const TG_METRICS = ['done', 'rate'];
const TG_SCOPES = ['team', 'employee'];
const tgClean = (v: unknown, max: number): string => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

type TeamGoalError = 'name' | 'duplicate' | 'limit' | 'scope' | 'employee' | 'metric' | 'target' | 'month' | 'format';
type TeamGoalValue = { id: string; name: string; scope: string; employee_id?: string; metric: string; target: number; month: string };
/** Vérifie un objectif saisi. `others` = les autres objectifs (deux noms identiques refusés, 40 au plus). `month` vide = chaque mois. */
function checkTeamGoal(d: { [k: string]: unknown }, others: Array<{ id: string; name: string }>): { ok: true; value: TeamGoalValue } | { ok: false; error: TeamGoalError } {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'format' };
  if (Object.keys(d).some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return { ok: false, error: 'format' };
  for (const k of ['id', 'name', 'scope', 'employee_id', 'metric', 'month']) { const v = d[k]; if (v !== undefined && v !== null && typeof v !== 'string') return { ok: false, error: 'format' }; }
  const id = tgClean(d.id ?? '', 40);
  if (id && !/^[A-Za-z0-9_-]+$/.test(id)) return { ok: false, error: 'format' };
  const name = tgClean(d.name ?? '', TG_NAME_MAX);
  if (!name) return { ok: false, error: 'name' };
  if (others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase())) return { ok: false, error: 'duplicate' };
  if (!id && others.length >= TG_MAX) return { ok: false, error: 'limit' };
  const scope = d.scope;
  if (typeof scope !== 'string' || !TG_SCOPES.includes(scope)) return { ok: false, error: 'scope' };
  let employee = '';
  if (scope === 'employee') {
    employee = typeof d.employee_id === 'string' ? d.employee_id.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(employee)) return { ok: false, error: 'employee' };
  }
  const metric = d.metric;
  if (typeof metric !== 'string' || !TG_METRICS.includes(metric)) return { ok: false, error: 'metric' };
  const target = d.target;
  if (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > (metric === 'rate' ? 100 : 100000)) return { ok: false, error: 'target' };
  const month = d.month === undefined || d.month === null ? '' : d.month;
  if (month !== '') {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month as string);
    if (!m || Number(m[1]) < 2000 || Number(m[1]) > 2100) return { ok: false, error: 'month' };
  }
  const value: TeamGoalValue = { id, name, scope, metric, target, month: month as string };
  if (scope === 'employee') value.employee_id = employee;
  return { ok: true, value };
}

/** Nettoie une liste reçue (réglages) : les objectifs faux sont ignorés, jamais d'erreur. */
function cleanTeamGoals(list: unknown): TeamGoalValue[] {
  if (!Array.isArray(list)) return [];
  const out: TeamGoalValue[] = [];
  for (const raw of list) {
    if (out.length >= TG_MAX) break;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const id = (raw as { [k: string]: unknown }).id;
    if (typeof id !== 'string' || !id) continue;
    const v = checkTeamGoal(raw as { [k: string]: unknown }, out);
    if (v.ok && !out.some((o) => o.id === v.value.id)) out.push(v.value);
  }
  return out;
}
// ===== END TEAMGOALS =====

// ===== BEGIN BUDGETPLAN (budget prévu contre réel, M15.4 : copie exacte du bloc de src/utils/budgetPlan.ts ; contrôlé par scripts/check-budget-plan.ts) =====
const BP_MAX_AR = 10000000000; // 10 milliards d'Ar par mois : au-delà, c'est une faute de frappe
const bpAmount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= BP_MAX_AR ? Math.round(v) : null);

type MonthlyPlanError = 'revenue' | 'payroll' | 'format';
/** Vérifie le plan saisi : deux montants entiers en Ar par mois, de 0 (pas de prévu) à 10 milliards. */
function checkMonthlyPlan(d: { [k: string]: unknown }): { ok: true; value: { revenue_ar: number; payroll_ar: number } } | { ok: false; error: MonthlyPlanError } {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'format' };
  if (Object.keys(d).some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return { ok: false, error: 'format' };
  const revenue = d.revenue_ar === undefined || d.revenue_ar === null ? 0 : bpAmount(d.revenue_ar);
  if (revenue === null) return { ok: false, error: 'revenue' };
  const payroll = d.payroll_ar === undefined || d.payroll_ar === null ? 0 : bpAmount(d.payroll_ar);
  if (payroll === null) return { ok: false, error: 'payroll' };
  return { ok: true, value: { revenue_ar: revenue, payroll_ar: payroll } };
}

/** Nettoie le plan reçu (réglages) : un montant faux devient 0, jamais d'erreur. */
function cleanMonthlyPlan(raw: unknown): { revenue_ar: number; payroll_ar: number } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { revenue_ar: 0, payroll_ar: 0 };
  const r = raw as { [k: string]: unknown };
  return { revenue_ar: bpAmount(r.revenue_ar) ?? 0, payroll_ar: bpAmount(r.payroll_ar) ?? 0 };
}
// ===== END BUDGETPLAN =====

// ===== BEGIN PRIVACY (prix client et objectifs d'argent : jamais envoyés à un employé ; ce bloc est contrôlé par scripts/check-phase4.ts) =====
// Réglages que seul l'admin reçoit : prix client, objectifs du mois, seuils d'alerte.
const SETTINGS_ADMIN_KEYS: string[] = ["client_price_default_ar", "team_lead_limit_ar", "client_prices_by_type", "goal_missions", "goal_profit_ar", "goal_max_expenses_ar", "alert_unpaid_days", "stock_categories", "stock_spaces", "alert_low_cash_ar", "acct_close", "auto_report", "monthly_plan", "team_goals", "recurring_missions", "mission_templates", "budgets", "health_acks", "pos"];
/** Réglages envoyés à un employé : sans prix client ni objectifs. L'admin reçoit tout. */
const stripSettings = (rec: any, me: any) => {
  if (!rec || (me.role === "admin" || me.role === "accountant")) return rec;
  const out = { ...rec };
  for (const k of SETTINGS_ADMIN_KEYS) delete out[k];
  return out;
};
/** Mission ou session envoyée à un employé : sans le prix client ni le lien vers la fiche client (même pour ses propres sessions). */
const withoutClientPrice = (rec: any, me: any) => {
  if (!rec || (me.role === "admin" || me.role === "accountant") || !("client_price_ar" in rec || "client_id" in rec)) return rec;
  const out = { ...rec };
  delete out.client_price_ar;
  delete out.client_id;
  return out;
};
// ===== END PRIVACY =====

// ===== BEGIN POSSETTINGS (réglages de la Caisse, C6 : copie exacte de src/utils/posSettings.ts ; contrôlée par scripts/check-pos-settings.ts) =====
const POS_KEYS = ["below_zero", "sound", "server_sales", "scanner", "payments", "discounts", "receipt", "client_link", "round_50", "seller_returns", "price_up", "discount_free"] as const;
type PosFlag = (typeof POS_KEYS)[number];
type PosSettings = Partial<Record<PosFlag, boolean>> & { discount_max_pct?: number; price_up_max_pct?: number; seller_return_max_ar?: number; seller_return_hours?: number; shop_name?: string; shop_photo?: string };
/** Seules les clés connues, seulement des vrais/faux. Jamais d'erreur : ce qui est faux est ignoré ; vrai est gardé, le reste = éteint. */
function cleanPosSettings(v: unknown): PosSettings {
  const out: PosSettings = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const k of POS_KEYS) if (Object.prototype.hasOwnProperty.call(v, k) && (v as Record<string, unknown>)[k] === true) out[k] = true;
  const pct = Object.prototype.hasOwnProperty.call(v, "discount_max_pct") ? (v as Record<string, unknown>).discount_max_pct : undefined;
  if (typeof pct === "number" && Number.isInteger(pct) && pct >= 1 && pct <= 100) out.discount_max_pct = pct; // plafond des remises, en % de la vente
  const up = Object.prototype.hasOwnProperty.call(v, "price_up_max_pct") ? (v as Record<string, unknown>).price_up_max_pct : undefined;
  if (typeof up === "number" && Number.isInteger(up) && up >= 1 && up <= 500) out.price_up_max_pct = up; // hausse maximale d'un prix par rapport au prix normal, en %
  const maxAr = Object.prototype.hasOwnProperty.call(v, "seller_return_max_ar") ? (v as Record<string, unknown>).seller_return_max_ar : undefined;
  if (typeof maxAr === "number" && Number.isInteger(maxAr) && maxAr >= 1 && maxAr <= 10000000) out.seller_return_max_ar = maxAr; // plafond d'un retour ou échange fait par un vendeur, en Ar
  const hrs = Object.prototype.hasOwnProperty.call(v, "seller_return_hours") ? (v as Record<string, unknown>).seller_return_hours : undefined;
  if (typeof hrs === "number" && Number.isInteger(hrs) && hrs >= 1 && hrs <= 720) out.seller_return_hours = hrs; // durée maximale après la vente, en heures
  const shopName = Object.prototype.hasOwnProperty.call(v, "shop_name") ? (v as Record<string, unknown>).shop_name : undefined;
  if (typeof shopName === "string" && shopName.trim() && shopName.trim().length <= 60) out.shop_name = shopName.trim(); // nom de la boutique, affiché dans la gestion de la Caisse
  const shopPhoto = Object.prototype.hasOwnProperty.call(v, "shop_photo") ? (v as Record<string, unknown>).shop_photo : undefined;
  if (typeof shopPhoto === "string" && /^https:\/\/[^\s"'<>]{1,500}$/.test(shopPhoto)) out.shop_photo = shopPhoto; // photo de la boutique (lien https d'une image envoyée), comme une photo de profil
  return out;
}
// ===== END POSSETTINGS =====

// ===== BEGIN COMPANY (Conditions de l'entreprise : le serveur revérifie tout ; ce bloc est contrôlé par scripts/check-company.ts) =====
// Les lignes ci-dessous (jusqu'à « Partie propre au serveur ») viennent de src/utils/companyRules.ts. `npm run check:company` vérifie qu'elles donnent le même résultat que le site.
const COMPANY_SPEC = {
  identity: { name: { t: "text", max: 80 }, address: { t: "text", max: 200 }, phone: { t: "text", max: 40 }, email: { t: "email" }, logo_url: { t: "url" }, currency: { t: "text", max: 8 } },
  legal: { tax_id: { t: "text", max: 60 }, register_id: { t: "text", max: 60 }, notes: { t: "lines", n: 10, max: 200 } },
  tax: { vat_enabled: { t: "bool" }, vat_rate: { t: "num", min: 0, max: 100 }, vat_exempt_text: { t: "text", max: 200 } },
  billing: { invoice_prefix: { t: "prefix" }, receipt_prefix: { t: "prefix" }, payment_days: { t: "int", min: 0, max: 365 }, late_penalty_text: { t: "text", max: 300 }, payment_methods_text: { t: "text", max: 200 }, invoice_footer: { t: "text", max: 300 } },
  payroll: { pay_day: { t: "int", min: 0, max: 31 }, pay_rounding: { t: "enum", vals: ["none", "10", "100", "1000"] } },
  leave: { leave_days_per_year: { t: "int", min: 0, max: 60 }, work_days_per_week: { t: "int", min: 0, max: 7 }, late_limit_time: { t: "time" } },
  missions: { validation_hours: { t: "int", min: 0, max: 720 }, refusal_reason_required: { t: "bool" } },
  clients: { new_days: { t: "int", min: 1, max: 365 }, regular_missions: { t: "int", min: 1, max: 100 }, regular_months: { t: "int", min: 1, max: 24 }, strategic_top_pct: { t: "int", min: 1, max: 100 }, strategic_months: { t: "int", min: 1, max: 36 }, strategic_min_missions: { t: "int", min: 1, max: 1e3 }, inactive_days: { t: "int", min: 1, max: 730 } },
  options: { invoice_per: { t: "enum", vals: ["client_month", "mission"] }, quotes_enabled: { t: "bool" }, employee_sees_badges: { t: "bool" }, employee_sees_attention: { t: "bool" }, mission_requires_client: { t: "bool" }, badges_enabled: { t: "bool" }, keep_originals: { t: "bool" } },
  texts: { internal_rules: { t: "text", max: 5e3, multi: true }, customer_terms: { t: "text", max: 5e3, multi: true } },
  modules: { hidden: { t: "text", max: 400 } },
  watch: { validate_hours: { t: "int", min: 0, max: 720 }, active_no_end_hours: { t: "int", min: 0, max: 720 }, late_count: { t: "int", min: 0, max: 100 }, late_window_days: { t: "int", min: 0, max: 365 }, absent_streak_days: { t: "int", min: 0, max: 60 }, refusal_rate_pct: { t: "int", min: 0, max: 100 }, refusal_min_missions: { t: "int", min: 0, max: 1000 }, min_periods: { t: "int", min: 0, max: 60 }, ignore_days: { t: "int", min: 0, max: 365 }, min_duration_minutes: { t: "int", min: 0, max: 600 }, advance_pending_days: { t: "int", min: 0, max: 90 }, inactive_days: { t: "int", min: 0, max: 365 }, strategic_silent_days: { t: "int", min: 0, max: 365 }, dormant_days: { t: "int", min: 0, max: 730 }, others_pct: { t: "int", min: 0, max: 100 }, backup_max_hours: { t: "int", min: 0, max: 720 }, error_hours: { t: "int", min: 0, max: 720 } },
  work: { business_model: { t: "enum", vals: ["", "shop", "workshop", "security", "cleaning", "restaurant", "delivery", "building", "office", "other"] }, pay_default: { t: "enum", vals: ["mission", "day", "hour", "piece", "commission", "fixed"] }, rate_day_ar: { t: "num", min: 0, max: 1e8 }, rate_hour_ar: { t: "num", min: 0, max: 1e8 }, rate_piece_ar: { t: "num", min: 0, max: 1e8 }, rate_commission_ar: { t: "num", min: 0, max: 100 }, rate_fixed_ar: { t: "num", min: 0, max: 1e8 }, stock_gap_pct: { t: "int", min: 0, max: 100 }, stats_lines: { t: "enum", vals: ["money", "all", "none"] }, late_rule: { t: "enum", vals: ["never", "per_minute", "per_15"] }, absence_paid_sick: { t: "bool" }, absence_paid_leave: { t: "bool" }, absence_paid_none: { t: "bool" }, absence_paid_other: { t: "bool" }, employee_entry: { t: "bool" }, sheet_reminder: { t: "enum", vals: ["on", "off"] }, sheet_reminder_hour: { t: "enum", vals: ["12", "13", "14", "15", "16", "17", "18", "19", "20", "21"] } },
};
const COMPANY_DEFAULTS = {
  identity: { name: "", address: "", phone: "", email: "", logo_url: "", currency: "Ar" },
  legal: { tax_id: "", register_id: "", notes: [] },
  tax: { vat_enabled: false, vat_rate: 0, vat_exempt_text: "" },
  billing: { invoice_prefix: "FA-", receipt_prefix: "RC-", payment_days: 30, late_penalty_text: "", payment_methods_text: "", invoice_footer: "" },
  payroll: { pay_day: 0, pay_rounding: "none" },
  leave: { leave_days_per_year: 0, work_days_per_week: 0, late_limit_time: "" },
  missions: { validation_hours: 0, refusal_reason_required: true },
  clients: { new_days: 60, regular_missions: 3, regular_months: 6, strategic_top_pct: 20, strategic_months: 12, strategic_min_missions: 5, inactive_days: 90 },
  options: { invoice_per: "client_month", quotes_enabled: false, employee_sees_badges: true, employee_sees_attention: false, mission_requires_client: true, badges_enabled: true, keep_originals: false },
  texts: { internal_rules: "", customer_terms: "" },
  modules: { hidden: "" },
  watch: { validate_hours: 0, active_no_end_hours: 0, late_count: 0, late_window_days: 0, absent_streak_days: 0, refusal_rate_pct: 0, refusal_min_missions: 0, min_periods: 0, ignore_days: 0, min_duration_minutes: 0, advance_pending_days: 0, inactive_days: 0, strategic_silent_days: 0, dormant_days: 0, others_pct: 0, backup_max_hours: 0, error_hours: 0 },
  work: { business_model: "", pay_default: "mission", rate_day_ar: 0, rate_hour_ar: 0, rate_piece_ar: 0, rate_commission_ar: 0, rate_fixed_ar: 0, stock_gap_pct: 10, stats_lines: "money", late_rule: "never", absence_paid_sick: false, absence_paid_leave: true, absence_paid_none: false, absence_paid_other: false, employee_entry: false, sheet_reminder: "on", sheet_reminder_hour: "18" },
};
const COMPANY_EMPLOYEE_SECTIONS = ["leave"];
const noTags = (s) => s.replace(/<[^>]*>/g, "").replace(/[<>]/g, "");
const noCtl = (s, multi) => multi ? s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "") : s.replace(/[\u0000-\u001F\u007F]+/g, " ");
function cleanField(sp, raw, fallback) {
  if (raw === void 0) return { v: fallback, bad: false };
  const no = { v: fallback, bad: true };
  switch (sp.t) {
    case "text": {
      if (typeof raw !== "string") return no;
      const s = noCtl(noTags(raw), !!sp.multi).trim();
      return s.length > sp.max ? no : { v: sp.multi ? s : s.replace(/\s{2,}/g, " "), bad: false };
    }
    case "bool":
      return typeof raw === "boolean" ? { v: raw, bad: false } : no;
    case "int":
    case "num": {
      if (typeof raw !== "number" && !(typeof raw === "string" && raw.trim() !== "")) return no;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < sp.min || n > sp.max) return no;
      return { v: sp.t === "int" ? Math.round(n) : Math.round(n * 100) / 100, bad: false };
    }
    case "enum":
      return typeof raw === "string" && sp.vals.includes(raw) ? { v: raw, bad: false } : no;
    case "time":
      return typeof raw === "string" && (raw === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) ? { v: raw, bad: false } : no;
    case "email":
      return typeof raw === "string" && (raw === "" || raw.length <= 120 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(raw)) ? { v: raw, bad: false } : no;
    case "url":
      return typeof raw === "string" && (raw === "" || raw.length <= 300 && /^https:\/\/[^\s<>"']+$/.test(raw)) ? { v: raw, bad: false } : no;
    case "prefix": {
      if (typeof raw !== "string") return no;
      const s = raw.replace(/[^A-Za-z0-9\-_/]/g, "");
      return s.length > 10 ? no : { v: s, bad: false };
    }
    case "lines": {
      if (!Array.isArray(raw)) return no;
      const out = [];
      for (const x of raw) {
        if (typeof x !== "string") return no;
        const s = noCtl(noTags(x), false).trim().replace(/\s{2,}/g, " ");
        if (s.length > sp.max) return no;
        if (s) out.push(s);
      }
      return out.length > sp.n ? no : { v: out, bad: false };
    }
  }
}
function cleanCompany(input, base = COMPANY_DEFAULTS) {
  const errors = [];
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  if (input !== void 0 && input !== null && src !== input) errors.push("(tout)");
  const out = {};
  for (const sec of Object.keys(COMPANY_SPEC)) {
    const rawSec = src[sec] && typeof src[sec] === "object" && !Array.isArray(src[sec]) ? src[sec] : {};
    if (src[sec] !== void 0 && rawSec !== src[sec]) errors.push(sec);
    out[sec] = {};
    for (const k of Object.keys(COMPANY_SPEC[sec])) {
      const fb = base?.[sec]?.[k] ?? COMPANY_DEFAULTS[sec][k];
      const r = cleanField(COMPANY_SPEC[sec][k], rawSec[k], fb);
      if (r.bad) errors.push(`${sec}.${k}`);
      out[sec][k] = Array.isArray(r.v) ? [...r.v] : r.v;
    }
  }
  return { value: out, errors };
}
const readCompany = (settingsCompany) => cleanCompany(settingsCompany).value;
function companyForEmployee(c) {
  const full = readCompany(c);
  // Les 3 réglages « Badges » (oui/non, rien d'argent) : sans eux le salarié ne peut pas savoir si sa page « Ma performance » est ouverte (module 3).
  const { badges_enabled, employee_sees_badges, employee_sees_attention } = full.options;
  return { leave: full.leave, texts: { internal_rules: full.texts.internal_rules }, options: { badges_enabled, employee_sees_badges, employee_sees_attention }, modules: full.modules };
}
function companyDiff(before, after) {
  const out = [];
  for (const sec of Object.keys(COMPANY_SPEC)) for (const k of Object.keys(COMPANY_SPEC[sec])) {
    const a = before[sec][k], b = after[sec][k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: `${sec}.${k}`, before: (Array.isArray(a) ? a.join(" | ") : String(a)).slice(0, 120) });
  }
  return out;
}

// ----- Partie propre au serveur -----
const COMPANY_LOG_MAX = 100;
/** Employé : jamais le journal des changements, et seulement le règlement et les congés dans `company` (rien d'argent ni de TVA). Comptable : tout sauf les tarifs de paie du travail. */
const stripCompany = (rec, me) => {
  if (!rec || me.role === "admin") return rec;
  // Le comptable garde les conditions et le journal, mais pas les tarifs de paie du travail (jour, heure, pièce, salaire fixe).
  if (me.role === "accountant") return rec.company && rec.company.work ? { ...rec, company: { ...rec.company, work: { ...rec.company.work, rate_day_ar: 0, rate_hour_ar: 0, rate_piece_ar: 0, rate_commission_ar: 0, rate_fixed_ar: 0 } } } : rec;
  const out = { ...rec };
  delete out.company_log;
  if (out.company) out.company = companyForEmployee(out.company);
  // Le Chef d'équipe a besoin du MODÈLE d'entreprise (pour la Feuille du jour), jamais des tarifs (M26.6b)
  if (out.company && me.role === "team_lead") out.company = { ...out.company, work: { business_model: (rec.company && rec.company.work && typeof rec.company.work.business_model === "string") ? rec.company.work.business_model : "" } };
  return out;
};
/** Réglages écrits par l'admin : `company` est revérifié champ par champ ; le journal est écrit ici (date, auteur, valeur d'avant), jamais pris du navigateur. */
const cleanSettingsRecord = (rec, existing, me, now) => {
  const base = cleanCompany(existing && existing.company).value;
  const sent = rec.company === undefined ? existing && existing.company : rec.company; // ancien site qui n'envoie pas `company` : on garde l'existant
  const value = cleanCompany(sent, base).value;
  const old = Array.isArray(existing && existing.company_log) ? existing.company_log : [];
  const fresh = companyDiff(base, value).map((d) => ({ at: now, by: String(me.id), by_name: String(me.name || me.username || "").slice(0, 80), path: d.path, before: d.before }));
  return { ...rec, company: value, company_log: [...old, ...fresh].slice(-COMPANY_LOG_MAX) };
};
// ===== END COMPANY =====

// ===== BEGIN AUDIT (journal d'audit : qui a fait quoi et quand ; lecture réservée à l'administrateur ; ce bloc est contrôlé par scripts/check-audit.ts) =====
const AUDIT_ACTIONS = ["invoice_issue", "invoice_cancel", "invoice_pay", "delete", "tariff_change", "settings_change", "company_change", "cash_change", "invoice_void_payment", "user_create", "user_password", "signup_decision", "profile_decision", "reset_decision", "payroll_close", "payroll_reopen", "payroll_pay", "backup_now", "backup_restore", "mission_decision", "login_locked", "totp_on", "totp_off", "totp_reset", "backup_import", "pos_return", "pos_exchange", "pos_product_add", "accounting_sync", "accounting_post", "accounting_reverse", "accounting_close", "accounting_reopen", "access_request", "access_approved", "access_refused", "access_changed", "force_logout", "account_switch", "chat_mark", "chat_ephemeral", "super_password", "super_rename", "super_block", "super_backup", "space_delete"];
const AUDIT_KEEP_DAYS = 365;
const AUDIT_TARIFF_KEYS = ["price_per_million", "client_price_default_ar", "client_prices_by_type"];
const AUDIT_SETTINGS_SKIP = ["company", "company_log", "budgets", "mission_templates", "health_acks", "stock_categories", "stock_spaces"];
const auditCut = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
function buildAuditEntry(me: any, action: string, target: any, detail: unknown, at: string, rand: string): any | null {
  if (!AUDIT_ACTIONS.includes(action)) return null;
  const t = target || {};
  return {
    id: `${at.replace(/\D/g, "").slice(0, 17)}-${auditCut(rand, 8)}`,
    at, by: auditCut(me && me.id, 80), by_name: auditCut((me && (me.name || me.username)) || "", 80), action,
    target_type: auditCut(t.type, 30), target_id: auditCut(t.id, 80), target_label: auditCut(t.label, 80), detail: auditCut(detail, 300),
  };
}
function auditLabelOf(d: any): string {
  if (!d || typeof d !== "object") return "";
  return auditCut(d.number || d.name || d.client_name || d.title || d.username || d.id || "", 80);
}
const auditShow = (v: unknown) => auditCut(v !== null && typeof v === "object" ? JSON.stringify(v) : v, 60) || "—";
function auditChanges(before: any, after: any, keys: string[]): string[] {
  const out: string[] = [];
  for (const k of keys) {
    const a = before ? before[k] : undefined, b = after ? after[k] : undefined;
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${k} : ${auditShow(a)} → ${auditShow(b)}`);
  }
  return out;
}
function auditSettingsKeys(before: any, after: any): string[] {
  const keys = new Set<string>([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const out: string[] = [];
  for (const k of [...keys].sort()) {
    if (AUDIT_SETTINGS_SKIP.includes(k) || AUDIT_TARIFF_KEYS.includes(k)) continue;
    if (JSON.stringify((before || {})[k]) !== JSON.stringify((after || {})[k])) out.push(k);
  }
  return out.slice(0, 12);
}
const auditCutoffMs = (nowMs: number) => nowMs - AUDIT_KEEP_DAYS * 86400_000;
// ===== END AUDIT =====

const SB_URL = Deno.env.get("SUPABASE_URL") || "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });
const SECRET = createHash("sha256").update("df-session:" + SB_KEY).digest("hex");
const RESETS = "df_resets";
const ACCESS_REQ = "df_access_requests"; // demandes de connexion hors horaires (une ligne par personne)
const SIGNUPS = "df_signups";
const PROFILE_REQ = "df_profile_requests";
const PRESENCE = "df_presence";
const ATTENDANCE = "df_attendance";
const BUCKET = "df-files";
const CHAT_READS = "df_chat_reads";
const GROUP_PREFIX = "grp_";
const EDIT_WINDOW_MS = 15 * 60 * 1000; // comme WhatsApp : on peut modifier son message pendant 15 minutes
// Cloudinary : le nom du cloud n'est pas secret ; la clé API et le secret sont lus dans le coffre-fort (Vault)
const CLD_CLOUD = SITE.cloudinaryCloud; // lu dans site-config.ts (généré depuis site.config.json)
const CLD_PREFIX = `https://res.cloudinary.com/${CLD_CLOUD}/image/upload/`;
const OPEN_STATUS = ["pending_start", "active", "pending_end"];
const EMP_POST_TARGET = [...OPEN_STATUS, "force_released"];
// Une MISSION ouverte : une ligne de la feuille du jour en attente de validation (saisie du chef, champ work_type) n'est PAS une mission en cours (copie de la règle `isOpenMission` du site)
async function hasOpenMission(userId: string): Promise<boolean> {
  const { data } = await sb.from(T.posts).select('id,work_type:data->>work_type').eq('data->>employee_id', userId).in('data->>status', OPEN_STATUS).limit(200);
  return (data || []).some((r: any) => !r.work_type);
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey, x-df-action-id, x-df-device-time",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// ---------- crypto ----------
const hashPw = (pw: string) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(pw, salt, 64).toString('hex')}`;
};
const checkPw = (pw: string, stored: string) => {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const a = Buffer.from(scryptSync(pw, salt, 64).toString('hex'));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
};
const sign = (payload: object) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};
const verify = (tok: string): { uid: string; exp: number; by?: string } | null => {
  const [body, sig] = (tok || '').split('.');
  if (!body || !sig || !SECRET) return null;
  const good = createHmac('sha256', SECRET).update(body).digest('base64url');
  if (good.length !== sig.length || !timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
};

// ---------- helpers ----------
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// Motif de refus : obligatoire (3 à 300 caractères), montré ensuite à la personne concernée
const reasonOf = (b: any) => String(b?.reason || '').trim().slice(0, 300);
const REASON_ERR = 'Écris un motif de refus (3 caractères minimum).';
const getUserRow = async (id: string) => {
  const { data } = await sb.from(T.users).select('data').eq('id', id).maybeSingle();
  return data?.data as any | null;
};
// Changement de compte (admin) : un jeton « emprunté » porte `by` (l'admin qui l'a demandé). La marque est tenue À CÔTÉ de la fiche (jamais écrite dans la fiche, qui est réécrite ailleurs) : `impBy.get(me)`.
const impBy = new WeakMap<object, string>();
const authenticate = async (req: any) => {
  const h = String(req.headers.authorization || '');
  const p = verify(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!p) return null;
  const user = await getUserRow(p.uid);
  if (!user || user.status === 'blocked') return null;
  if (typeof p.by === 'string' && p.by) {
    // Un jeton emprunté ne vaut que si l'admin qui l'a demandé existe encore, est toujours admin et n'est pas bloqué (rôle retiré = emprunt fini)
    const adm = await getUserRow(p.by);
    if (!adm || (adm.role !== 'admin' && !isSuperUser(adm)) || adm.status === 'blocked') return null;
    impBy.set(user, p.by);
  }
  return user as any;
};

// ---------- accès selon l'heure du shift (heure de Madagascar, UTC+3) ----------
let stCache: { at: number; data: any } | null = null;
const getSettings = async () => {
  if (stCache && Date.now() - stCache.at < 60_000) return stCache.data;
  const { data } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  stCache = { at: Date.now(), data: data?.data || {} };
  return stCache.data;
};
const toMin = (s: unknown, dflt: number) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : dflt;
};
// Vrai si l'heure `now` est dans le shift, élargi de `access_before_min` avant le début et de
// `access_after_min` après la fin (60 min par défaut). Le shift de nuit passe minuit.
const accessMargins = (st: any) => {
  const n = (v: unknown) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? 60 : Math.max(0, Number(v)));
  return { before: n(st.access_before_min), after: n(st.access_after_min) };
};
const fmtMin = (m: number) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
const inShiftWindow = (shift: 'day' | 'night', st: any, now: Date): boolean => {
  const s = shift === 'night' ? toMin(st.night_shift_start, 20 * 60) : toMin(st.day_shift_start, 8 * 60);
  const e = shift === 'night' ? toMin(st.night_shift_end, 6 * 60) : toMin(st.day_shift_end, 18 * 60);
  const { before, after } = accessMargins(st);
  const len = ((e - s + 1440) % 1440) || 1440;
  if (len + before + after >= 1440) return true;
  const from = (s - before + 1440) % 1440;
  const to = (e + after) % 1440;
  const m = (now.getUTCHours() * 60 + now.getUTCMinutes() + 180) % 1440;
  return from <= to ? m >= from && m < to : m >= from || m < to;
};
// ===== BEGIN WORKDAYS (jours de travail réglables ; copie de src/utils/workDays.ts, comparée par scripts/check-work-days.ts) =====
const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5, 6];
const cleanWorkDays = (v) => {
  if (!Array.isArray(v)) return [...DEFAULT_WORK_DAYS];
  const out = [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
  return out.length ? out : [...DEFAULT_WORK_DAYS];
};
const weekdayOf = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay();
const isWorkDay = (dateStr, workDays) => cleanWorkDays(workDays).includes(weekdayOf(dateStr));
// Jour de travail d'un instant : le shift de nuit commence la veille au soir, donc avant midi (heure de Madagascar) = jour précédent.
const workDateOf = (shift, now) => {
  const mada = new Date(now.getTime() + 3 * 3600 * 1000);
  if (shift === 'night' && mada.getUTCHours() < 12) mada.setUTCDate(mada.getUTCDate() - 1);
  return mada.toISOString().slice(0, 10);
};
// ===== END WORKDAYS =====
// ===== BEGIN ACCESSUNTIL (copie serveur : mêmes lignes) =====
const hhmm = (s: unknown, dflt: number) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : dflt;
};
/** Prochaine fin de vacation (heure de Madagascar), strictement après `nowMs`. */
export const shiftEndMs = (shift: 'day' | 'night', st: any, nowMs: number): number => {
  const endMin = shift === 'night' ? hhmm(st?.night_shift_end, 6 * 60) : hhmm(st?.day_shift_end, 18 * 60);
  const local = nowMs + 3 * 3600 * 1000;
  let end = Math.floor(local / 86400000) * 86400000 + endMin * 60000;
  if (end <= local) end += 86400000;
  return end - 3 * 3600 * 1000;
};
/** Fin d'une autorisation : fin de vacation (si elle est à plus de 14 h, 4 h à la place), 1/2/4/8/12 h, ou une heure précise (dans les 48 h). null = demande invalide. */
export const resolveAccessUntil = (shift: 'day' | 'night', st: any, nowMs: number, mode: unknown, value: unknown): number | null => {
  if (mode === 'hours') { const h = Number(value); return [1, 2, 4, 8, 12].includes(h) ? nowMs + h * 3600000 : null; }
  if (mode === 'until') { const t = typeof value === 'number' ? value : Date.parse(String(value || '')); return Number.isFinite(t) && t > nowMs && t <= nowMs + 48 * 3600000 ? t : null; }
  const e = shiftEndMs(shift, st, nowMs);
  return e - nowMs > 14 * 3600000 ? nowMs + 4 * 3600000 : e;
};
// ===== END ACCESSUNTIL =====
// ===== BEGIN SHIFTMODE (copie serveur : mêmes lignes) =====
const cleanShiftMode = (v: unknown): 'both' | 'normal' | 'day' | 'night' => (v === 'normal' || v === 'day' || v === 'night' ? v : 'both');
/** La vacation qui compte vraiment pour une personne : en mode normal ou « jour seulement » c'est le jour, en « nuit seulement » la nuit, sinon celle de la personne. */
const effShift = (shift: unknown, mode: unknown): 'day' | 'night' => {
  const m = cleanShiftMode(mode);
  return m === 'night' ? 'night' : m === 'day' || m === 'normal' ? 'day' : shift === 'night' ? 'night' : 'day';
};
// ===== END SHIFTMODE =====
// Opérateur, Comptable et Chef d'équipe (jamais le responsable) : « auto » = seulement pendant sa vacation ET un jour de travail ; « allow » = toute heure ; « block » = jamais.
// Une session en cours (début ou fin à valider) garde l'accès jusqu'à sa fin.
async function shiftAccess(user: any): Promise<{ ok: boolean; message?: string; block?: boolean }> {
  if (user.role === 'admin' || !['employee', 'accountant', 'team_lead'].includes(user.role)) return { ok: true };
  if (user.access_mode === 'block') return { ok: false, block: true, message: "Ton accès est bloqué par l'administrateur." };
  if (user.access_mode === 'allow') return { ok: true };
  if (user.access_until && Date.parse(user.access_until) > Date.now()) return { ok: true }; // autorisation du responsable (demande hors horaires) encore valable
  const st = await getSettings();
  const shift = effShift(user.shift, st.shift_mode);
  const now = new Date();
  if (inShiftWindow(shift, st, now)) {
    if (isWorkDay(workDateOf(shift, now), st.work_days)) return { ok: true };
    if (await hasOpenMission(user.id)) return { ok: true };
    return { ok: false, message: "Aujourd'hui n'est pas un jour de travail. Si tu dois travailler, contacte l'administrateur." };
  }
  if (await hasOpenMission(user.id)) return { ok: true };
  const from = shift === 'night' ? st.night_shift_start || '20:00' : st.day_shift_start || '08:00';
  const to = shift === 'night' ? st.night_shift_end || '06:00' : st.day_shift_end || '18:00';
  const startMin = toMin(shift === 'night' ? st.night_shift_start : st.day_shift_start, shift === 'night' ? 20 * 60 : 8 * 60);
  const opens = fmtMin(startMin - accessMargins(st).before);
  return { ok: false, message: `Ta vacation ${shift === 'night' ? 'de nuit' : 'de jour'} est de ${from} à ${to}. Tu peux te connecter à partir de ${opens}.` };
}

// Mode maintenance (Réglages) : les boosters sont refusés avec le message de l'admin ; l'admin entre toujours.
async function maintenanceMessage(user: any): Promise<string | null> {
  if (!isOperator(user.role)) return null; // admin, Comptable et Chef d'équipe entrent toujours
  const st = await getSettings();
  if (!st.maintenance_on) return null;
  return String(st.maintenance_message || '').trim().slice(0, 300) || 'Le site est en maintenance. Réessaie un peu plus tard.';
}

// ---------- présence (en ligne, temps de connexion, file d'attente « sans poste ») ----------
const dayOf = (d: Date) => new Date(d.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10); // jour à Madagascar (UTC+3)
const ALIVE_MS = 5 * 60 * 1000;
// Rôles dont on suit l'arrivée, le départ et le « en ligne » : opérateur, chef d'équipe, comptable (pas l'administrateur). Seul l'opérateur compte pour la file d'attente et les vacations (voir `isOperator`).
const isTrackedRole = (role: unknown): boolean => role === "employee" || role === "team_lead" || role === "accountant";
async function touchPresence(me: any) {
  if (impBy.has(me)) return; // compte emprunté par un admin : jamais d'arrivée, de départ ni de « en ligne » à la place de la personne
  const now = new Date();
  const day = dayOf(now);
  const { data: row } = await sb.from(PRESENCE).select('*').eq('user_id', me.id).maybeSingle();
  let sec = row && row.day === day ? row.online_sec : 0;
  if (row && row.day === day) {
    const gap = (now.getTime() - new Date(row.last_seen).getTime()) / 1000;
    if (gap > 0 && gap <= 120) sec += Math.round(gap); // on compte le temps entre deux signes de vie rapprochés
  }
  await sb.from(PRESENCE).upsert({ user_id: me.id, last_seen: now.toISOString(), day, online_sec: sec, waiting_since: row?.waiting_since ?? null });
  try { await touchAttendance(me, now); } catch (e) { console.error('attendance error:', e); }
}

// ---------- historique d'arrivée par jour (première connexion, temps connecté) ----------
// Jour de travail du booster : le shift de nuit commence la veille au soir, donc avant midi (heure de Madagascar) = jour précédent.
const attendanceDay = (me: any, now: Date): string => {
  const mada = new Date(now.getTime() + 3 * 3600 * 1000);
  if (me.shift === 'night' && mada.getUTCHours() < 12) mada.setUTCDate(mada.getUTCDate() - 1);
  return mada.toISOString().slice(0, 10);
};
const attMem = new Map<string, { day: string; at: number }>(); // limite les écritures : 1 par minute et par booster
// Connexions du jour (BTK, 2026-10-29) : une « session » = de la connexion au dernier signe de vie, ou à la déconnexion. Retour : la colonne `sessions` peut rester (vide ou pleine), l'ancien code l'ignore.
const SESSION_GAP_MS = 150_000; // plus de 150 s sans signe de vie : la session est finie (fin = dernier signe de vie), la suivante est une nouvelle connexion
const SESSIONS_MAX = 40;
const nextSessions = (prev: any, now: Date): any[] => {
  const list = Array.isArray(prev) ? prev.map((x: any) => ({ ...x })) : [];
  const t = now.toISOString();
  const last = list[list.length - 1];
  if (last && !last.out && now.getTime() - new Date(last.last).getTime() <= SESSION_GAP_MS) last.last = t;
  else list.push({ in: t, last: t });
  return list.slice(-SESSIONS_MAX);
};
async function touchAttendance(me: any, now: Date) {
  const day = attendanceDay(me, now);
  const mem = attMem.get(me.id);
  if (mem && mem.day === day && now.getTime() - mem.at < 60_000) return;
  const { data: row } = await sb.from(ATTENDANCE).select('*').eq('user_id', me.id).eq('day', day).maybeSingle();
  let sec = row?.online_sec ?? 0;
  if (row) {
    const gap = (now.getTime() - new Date(row.last_seen).getTime()) / 1000;
    if (gap > 0 && gap <= 150) sec += Math.round(gap);
  }
  await sb.from(ATTENDANCE).upsert({ user_id: me.id, day, first_seen: row?.first_seen ?? now.toISOString(), last_seen: now.toISOString(), online_sec: sec, sessions: nextSessions(row?.sessions, now) });
  attMem.set(me.id, { day, at: now.getTime() });
}
// Déconnexion : la session ouverte reçoit son heure de fin. N'échoue jamais.
async function closeAttendanceSession(me: any) {
  try {
    const now = new Date();
    attMem.delete(me.id);
    const day = attendanceDay(me, now);
    const { data: row } = await sb.from(ATTENDANCE).select('sessions').eq('user_id', me.id).eq('day', day).maybeSingle();
    const list = Array.isArray(row?.sessions) ? row.sessions.map((x: any) => ({ ...x })) : [];
    const last = list[list.length - 1];
    if (!last || last.out) return;
    last.out = now.toISOString(); last.last = now.toISOString();
    await sb.from(ATTENDANCE).update({ sessions: list }).eq('user_id', me.id).eq('day', day);
  } catch (e) { console.error('attendance logout error:', e); }
}
// L'admin voit tous les boosters du jour demandé ; un booster ne voit que le sien.
async function attendanceRoute(req: any, res: any, me: any) {
  const day = String(req.query.day || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ error: 'Jour invalide.' });
  let q = sb.from(ATTENDANCE).select('user_id,day,first_seen,last_seen,online_sec,sessions').eq('day', day);
  if (me.role !== 'admin') q = q.eq('user_id', me.id);
  const { data } = await q;
  return res.json({ rows: data || [] });
}
const queueOf = (rows: any[], meId: string) => {
  const now = Date.now();
  const waiting = rows
    .filter((r: any) => r.waiting_since && now - new Date(r.last_seen).getTime() < ALIVE_MS)
    .sort((a: any, b: any) => String(a.waiting_since).localeCompare(String(b.waiting_since)));
  const i = waiting.findIndex((r: any) => r.user_id === meId);
  return i < 0 ? null : { waiting_since: waiting[i].waiting_since, position: i + 1, total: waiting.length };
};
async function queueRoute(req: any, res: any, me: any) {
  if (me.role !== 'employee') return res.status(403).json({ error: 'Réservé aux opérateurs.' });
  const join = req.body?.join === true;
  if (join) {
    if (await hasOpenMission(me.id)) return res.status(409).json({ error: 'Tu as déjà une mission en cours.' });
  }
  await touchPresence(me);
  const { data: row } = await sb.from(PRESENCE).select('waiting_since').eq('user_id', me.id).maybeSingle();
  const next = join ? row?.waiting_since || new Date().toISOString() : null;
  await sb.from(PRESENCE).update({ waiting_since: next }).eq('user_id', me.id);
  return res.json({ ok: true });
}

// ---------- login ----------
// Si le pseudo + mot de passe correspondent à une demande d'inscription ou de nouveau mot de passe,
// on explique l'état de la demande (seulement si le mot de passe saisi est bien celui de la demande).
const authNotice = async (uname: string, password: string): Promise<string | null> => {
  try {
    const { data: su } = await sb.from(SIGNUPS).select('data').eq('id', `signup-${uname}`).maybeSingle();
    const sg = su?.data;
    if (sg && sg.password_hash && checkPw(password, sg.password_hash)) {
      if (sg.status === 'pending') return "Ton inscription est en attente de validation par l'administrateur.";
      if (sg.status === 'rejected') return `Inscription refusée : ${sg.reason || 'sans motif'}`;
    }
    const { data: c } = await sb.from('df_credentials').select('user_id').eq('username', uname).maybeSingle();
    if (c) {
      const { data: rs } = await sb.from(RESETS).select('data').eq('id', `reset-${c.user_id}`).maybeSingle();
      const r = rs?.data;
      if (r && r.password_hash && checkPw(password, r.password_hash)) {
        if (r.status === 'pending') return 'Ton changement de mot de passe est en attente de validation. En attendant, utilise ton ancien mot de passe.';
        if (r.status === 'rejected') return `Changement de mot de passe refusé : ${r.reason || 'sans motif'}. Utilise ton ancien mot de passe.`;
      }
    }
  } catch (e) { console.error('notice error:', e); }
  return null;
};

// ===== BEGIN LOGINGUARD (blocage après trop d'essais de connexion ; ce bloc est contrôlé par scripts/check-login-guard.ts) =====
const GUARD = {
  windowSec: 900, // 15 min sans nouvel essai raté : le compteur est oublié
  account: { free: 5, baseSec: 60, maxSec: 1800, adminMaxSec: 300 },
  ip: { free: 20, baseSec: 60, maxSec: 1800 },
};
type GuardKind = 'account' | 'ip';
interface Attempt { fails: number; locks: number; last_at: number; locked_until: number }

const nat = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 8_640_000_000_000_000) : 0);
const EMPTY: Attempt = { fails: 0, locks: 0, last_at: 0, locked_until: 0 };

/** Ce qui vient de la base est nettoyé : une ligne abîmée = aucun compteur (jamais de blocage par erreur). */
function cleanAttempt(raw: unknown): Attempt | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  return { fails: Math.min(nat(r.fails), 1000), locks: Math.min(nat(r.locks), 100), last_at: nat(r.last_at), locked_until: nat(r.locked_until) };
}

/** Secondes d'attente restantes (0 = pas de délai). */
function lockLeftSec(a: Attempt | undefined, nowMs: number): number {
  const c = cleanAttempt(a);
  if (!c || c.locked_until <= nowMs) return 0;
  return Math.ceil((c.locked_until - nowMs) / 1000);
}

/** Un essai raté de plus : met le compteur à jour et dit si un délai commence maintenant. */
function afterFailure(prev: Attempt | undefined, nowMs: number, kind: GuardKind, adminAccount = false): { next: Attempt; lockedNow: boolean; lockSec: number } {
  let p: Attempt = cleanAttempt(prev) || EMPTY;
  if (nowMs - Math.max(p.last_at, p.locked_until) > GUARD.windowSec * 1000) p = EMPTY; // plus rien depuis longtemps : on oublie
  if (p.locked_until > nowMs) return { next: p, lockedNow: false, lockSec: 0 }; // déjà en délai : on ne le rallonge pas
  const spec = GUARD[kind];
  const fails = p.fails + 1;
  if (fails < spec.free) return { next: { fails, locks: p.locks, last_at: nowMs, locked_until: 0 }, lockedNow: false, lockSec: 0 };
  const locks = Math.min(p.locks + 1, 100);
  const cap = kind === 'account' && adminAccount ? GUARD.account.adminMaxSec : spec.maxSec;
  const lockSec = Math.min(cap, spec.baseSec * 2 ** Math.min(locks - 1, 20));
  return { next: { fails: 0, locks, last_at: nowMs, locked_until: nowMs + lockSec * 1000 }, lockedNow: true, lockSec };
}

/** Faut-il refuser l'essai avant même de regarder le mot de passe ? On attend le délai le plus long des deux (compte, adresse). */
function guardDecision(account: Attempt | undefined, ip: Attempt | undefined, nowMs: number): { blocked: boolean; waitSec: number } {
  const waitSec = Math.max(lockLeftSec(account, nowMs), lockLeftSec(ip, nowMs));
  return { blocked: waitSec > 0, waitSec };
}

/** Phrase montrée à la personne (la même, que le compte existe ou non : on ne dit rien de plus à un inconnu). */
function retryMessage(waitSec: number): string {
  const s = Math.max(1, Math.ceil(waitSec));
  if (s < 60) return `Trop d'essais. Réessayez dans ${s} seconde${s > 1 ? 's' : ''}.`;
  const m = Math.ceil(s / 60);
  return `Trop d'essais. Réessayez dans ${m} minute${m > 1 ? 's' : ''}.`;
}

/** Clés de la table : une pour le compte tapé, une pour l'adresse. Une adresse qui n'a pas la forme d'une adresse IP n'est pas comptée. */
function guardKeys(username: string, ip: string): { account: string; ip: string | null } {
  const u = String(username ?? '').trim().toLowerCase().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60); // même écriture que la recherche du compte : « a dmin » n'est pas « admin »
  const addr = String(ip ?? '').trim();
  return { account: `a:${u || '_'}`, ip: /^[0-9a-fA-F:.]{3,45}$/.test(addr) ? `i:${addr}` : null };
}
// ===== END LOGINGUARD =====

const LOGIN_ATTEMPTS = "df_login_attempts";
/** Lit un compteur. En cas d'erreur (table absente, base lente) : AUCUN compteur : une panne du blocage ne doit jamais empêcher quelqu'un de se connecter. */
async function guardRead(key: string | null): Promise<Attempt | undefined> {
  if (!key) return undefined;
  const { data, error } = await sb.from(LOGIN_ATTEMPTS).select("data").eq("id", key).maybeSingle();
  if (error) { console.error("login guard:", error.message); return undefined; }
  return cleanAttempt(data?.data);
}
async function guardCheck(uname: string, ip: string): Promise<{ blocked: boolean; waitSec: number }> {
  try {
    const k = guardKeys(uname, ip);
    const [a, i] = await Promise.all([guardRead(k.account), guardRead(k.ip)]);
    return guardDecision(a, i, Date.now());
  } catch (err) { console.error("login guard:", err); return { blocked: false, waitSec: 0 }; }
}
/** Un essai raté : on met à jour le compteur du compte et celui de l'adresse ; quand un délai commence, une ligne est écrite dans le journal d'audit. Ne plante jamais. */
async function guardFail(uname: string, ip: string, adminAccount: boolean) {
  try {
    const k = guardKeys(uname, ip);
    const now = Date.now();
    const list: [string | null, GuardKind][] = [[k.account, "account"], [k.ip, "ip"]];
    for (const [key, kind] of list) {
      if (!key) continue;
      const r = afterFailure(await guardRead(key), now, kind, adminAccount);
      const { error } = await sb.from(LOGIN_ATTEMPTS).upsert({ id: key, data: r.next, updated_at: new Date().toISOString() });
      if (error) { console.error("login guard:", error.message); continue; }
      if (r.lockedNow) await auditLog({ id: "system", name: "Système" }, "login_locked", { type: "login", id: key, label: key.slice(2) }, `Délai de ${r.lockSec} s après des essais ratés`);
    }
    if (Math.random() < 0.05) await sb.from(LOGIN_ATTEMPTS).delete().lt("updated_at", new Date(Date.now() - 2 * 86400000).toISOString());
  } catch (err) { console.error("login guard:", err); }
}
/** Bon mot de passe : le compteur du compte repart à zéro (celui de l'adresse s'éteint tout seul). */
async function guardClear(uname: string) {
  try { await sb.from(LOGIN_ATTEMPTS).delete().eq("id", guardKeys(uname, "").account); } catch (err) { console.error("login guard:", err); }
}

// (Les règles de la double étape sont dans ./totp.ts ; les routes totp-* et la base restent ici.)

const TOTP_TABLE = "df_totp";
interface TotpRow { secret: string; enabled: boolean; last_step: number; backup: string[]; created_at: string }
/** Lit la ligne d'un compte. Panne de lecture = on lève une erreur : on ne laisse JAMAIS passer un compte protégé par erreur. */
async function totpGet(uid: string): Promise<TotpRow | null> {
  const { data, error } = await sb.from(TOTP_TABLE).select("data").eq("id", uid).maybeSingle();
  if (error) throw new Error("totp: " + error.message);
  const d: any = data?.data;
  if (!d || typeof d.secret !== "string") return null;
  return { secret: d.secret, enabled: d.enabled === true, last_step: nat(d.last_step), backup: Array.isArray(d.backup) ? d.backup.filter((x: any) => typeof x === "string").slice(0, 20) : [], created_at: String(d.created_at || "") };
}
async function totpPut(uid: string, row: TotpRow) {
  const { error } = await sb.from(TOTP_TABLE).upsert({ id: uid, data: row, updated_at: new Date().toISOString() });
  if (error) throw new Error("totp: " + error.message);
}
const totpRandom = (n: number) => crypto.getRandomValues(new Uint8Array(n));
/** Vérifie un code à 6 chiffres OU un code de secours. Rend {ok, row} (row à enregistrer si ok). */
async function totpCheck(uid: string, row: TotpRow, raw: unknown): Promise<{ ok: boolean; row: TotpRow }> {
  const step = await verifyTotp(row.secret, raw, Date.now(), row.last_step);
  if (step !== null) return { ok: true, row: { ...row, last_step: step } };
  const bc = cleanBackupCode(raw);
  if (bc) {
    const h = await backupHash(uid, bc);
    if (row.backup.includes(h)) return { ok: true, row: { ...row, backup: row.backup.filter(x => x !== h) } };
  }
  return { ok: false, row };
}
async function newBackupCodes(uid: string): Promise<{ codes: string[]; hashes: string[] }> {
  const codes: string[] = [], hashes: string[] = [];
  for (let i = 0; i < TOTP.backupCount; i++) { const c = backupCodeFromBytes(totpRandom(TOTP.backupLen)); codes.push(c); hashes.push(await backupHash(uid, c)); }
  return { codes, hashes };
}
async function passwordOk(uid: string, password: unknown): Promise<boolean> {
  const { data: c } = await sb.from("df_credentials").select("password_hash").eq("user_id", uid).maybeSingle();
  return !!c && typeof password === "string" && checkPw(password, c.password_hash);
}

// Routes avec session. Un seul compte à la fois, rien n'est jamais renvoyé du secret après l'activation.
async function totpStatus(_req: any, res: any, me: any) {
  if (!canUseTotp(me.role)) return res.json({ eligible: false, enabled: false, backup_left: 0 });
  try { const r = await totpGet(me.id); return res.json({ eligible: true, enabled: !!r?.enabled, backup_left: r?.enabled ? r.backup.length : 0 }); }
  catch (e) { console.error(e); return res.status(500).json({ error: "Lecture impossible, réessaie." }); }
}
async function totpStart(req: any, res: any, me: any) {
  if (!canUseTotp(me.role)) return res.status(403).json({ error: "Non permis pour ce rôle." });
  if (!(await passwordOk(me.id, req.body?.password))) return res.status(401).json({ error: "Mot de passe incorrect." });
  const cur = await totpGet(me.id);
  if (cur?.enabled) return res.status(400).json({ error: "La double étape est déjà active." });
  const secret = secretFromBytes(totpRandom(TOTP.secretBytes));
  await totpPut(me.id, { secret, enabled: false, last_step: 0, backup: [], created_at: new Date().toISOString() });
  return res.json({ secret, uri: otpauthUri(secret, String(me.username || me.name || "compte")) });
}
async function totpEnable(req: any, res: any, me: any) {
  if (!canUseTotp(me.role)) return res.status(403).json({ error: "Non permis pour ce rôle." });
  const row = await totpGet(me.id);
  if (!row) return res.status(400).json({ error: "Commence par « Activer »." });
  if (row.enabled) return res.status(400).json({ error: "La double étape est déjà active." });
  const step = await verifyTotp(row.secret, req.body?.code, Date.now(), 0);
  if (step === null) return res.status(400).json({ error: "Code incorrect. Vérifie l'heure du téléphone et réessaie." });
  const bk = await newBackupCodes(me.id);
  await totpPut(me.id, { ...row, enabled: true, last_step: step, backup: bk.hashes });
  await auditLog(me, "totp_on", { type: "users", id: me.id, label: auditLabelOf(await getUserRow(me.id)) }, "Double étape activée");
  return res.json({ ok: true, backup_codes: bk.codes });
}
async function totpDisable(req: any, res: any, me: any) {
  const row = await totpGet(me.id);
  if (!row?.enabled) return res.status(400).json({ error: "La double étape n'est pas active." });
  if (!(await passwordOk(me.id, req.body?.password))) return res.status(401).json({ error: "Mot de passe incorrect." });
  const chk = await totpCheck(me.id, row, req.body?.code);
  if (!chk.ok) return res.status(401).json({ error: "Code incorrect." });
  await sb.from(TOTP_TABLE).delete().eq("id", me.id);
  await auditLog(me, "totp_off", { type: "users", id: me.id, label: auditLabelOf(await getUserRow(me.id)) }, "Double étape désactivée");
  return res.json({ ok: true });
}
async function totpNewBackup(req: any, res: any, me: any) {
  const row = await totpGet(me.id);
  if (!row?.enabled) return res.status(400).json({ error: "La double étape n'est pas active." });
  if (!(await passwordOk(me.id, req.body?.password))) return res.status(401).json({ error: "Mot de passe incorrect." });
  const chk = await totpCheck(me.id, row, req.body?.code);
  if (!chk.ok) return res.status(401).json({ error: "Code incorrect." });
  const bk = await newBackupCodes(me.id);
  await totpPut(me.id, { ...chk.row, backup: bk.hashes });
  return res.json({ ok: true, backup_codes: bk.codes });
}
/** Le responsable remet à zéro la double étape d'un AUTRE compte (téléphone perdu d'un Comptable). Jamais la sienne. */
async function totpReset(req: any, res: any, me: any) {
  if (me.role !== "admin") return res.status(403).json({ error: "Réservé au responsable." });
  const id = String(req.body?.userId || "");
  if (!id || id === me.id) return res.status(400).json({ error: "Choisis un autre compte." });
  const u = await getUserRow(id);
  if (!u || u.role === "superadmin") return res.status(404).json({ error: "Compte introuvable." });
  await sb.from(TOTP_TABLE).delete().eq("id", id);
  await auditLog(me, "totp_reset", { type: "users", id, label: auditLabelOf(u) }, "Double étape remise à zéro par le responsable");
  return res.json({ ok: true });
}

// ---------- demande de connexion hors horaires (le responsable décide ; une demande en attente par personne) ----------
const ACCESS_ROLES = ['employee', 'accountant', 'team_lead'];
const accessShiftOf = (u: any, st: any): 'day' | 'night' => effShift(u?.shift, st?.shift_mode);
/** Ce que la personne a le droit de voir de sa dernière demande (jamais les données des autres). */
async function myAccessRequest(userId: string): Promise<any> {
  const { data } = await sb.from(ACCESS_REQ).select('data').eq('id', `acc-${userId}`).maybeSingle();
  const d = data?.data;
  if (!d) return null;
  return { status: d.status, reason: d.reason_refused || undefined, created_at: d.created_at, until: d.until || undefined };
}
async function accessRequest(req: any, res: any) {
  const { username, password } = req.body || {};
  const why = String(req.body?.reason || '').trim().slice(0, 300);
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) return res.status(400).json({ error: 'Pseudo et mot de passe requis.' });
  if (why.length < 5) return res.status(400).json({ error: 'Écris la raison de ta demande (5 caractères minimum).' });
  const uname = username.trim().toLowerCase();
  const gd = await guardCheck(uname, String(req.headers?.ip || ''));
  if (gd.blocked) return res.status(429).json({ error: retryMessage(gd.waitSec), code: 'locked', retry_after: gd.waitSec });
  const { data: cred } = await sb.from('df_credentials').select('*').eq('username', uname).maybeSingle();
  if (!cred || !checkPw(password, cred.password_hash)) {
    await sleep(500);
    await guardFail(uname, String(req.headers?.ip || ''), false);
    return res.status(401).json({ error: 'Pseudo ou mot de passe incorrect.' });
  }
  const user = await getUserRow(cred.user_id);
  if (!user || user.status === 'blocked') return res.status(403).json({ error: 'Compte bloqué par l\'administrateur.' });
  if (!ACCESS_ROLES.includes(user.role)) return res.status(400).json({ error: 'Cette demande ne concerne pas ce compte.' });
  const acc = await shiftAccess(user);
  if (acc.ok) return res.status(400).json({ error: 'Tu peux déjà te connecter.', code: 'allowed' });
  if (acc.block) return res.status(403).json({ error: acc.message });
  const id = `acc-${user.id}`;
  const stReq = await getSettings();
  const { data: ex } = await sb.from(ACCESS_REQ).select('data').eq('id', id).maybeSingle();
  if (ex?.data?.status === 'pending') return res.status(409).json({ error: 'Ta demande est déjà en attente. Le responsable doit la valider.', code: 'pending', request: await myAccessRequest(user.id) });
  const now = new Date().toISOString();
  await sb.from(ACCESS_REQ).upsert({ id, data: { id, user_id: user.id, name: user.name, username: uname, role: user.role, shift: accessShiftOf(user, stReq), reason: why, status: 'pending', created_at: now }, updated_at: now });
  await auditLog(user, 'access_request', { type: 'users', id: user.id, label: auditLabelOf(user) }, `Demande hors horaires : ${why}`);
  await later(pushAdmins('validations', notifyText('access', { name: user.name }), `access:${id}`.slice(0, 60), { go: 'validations', filter: 'access', nav: `val-acc-${id}` }));
  return res.json({ ok: true, request: await myAccessRequest(user.id) });
}
/** Le responsable décide : approve (fin de vacation, 1/2/4/8/12 h ou heure précise), refuse (motif), change (nouvelle heure de fin d'une autorisation donnée). */
async function accessDecide(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { id, decision, mode, value } = req.body || {};
  if (typeof id !== 'string' || !['approve', 'refuse', 'change'].includes(decision)) return res.status(400).json({ error: 'Demande invalide.' });
  const { data: row } = await sb.from(ACCESS_REQ).select('data').eq('id', id).maybeSingle();
  const r = row?.data;
  if (!r) return res.status(404).json({ error: 'Demande introuvable.' });
  const user = await getUserRow(r.user_id);
  if (!user) return res.status(404).json({ error: 'Compte introuvable.' });
  const now = new Date().toISOString();
  const save = (d: any) => sb.from(ACCESS_REQ).upsert({ id, data: d, updated_at: now });
  const label = { type: 'users', id: String(user.id), label: auditLabelOf(user) };
  if (decision === 'refuse') {
    if (r.status !== 'pending') return res.status(409).json({ error: 'Cette demande est déjà traitée.' });
    if (reasonOf(req.body).length < 3) return res.status(400).json({ error: REASON_ERR });
    await save({ ...r, status: 'refused', reason_refused: reasonOf(req.body), decided_at: now, decided_by: me.id });
    await auditLog(me, 'access_refused', label, `Refusée : ${reasonOf(req.body)}`);
    return res.json({ ok: true });
  }
  if (decision === 'approve' && r.status !== 'pending') return res.status(409).json({ error: 'Cette demande est déjà traitée.' });
  if (decision === 'change' && r.status !== 'approved') return res.status(409).json({ error: 'Aucune autorisation à modifier.' });
  const st = await getSettings();
  const until = resolveAccessUntil(accessShiftOf(user, st), st, Date.now(), mode, value);
  if (until === null) return res.status(400).json({ error: 'Heure de fin invalide (dans les 48 prochaines heures).' });
  const iso = new Date(until).toISOString();
  await sb.from(T.users).upsert({ id: user.id, data: { ...user, access_until: iso, force_logout_at: undefined }, updated_at: now });
  await save({ ...r, status: 'approved', until: iso, decided_at: now, decided_by: me.id });
  await auditLog(me, decision === 'approve' ? 'access_approved' : 'access_changed', label, `Autorisée jusqu'à ${new Date(until + 3 * 3600000).toISOString().slice(0, 16).replace('T', ' ')} (Madagascar)`);
  return res.json({ ok: true, until: iso });
}

// ---------- déconnexion forcée par le responsable (dans X minutes, annulable ; une mission ouverte n'est jamais perdue) ----------
const forcePassed = (u: any) => !!u?.force_logout_at && Date.parse(u.force_logout_at) <= Date.now();
async function forceLogout(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { userId, minutes, cancel } = req.body || {};
  const user = typeof userId === 'string' ? await getUserRow(userId) : null;
  if (!user) return res.status(404).json({ error: 'Compte introuvable.' });
  if (!ACCESS_ROLES.includes(user.role)) return res.status(400).json({ error: 'Seuls les opérateurs, comptables et chefs d\'équipe peuvent être déconnectés ainsi.' });
  const label = { type: 'users', id: String(user.id), label: auditLabelOf(user) };
  const now = new Date().toISOString();
  if (cancel === true) {
    const { force_logout_at: _f, ...rest } = user;
    await sb.from(T.users).upsert({ id: user.id, data: rest, updated_at: now });
    await auditLog(me, 'force_logout', label, 'Déconnexion annulée');
    return res.json({ ok: true });
  }
  const m = Number(minutes);
  if (!Number.isInteger(m) || m < 0 || m > 120) return res.status(400).json({ error: 'Délai invalide (0 à 120 minutes).' });
  const at = new Date(Date.now() + m * 60000).toISOString();
  await sb.from(T.users).upsert({ id: user.id, data: { ...user, force_logout_at: at }, updated_at: now });
  const openMission = await hasOpenMission(user.id);
  await auditLog(me, 'force_logout', label, m === 0 ? 'Déconnexion immédiate' : `Déconnexion dans ${m} min`);
  return res.json({ ok: true, at, open_mission: openMission });
}

async function login(req: any, res: any) {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return res.status(400).json({ error: 'Pseudo et mot de passe requis.' });
  }
  if (!SECRET) return res.status(500).json({ error: 'Serveur mal configuré (SESSION_SECRET manquant).' });
  const uname = username.trim().toLowerCase();

  // M16.3 : trop d'essais ratés (par compte ou par adresse) = un délai, sans même regarder le mot de passe. Même réponse que le compte existe ou non.
  const ip = String(req.headers?.ip || '');
  const gd = await guardCheck(uname, ip);
  if (gd.blocked) return res.status(429).json({ error: retryMessage(gd.waitSec), code: 'locked', retry_after: gd.waitSec });

  const { data: cred } = await sb.from('df_credentials').select('*').eq('username', uname).maybeSingle();
  if (!cred || !checkPw(password, cred.password_hash)) {
    await sleep(500);
    let adminAccount = false;
    if (cred) { try { adminAccount = (await getUserRow(cred.user_id))?.role === 'admin'; } catch { /* on compte comme un compte ordinaire */ } }
    await guardFail(uname, ip, adminAccount);
    const notice = await authNotice(uname, password);
    return res.status(401).json({ error: notice || 'Pseudo ou mot de passe incorrect.' });
  }
  try { if (isEntryOnly(await getUserRow(cred.user_id))) return res.status(403).json({ error: 'Ce compte est suivi par saisie : il ne se connecte pas.' }); } catch { /* ligne illisible : le reste du contrôle décide */ }
  // M16.4 : double étape (facultative). Mot de passe bon + code absent = on le demande (pas compté comme un essai raté) ; code faux = compté comme un raté.
  let totpRow: TotpRow | null = null;
  try { totpRow = await totpGet(cred.user_id); }
  catch (e) { console.error(e); return res.status(503).json({ error: 'Vérification impossible pour le moment, réessaie dans un instant.' }); } // jamais « on laisse passer » : le compte est protégé
  if (totpRow?.enabled) {
    if (!String(req.body?.code ?? '').trim()) return res.status(401).json({ error: 'Entre le code à 6 chiffres de ton application (ou un code de secours).', code: 'totp_required' });
    const chk = await totpCheck(cred.user_id, totpRow, req.body?.code);
    if (!chk.ok) {
      await sleep(500);
      await guardFail(uname, ip, (await getUserRow(cred.user_id))?.role === 'admin');
      return res.status(401).json({ error: 'Code incorrect.', code: 'totp_required' });
    }
    try { await totpPut(cred.user_id, chk.row); } catch (e) { console.error(e); return res.status(503).json({ error: 'Vérification impossible pour le moment, réessaie dans un instant.' }); }
  }
  await guardClear(uname);
  const user = await getUserRow(cred.user_id);
  if (!user) return res.status(401).json({ error: 'Compte introuvable.' });
  if (user.status === 'blocked') return res.status(403).json({ error: 'Compte bloqué par l\'administrateur.' });
  const mm = await maintenanceMessage(user);
  if (mm) return res.status(503).json({ error: mm, code: 'maintenance' });
  if (forcePassed(user)) { delete user.force_logout_at; delete user.access_until; await sb.from(T.users).upsert({ id: user.id, data: user, updated_at: new Date().toISOString() }); } // déconnexion forcée déjà exécutée : l'autorisation hors horaires est finie aussi
  const acc = await shiftAccess(user);
  if (!acc.ok) return res.status(403).json({ error: acc.message, code: 'shift', can_request: !acc.block, request: acc.block ? null : await myAccessRequest(user.id) });

  user.is_online = true;
  await sb.from(T.users).upsert({ id: user.id, data: user, updated_at: new Date().toISOString() });
  if (isTrackedRole(user.role)) await touchPresence(user);
  const token = sign({ uid: user.id, exp: Date.now() + 30 * 24 * 3600 * 1000 });
  return res.json({ token, user: isSuperUser(user) ? { ...user, role: 'admin', super: true } : user }); // le Maître de contrôle se présente comme un responsable ; `super` ouvre sa barre de pages
}

// ---------- messagerie : groupes, discussions 1 à 1, règles comme WhatsApp ----------
const getGroup = async (id: string) => {
  const { data } = await sb.from(T.groups).select('data').eq('id', id).maybeSingle();
  return (data?.data as any) || null;
};
const clipReply = (r: any) =>
  r && typeof r.id === 'string'
    ? { id: r.id.slice(0, 80), sender_name: String(r.sender_name || '').slice(0, 60), text: String(r.text || '').slice(0, 140), has_attachment: !!r.has_attachment }
    : undefined;

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

// ===== BEGIN FORWARD (copie exacte de cleanForwarded de src/utils/chatMarks.ts ; contrôlée par scripts/check-chat-marks.ts) =====
function cleanForwarded(v: any): { from: string } | null {
  if (!v || typeof v !== "object" || typeof v.from !== "string") return null;
  const from = v.from.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return from ? { from } : null;
}
// ===== END FORWARD =====

// ===== BEGIN CHATSHARED (droits « pour tous » du chat : copie exacte dans supabase/functions/df-api/index.ts ; contrôlée par scripts/check-chat-shared.ts) =====
function canUseSharedTools(me: any, group: any): boolean {
  // Responsable, chef d'équipe, ou créateur du groupe (dans son groupe) : les seuls à poser « Important pour tous » ; l'auteur peut toujours épingler son message
  if (!me || typeof me.id !== "string") return false;
  if (me.role === "admin" || me.role === "team_lead") return true;
  return !!group && typeof group.owner_id === "string" && group.owner_id === me.id;
}
function canSeeChatMessage(me: any, msg: any, group: any): boolean {
  if (!me || typeof me.id !== "string" || !msg) return false;
  if (isHiddenFrom(me, msg)) return false;
  if (me.role === "admin") return true;
  const to = typeof msg.recipient_id === "string" && msg.recipient_id ? msg.recipient_id : "all";
  if (to === "all" || msg.sender_id === me.id || to === me.id) return true;
  return !!group && Array.isArray(group.members) && group.members.includes(me.id);
}
function isHiddenFrom(me: any, msg: any): boolean {
  // Message « visible seulement par X » (M28.3) : caché à toute personne qui n'est ni l'auteur, ni le responsable, ni dans la liste. Le serveur ne l'envoie même pas.
  if (!me || typeof me.id !== "string" || !msg) return true;
  if (me.role === "admin" || msg.sender_id === me.id) return false;
  return Array.isArray(msg.visible_to) && msg.visible_to.length > 0 && !msg.visible_to.includes(me.id);
}
function planVisibleTo(me: any, group: any, thread: string, list: any, eligible: string[]): any {
  // Qui peut restreindre un message et à qui : responsable, chef d'équipe, créateur du groupe (dans son groupe) ; jamais dans une discussion à deux ; 1 à 20 personnes de la discussion
  if (!me || typeof me.id !== "string" || !Array.isArray(list) || !Array.isArray(eligible)) return { ok: false, error: "args" };
  if (thread !== "all" && !group) return { ok: false, error: "direct" };
  if (!canUseSharedTools(me, thread === "all" ? null : group)) return { ok: false, error: "role" };
  const out: string[] = [];
  for (const x of list) {
    if (typeof x !== "string" || x === me.id || out.includes(x)) continue;
    if (!eligible.includes(x)) return { ok: false, error: "member" };
    out.push(x);
  }
  if (out.length < 1 || out.length > 20) return { ok: false, error: "count" };
  return { ok: true, list: out };
}
const EPHEMERAL_CHOICES = [3600000, 86400000, 604800000];
function planEphemeral(me: any, group: any, thread: string, ms: any): any {
  // Messages éphémères (M28.4) : mode par discussion (générale ou groupe), 1 h / 24 h / 7 jours, 0 = désactivé ; responsable, chef d'équipe, créateur du groupe (membre de son groupe)
  if (!me || typeof me.id !== "string" || typeof ms !== "number" || !Number.isFinite(ms)) return { ok: false, error: "args" };
  if (thread !== "all" && !group) return { ok: false, error: "direct" };
  if (!canUseSharedTools(me, thread === "all" ? null : group)) return { ok: false, error: "role" };
  if (group && me.role !== "admin" && !(Array.isArray(group.members) && group.members.includes(me.id))) return { ok: false, error: "role" };
  if (ms !== 0 && !EPHEMERAL_CHOICES.includes(ms)) return { ok: false, error: "ms" };
  return { ok: true, ms };
}
function isExpired(msg: any, nowMs: number): boolean {
  return !!msg && Number(msg.expires_ms) > 0 && Number(msg.expires_ms) <= nowMs;
}
function planSharedMark(me: any, msg: any, group: any, mark: string, on: boolean, nowIso: string): any {
  if (!me || typeof me.id !== "string" || !msg || typeof msg.id !== "string" || (mark !== "important" && mark !== "pinned")) return { ok: false, error: "args" };
  if (msg.deleted_at) return { ok: false, error: "deleted" };
  if (!canSeeChatMessage(me, msg, group)) return { ok: false, error: "gone" };
  const tools = canUseSharedTools(me, group);
  const by_name = String(me.name || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const save: any = { ...msg };
  if (mark === "important") {
    if (on) {
      if (!tools) return { ok: false, error: "role" };
      if (!save.important_all) save.important_all = { by: me.id, by_name, at: nowIso };
    } else {
      const cur = save.important_all;
      if (!cur) return { ok: true, save, same: true };
      if (cur.by !== me.id && me.role !== "admin") return { ok: false, error: "remove" };
      delete save.important_all;
    }
    return { ok: true, save };
  }
  if (!(msg.sender_id === me.id || tools)) return { ok: false, error: "role" };
  if (on) { if (!save.pinned) { save.pinned = true; save.pinned_at = nowIso; save.pinned_by = me.id; save.pinned_by_name = by_name; } }
  else { delete save.pinned; delete save.pinned_at; delete save.pinned_by; delete save.pinned_by_name; }
  return { ok: true, save };
}
// ===== END CHATSHARED =====

// Noms (nettoyés) des personnes d'une liste « visible seulement par X » : le serveur les écrit, jamais le navigateur
async function visibleNames(ids: string[]): Promise<string[]> {
  const { data: us } = await sb.from(T.users).select('id,data').in('id', ids);
  const by: any = {}; for (const r of us || []) by[String((r as any).id)] = String((r as any).data?.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return ids.map(i => by[i] || '?');
}

async function checkMessage(rec: any, existing: any, me: any, admin: boolean, now: string): Promise<{ ok: boolean; save?: any; reason?: string }> {
  if (existing) {
    // Supprimer pour tous : l'auteur, ou l'admin (modération). Une trace reste dans la conversation.
    if (rec.deleted_at) {
      if (existing.sender_id !== me.id && !admin) return { ok: false };
      if (existing.deleted_at) return { ok: true, save: existing };
      const save = { ...existing, message: '', deleted_at: now, deleted_by: existing.sender_id === me.id ? 'sender' : 'admin' };
      for (const k of ['attachment_url', 'attachment_name', 'attachment_kind', 'pinned', 'pinned_at', 'pinned_by', 'pinned_by_name', 'important_all', 'reply_to', 'edited_at', 'reactions', 'send_at', 'forwarded']) delete save[k];
      return { ok: true, save };
    }
    // Réaction emoji : tout participant à la conversation, mais seulement sa propre réaction
    if (rec.reactions && typeof rec.reactions === 'object' && !existing.deleted_at && rec.message === existing.message && !!rec.pinned === !!existing.pinned) {
      const to = existing.recipient_id || 'all';
      let visible = !isHiddenFrom(me, existing) && (admin || to === 'all' || existing.sender_id === me.id || to === me.id);
      if (!visible && to.startsWith(GROUP_PREFIX)) { const g = await getGroup(to); visible = !!g && (g.members || []).includes(me.id); }
      if (!visible) return { ok: false };
      const next: any = {};
      for (const e of REACTION_EMOJIS) {
        const others: string[] = ((existing.reactions || {})[e] || []).filter((x: string) => x !== me.id);
        const mine = Array.isArray(rec.reactions[e]) && rec.reactions[e].includes(me.id);
        const list = mine ? [...others, me.id] : others;
        if (list.length) next[e] = list.slice(0, 60);
      }
      // une seule réaction par personne
      const mineIn = Object.keys(next).filter(e => next[e].includes(me.id));
      for (const e of mineIn.slice(0, -1)) { next[e] = next[e].filter((x: string) => x !== me.id); if (!next[e].length) delete next[e]; }
      const save2: any = { ...existing };
      if (Object.keys(next).length) save2.reactions = next; else delete save2.reactions;
      return { ok: true, save: save2 };
    }
    // Sondage de la discussion (messagerie S1) : tout participant vote (sa propre voix seulement) ; l'auteur ou le responsable clôt. La question et les choix ne changent jamais.
    if (existing.poll && rec.poll && typeof rec.poll === 'object' && !existing.deleted_at && rec.message === existing.message && !!rec.pinned === !!existing.pinned) {
      const to = existing.recipient_id || 'all';
      let visible = !isHiddenFrom(me, existing) && (admin || to === 'all' || existing.sender_id === me.id || to === me.id);
      if (!visible && to.startsWith(GROUP_PREFIX)) { const g = await getGroup(to); visible = !!g && (g.members || []).includes(me.id); }
      if (!visible) return { ok: false };
      const cur: any = existing.poll;
      const next: any = { ...cur, votes: { ...(cur.votes || {}) } };
      const want = rec.poll.votes && typeof rec.poll.votes === 'object' ? rec.poll.votes[me.id] : undefined; // « ma » liste de choix ([] = je retire mon vote) ; absente = on n'y touche pas
      if (want !== undefined) {
        const picks = pollPicks(want), have = pollPicks(next.votes[me.id]);
        if (picks.join('|') !== have.join('|')) {
          if (cur.closed || picks.some((id: string) => !(cur.options || []).some((o: any) => o.id === id)) || (!pollMulti(cur) && picks.length > 1)) return { ok: false };
          if (picks.length && !(me.id in next.votes) && Object.keys(next.votes).length >= POLL_MAX_VOTES) return { ok: false };
          if (picks.length) next.votes[me.id] = pollMulti(cur) ? picks : picks[0]; else delete next.votes[me.id];
        }
      }
      if (!!rec.poll.closed !== !!cur.closed) {
        if (existing.sender_id !== me.id && !admin) return { ok: false };
        next.closed = !!rec.poll.closed;
      }
      return { ok: true, save: { ...existing, poll: next } };
    }
    // Modifier ou épingler : seulement l'auteur (même l'admin ne modifie jamais le message d'un autre)
    if (existing.sender_id !== me.id || existing.deleted_at) return { ok: false };
    if (typeof rec.message !== 'string' || rec.message.length > 4000) return { ok: false };
    const text = rec.message.trim();
    if (!text && !existing.attachment_url) return { ok: false };
    const save = { ...existing, message: text };
    if (text !== existing.message) {
      if (existing.sent_ms && Date.now() - existing.sent_ms > EDIT_WINDOW_MS) return { ok: false, reason: 'edit_window' };
      save.edited_at = now;
    }
    if (rec.pinned) { save.pinned = true; save.pinned_at = existing.pinned_at || now; }
    else { delete save.pinned; delete save.pinned_at; delete save.pinned_by; delete save.pinned_by_name; }
    return { ok: true, save };
  }
  // Nouveau message
  if (rec.sender_id !== me.id || typeof rec.message !== 'string' || rec.message.length > 4000) return { ok: false };
  const rid = typeof rec.recipient_id === 'string' && rec.recipient_id ? rec.recipient_id : 'all';
  let grp: any = null;
  if (rid !== 'all') {
    if (rid.startsWith(GROUP_PREFIX)) {
      const g = await getGroup(rid);
      grp = g;
      if (!g || (!admin && !(g.members || []).includes(me.id))) return { ok: false };
    } else {
      if (rid === me.id) return { ok: false };
      const t = await getUserRow(rid);
      if (!t || t.status === 'blocked' || t.role === 'superadmin') return { ok: false };
    }
  }
  if (!admin && rec.attachment_url && !isBucketUrl(rec.attachment_url)) return { ok: false };
  const save: any = { ...rec, recipient_id: rid, sent_ms: Date.now() };
  for (const k of ['deleted_at', 'deleted_by', 'edited_at', 'pinned', 'pinned_at', 'pinned_by', 'pinned_by_name', 'important_all', 'reactions', 'forwarded', 'visible_to', 'visible_names', 'expires_ms', 'ephemeral_ms']) delete save[k]; // jamais reçus d'un navigateur : « pour tous » passe par la route chat-mark
  const fw = cleanForwarded(rec.forwarded); if (fw && rec.poll === undefined) save.forwarded = fw; // message transféré : seulement le nom d'origine, nettoyé
  if (rec.poll !== undefined) { // sondage : jamais de votes reçus d'un navigateur, la question et les choix sont nettoyés
    const pc = pollClean(rec.poll);
    if (!pc) return { ok: false };
    save.poll = pc; save.message = `${pc.kind === 'date' ? '📅' : pc.kind === 'ack' ? '👁' : '📊'} ${pc.question}`;
  }
  if (rec.visible_to !== undefined) { // « visible seulement par X » (M28.3) : droits et liste vérifiés ICI (bloc CHATSHARED), jamais seulement à l'écran
    if (rec.poll !== undefined) return { ok: false };
    let eligible: string[] = [];
    if (rid === 'all') { const { data: us } = await sb.from(T.users).select('id,data'); eligible = (us || []).filter((r: any) => r.data?.status !== 'blocked').map((r: any) => String(r.id)); }
    else eligible = ((grp && grp.members) || []).map(String);
    const pv = planVisibleTo(me, grp, rid, rec.visible_to, eligible);
    if (!pv.ok) return { ok: false, reason: 'visible_to' };
    save.visible_to = pv.list; save.visible_names = await visibleNames(pv.list);
  }
  let eph = 0; // messages éphémères (M28.4) : le mode de la discussion est lu ICI, l'heure de disparition est calculée ICI (jamais par le téléphone)
  if (rid === 'all') { const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle(); eph = Number((st as any)?.data?.chat_ephemeral_all_ms) || 0; }
  else if (grp) eph = Number(grp.ephemeral_ms) || 0;
  if (EPHEMERAL_CHOICES.includes(eph) && rec.poll === undefined) save.ephemeral_ms = eph;
  delete save.send_at;
  if (rec.send_at !== undefined) { // message programmé (messagerie S4) : de 1 minute à 30 jours ; il part avec la tâche planifiée (chaque minute)
    const at = Number(rec.send_at), nowMs = Date.now();
    if (!Number.isFinite(at) || at < nowMs + 60000 || at > nowMs + 30 * 86400000 || rec.poll !== undefined) return { ok: false };
    save.send_at = Math.round(at); save.sent_ms = save.send_at;
  }
  const rt = clipReply(rec.reply_to);
  if (save.ephemeral_ms && !save.send_at) save.expires_ms = Date.now() + save.ephemeral_ms; // un message programmé commence son compte à rebours à sa sortie (releaseScheduledMessages)
  if (rt) save.reply_to = rt; else delete save.reply_to;
  if (rt) { // répondre à un message « visible seulement par X » : la réponse reste visible des mêmes personnes (sinon la citation fuirait dans la discussion)
    const { data: orow } = await sb.from(T.messages).select('data').eq('id', rt.id).maybeSingle();
    const od: any = (orow as any)?.data;
    if (od && Array.isArray(od.visible_to) && od.visible_to.length) {
      const aud = [...new Set([...od.visible_to, od.sender_id].map(String))].filter(x => x !== me.id).slice(0, 21);
      if (aud.length) { save.visible_to = aud; save.visible_names = await visibleNames(aud); }
    }
  }
  return { ok: true, save };
}

// « Important pour tous » et épingler le message d'un autre (M28.2) : les droits sont dans le bloc CHATSHARED ci-dessus, appliqués ICI (jamais seulement à l'écran)
async function chatMarkRoute(req: any, res: any, me: any) {
  const b = req.body || {};
  const id = typeof b.id === 'string' ? b.id.slice(0, 80) : '';
  if (!id || (b.mark !== 'important' && b.mark !== 'pinned') || typeof b.on !== 'boolean') return res.status(400).json({ error: 'Demande incorrecte.' });
  const { data: row } = await sb.from(T.messages).select('data').eq('id', id).maybeSingle();
  const msg: any = row?.data;
  if (!msg) return res.status(404).json({ error: 'Message introuvable.' });
  const group = typeof msg.recipient_id === 'string' && msg.recipient_id.startsWith(GROUP_PREFIX) ? await getGroup(msg.recipient_id) : null;
  const now = new Date().toISOString();
  const plan = planSharedMark(me, msg, group, b.mark, b.on, now);
  if (!plan.ok) {
    const text: Record<string, string> = { role: b.mark === 'important' ? 'Seuls le responsable, un chef d\'équipe ou le créateur du groupe peuvent poser « Important pour tous ».' : 'Seuls l\'auteur, le responsable, un chef d\'équipe ou le créateur du groupe peuvent épingler ce message.', gone: 'Message introuvable.', deleted: 'Ce message a été supprimé.', remove: 'Seul celui qui l\'a posé ou le responsable peut retirer « Important pour tous ».', args: 'Demande incorrecte.' };
    return res.status(plan.error === 'gone' ? 404 : plan.error === 'deleted' ? 409 : plan.error === 'args' ? 400 : 403).json({ error: text[plan.error] || 'Refusé.' });
  }
  if (!plan.same) {
    await sb.from(T.messages).upsert({ id, data: plan.save, updated_at: now });
    await auditLog(me, 'chat_mark', { type: 'message', id }, { mark: b.mark, on: b.on });
  }
  return res.json({ ok: true, message: plan.save });
}

// Messages éphémères (M28.4) : mode d'une discussion (générale ou groupe). Droits dans le bloc CHATSHARED, appliqués ICI ; le mode est écrit par le serveur seulement (jamais par la synchronisation).
async function chatEphemeralRoute(req: any, res: any, me: any) {
  const b = req.body || {};
  const thread = typeof b.thread === 'string' ? b.thread.slice(0, 80) : '';
  const ms = Number(b.ms);
  if (!thread || !Number.isFinite(ms)) return res.status(400).json({ error: 'Demande incorrecte.' });
  let group: any = null;
  if (thread !== 'all') {
    if (!thread.startsWith(GROUP_PREFIX)) return res.status(403).json({ error: 'Les messages éphémères existent dans la discussion générale et dans les groupes.' });
    group = await getGroup(thread);
    if (!group) return res.status(404).json({ error: 'Groupe introuvable.' });
  }
  const plan = planEphemeral(me, group, thread, ms);
  if (!plan.ok) {
    const text: Record<string, string> = { role: 'Seuls le responsable, un chef d\'équipe ou le créateur du groupe peuvent régler les messages éphémères.', ms: 'Durée non permise (1 h, 24 h ou 7 jours).', direct: 'Les messages éphémères existent dans la discussion générale et dans les groupes.' };
    return res.status(plan.error === 'args' || plan.error === 'ms' ? 400 : 403).json({ error: text[plan.error] || 'Refusé.' });
  }
  const now = new Date().toISOString();
  if (group) {
    const save: any = { ...group };
    if (plan.ms) save.ephemeral_ms = plan.ms; else delete save.ephemeral_ms;
    await sb.from(T.groups).upsert({ id: group.id, data: save, updated_at: now });
  } else {
    const { data: srow } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
    const d: any = { ...((srow as any)?.data || { id: 'general' }) };
    if (plan.ms) d.chat_ephemeral_all_ms = plan.ms; else delete d.chat_ephemeral_all_ms;
    await sb.from(T.settings).upsert({ id: 'general', data: d, updated_at: now });
  }
  await auditLog(me, 'chat_ephemeral', { type: 'chat', id: thread }, { ms: plan.ms });
  return res.json({ ok: true, ms: plan.ms });
}

// Balayage des messages éphémères expirés (chaque minute, avec la tâche planifiée) : la ligne est supprimée, ses fichiers aussi (stockage + Cloudinary). Les sauvegardes gardent une copie jusqu'à leur renouvellement.
async function sweepExpiredMessages(): Promise<number> {
  try {
    const { data: rows } = await sb.from(T.messages).select('id,data').not('data->>expires_ms', 'is', null).limit(300);
    const nowMs = Date.now();
    let n = 0;
    for (const r of rows || []) {
      const d: any = (r as any).data;
      if (!isExpired(d, nowMs)) continue;
      const url = typeof d.attachment_url === 'string' ? d.attachment_url : '';
      if (url) {
        const path = pathOf(url); if (path) await sb.storage.from(BUCKET).remove([path]);
        const cid = cldIdOf(url); if (cid) await cldDestroy(cid);
      }
      const { error } = await sb.from(T.messages).delete().eq('id', (r as any).id);
      if (!error) n++;
    }
    return n;
  } catch (e) { console.error('sweepExpiredMessages error:', String((e as any)?.message || e).slice(0, 120)); return 0; }
}

async function checkGroup(rec: any, existing: any, me: any, admin: boolean, now: string): Promise<{ ok: boolean; save?: any }> {
  const name = String(rec.name || '').trim();
  const members: string[] = Array.isArray(rec.members) ? [...new Set<string>(rec.members.filter((x: any) => typeof x === 'string'))].slice(0, 100) : [];
  const allExist = async () => {
    if (members.length === 0) return false;
    const { data: found } = await sb.from(T.users).select('id').in('id', members);
    return (found || []).length === members.length;
  };
  if (!existing) {
    if (!rec.id.startsWith(GROUP_PREFIX) || rec.id.length > 40 || !/^[A-Za-z0-9_]+$/.test(rec.id)) return { ok: false };
    if (name.length < 1 || name.length > 40) return { ok: false };
    if (rec.owner_id !== me.id || !members.includes(me.id) || !(await allExist())) return { ok: false };
    return { ok: true, save: { id: rec.id, name, owner_id: me.id, members, created_at: now } };
  }
  const gAdmins: string[] = Array.isArray(existing.admins) ? existing.admins : [];
  const isOwner = existing.owner_id === me.id || admin;
  if (isOwner || gAdmins.includes(me.id)) {
    if (name.length < 1 || name.length > 40 || !(await allExist())) return { ok: false };
    // Un administrateur du groupe ne peut retirer ni le responsable ni un autre administrateur
    if (!isOwner) {
      const keep = [existing.owner_id, ...gAdmins].filter((x: string) => x !== me.id);
      if (!keep.every((x: string) => members.includes(x))) return { ok: false };
    }
    const save: any = { ...existing, name, members };
    if (!members.includes(existing.owner_id)) save.owner_id = members[0]; // le créateur est parti : le premier membre devient responsable
    // Photo du groupe : seulement un lien de notre stockage (chaîne vide = retirer la photo)
    if (typeof rec.avatar_url === 'string') {
      if (rec.avatar_url === '') delete save.avatar_url;
      else if (isBucketUrl(rec.avatar_url)) save.avatar_url = rec.avatar_url;
      else return { ok: false };
    }
    // Description (200 caractères max)
    if (typeof rec.description === 'string') {
      const d = rec.description.trim().slice(0, 200);
      if (d) save.description = d; else delete save.description;
    }
    // Administrateurs du groupe : seul le responsable (ou l'administrateur du site) les choisit
    if (isOwner && Array.isArray(rec.admins)) {
      save.admins = [...new Set<string>(rec.admins.filter((x: any) => typeof x === 'string' && members.includes(x) && x !== save.owner_id))].slice(0, 20);
    } else if (gAdmins.length) {
      save.admins = gAdmins.filter((x: string) => members.includes(x));
    }
    return { ok: true, save };
  }
  // Simple membre : il peut seulement quitter le groupe
  if ((existing.members || []).includes(me.id)) {
    const expected = existing.members.filter((x: string) => x !== me.id);
    if (members.length === expected.length && expected.every((x: string) => members.includes(x))) return { ok: true, save: { ...existing, members: expected } };
  }
  return { ok: false };
}

// « Lu » : chaque personne enregistre jusqu'où elle a lu chaque conversation
async function chatRead(req: any, res: any, me: any) {
  const thread = String(req.body?.thread || '');
  const ms = Number(req.body?.ms);
  if (!thread || thread.length > 60 || !Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 60_000) return res.status(400).json({ error: 'Requête invalide.' });
  if (thread.startsWith(GROUP_PREFIX)) {
    const g = await getGroup(thread);
    if (!g || (me.role !== 'admin' && !(g.members || []).includes(me.id))) return res.status(403).json({ error: 'Interdit.' });
  }
  const { data: cur } = await sb.from(CHAT_READS).select('ms').eq('user_id', me.id).eq('thread', thread).maybeSingle();
  if (!cur || Number(cur.ms) < ms) await sb.from(CHAT_READS).upsert({ user_id: me.id, thread, ms, updated_at: new Date().toISOString() });
  return res.json({ ok: true });
}

// ---------- state (lecture) ----------
const stripUser = (u: any, me: any) => (me.role === 'admin' || u.id === me.id ? u : { ...u, phone: undefined, cv_url: undefined, cv_data: undefined, hr: undefined }); // `hr` (dossier du salarié, M5.1) : admin et salarié concerné seulement
const stripPost = (p: any, me: any, mates?: Set<string>) =>
  me.role === 'admin' || p.employee_id === me.id || (!!mates && mates.has(String(p.employee_id)))
    ? withoutClientPrice(p, me)
    : { ...withoutClientPrice(p, me), start_proof_url: '', start_proof_urls: [], end_proof_url: '', end_proof_urls: [] };

async function state(req: any, res: any, me: any) {
  const since = typeof req.query.since === 'string' && req.query.since ? req.query.since : '1970-01-01T00:00:00.000Z';
  const serverTime = new Date(Date.now() - 3000).toISOString();
  const out: Record<string, { changed: any[]; ids: string[] }> = {};
  const admin = me.role === 'admin';
  if (me.role === 'seller') return res.json(posSellerState(COLS as unknown as string[], me, serverTime, (u: any) => stripUser(u, me))); // Vendeur (Caisse) : sa fiche seulement, aucune autre donnée
  if (isTrackedRole(me.role)) await touchPresence(me); // opérateur, chef d'équipe, comptable : arrivée, départ, en ligne (la file d'attente et les vacations restent aux opérateurs : `waiting_since` n'est posé que par la route `queue`)

  // Groupes : chacun ne reçoit que les groupes dont il est membre (l'admin voit tout)
  const { data: groupRows } = await sb.from(T.groups).select('id, data, updated_at');
  const myGroups = (groupRows || []).filter((r: any) => admin || (r.data.members || []).includes(me.id));
  const myGroupIds = myGroups.map((r: any) => r.id).filter((id: string) => /^[A-Za-z0-9_]+$/.test(id));

  // Chef d'équipe : il voit les preuves (photos) des opérateurs de SON équipe, pas celles des autres
  let teamMates: Set<string> | undefined;
  if (me.role === 'team_lead') {
    const { data: tu } = await sb.from(T.users).select('id, data');
    teamMates = new Set((tu || []).filter((r: any) => canDecidePost(me, r.data)).map((r: any) => String(r.id)));
  }

  for (const col of COLS) {
    if ((!canReadCol(me.role, col) && !(posCanManage(me) && POS_COLS.includes(col))) || (col === 'sheets' && !admin && !isOperator(me.role))) { out[col] = { changed: [], ids: [] }; continue; } // Comptable et Chef d'équipe : aucun tableau // journal de sécurité et finances : jamais envoyés à un employé
    if (col === 'groups') {
      const sinceMs = new Date(since).getTime();
      out[col] = { changed: myGroups.filter((r: any) => new Date(r.updated_at).getTime() >= sinceMs).map((r: any) => r.data), ids: myGroups.map((r: any) => r.id) };
      continue;
    }
    const scope = (q: any) => {
      if (admin) return q;
      if (col === 'advances') return q.eq('data->>employee_id', me.id);
      if (col === 'leaves') return q.eq('data->>employee_id', me.id); // un salarié ne voit que ses demandes de congé
      if (col === 'shifts') return q.eq('data->>employee_id', me.id); // un salarié ne voit que SON planning
      if (col === 'sheets') return q.eq('data->>owner_id', me.id); // un opérateur ne voit que SES tableaux
      if (col === 'reviews') return q.eq('data->>employee_id', me.id).eq('data->>status', 'shared'); // un salarié ne voit que SES fiches PARTAGÉES
      if (col === 'news') {
        // Publications validées (ou anciennes, sans statut) + les siennes (en attente ou refusées)
        return /^[A-Za-z0-9_-]+$/.test(String(me.id))
          ? q.or(`data->>status.is.null,data->>status.eq.published,data->>author_id.eq.${me.id}`)
          : q.or('data->>status.is.null,data->>status.eq.published');
      }
      if (col === 'messages') {
        const grp = myGroupIds.length ? `,data->>recipient_id.in.(${myGroupIds.join(',')})` : '';
        return q.or(`data->>recipient_id.eq.all,data->>recipient_id.eq.${me.id},data->>sender_id.eq.${me.id}${grp}`);
      }
      return q;
    };
    let changed: any[] | null, ids: any[] | null;
    if (col === 'news' && !admin) {
      // Actualités : chacun ne reçoit que les publications de son public (le tri se fait ici, pas à l'écran). Le serveur envoie aussi la liste des numéros visibles : le reste disparaît chez lui.
      const { data: nrows } = await scope(sb.from(T.news).select('id, data, updated_at'));
      const seen = (nrows || []).filter((r: any) => canSeeNews(r.data, me));
      changed = seen.filter((r: any) => String(r.updated_at) >= since).map((r: any) => ({ data: r.data }));
      ids = seen.map((r: any) => ({ id: r.id }));
    } else {
      [{ data: changed }, { data: ids }] = await Promise.all([
        scope(sb.from(T[col]).select('data').gte('updated_at', since)),
        scope(sb.from(T[col]).select('id')),
      ]);
    }
    if (col === 'products' || col === 'stock') { // produits archivés : invisibles du site, leurs mouvements aussi
      const arch = await archivedProductIds();
      if (arch.length) {
        let hide: Set<string>;
        if (col === 'products') hide = new Set(arch);
        else { const { data: am } = await sb.from(T.stock).select('id').in('data->>product_id', arch); hide = new Set((am || []).map((r: any) => String(r.id))); }
        changed = (changed || []).filter((r: any) => !hide.has(String(r.data && r.data.id)));
        ids = (ids || []).filter((r: any) => !hide.has(String(r.id)));
      }
    }
    if (col === 'users') { changed = (changed || []).filter((r: any) => r.data?.role !== 'superadmin'); ids = (ids || []).filter((r: any) => r.id !== SUPER_ID); } // le compte Maître de contrôle n'existe pour personne d'autre
    let recs = (changed || []).map((r: any) => r.data);
    if (col === 'users') recs = recs.map((u: any) => stripUser(u, me));
    if (col === 'news' && !admin) recs = recs.map((r: any) => viewNews(r, me)); // sondage : comptes et son vote seulement
    if (col === 'messages') recs = recs.filter((r: any) => !isExpired(r, Date.now())); // éphémère : plus jamais envoyé une fois expiré (le balayage l'efface ensuite)
    if (col === 'messages') recs = recs.filter((r: any) => !isHiddenFrom(me, r)); // « visible seulement par X » : jamais envoyé aux autres
    if (col === 'messages') recs = recs.filter((r: any) => !r.send_at || r.sender_id === me.id); // message programmé : invisible des autres jusqu'à son heure
    if (col === 'messages') recs = recs.map((r: any) => (r.poll && r.sender_id !== me.id ? { ...r, poll: pollView(r.poll, String(me.id), false) } : r)); // sondage d'une discussion : seul l'auteur voit les noms
    if (col === 'reviews' && me.role !== 'admin') recs = recs.map((r: any) => { const { improvements: _hidden, ...mine } = r; return mine; }); // jamais les « points à améliorer » côté salarié (D9)
    if (col === 'posts') recs = recs.map((p: any) => stripPost(p, me, teamMates));
    if (col === 'contracts') recs = recs.map((c: any) => withoutClientPrice(c, me));
    if (col === 'settings') recs = recs.map((r: any) => stripCompany(stripSettings(r, me), me));
    out[col] = { changed: recs, ids: (ids || []).map((r: any) => r.id) };
  }
  let resets: any[] = [];
  if (admin) {
    const { data: rs } = await sb.from(RESETS).select('data').order('updated_at', { ascending: true });
    resets = (rs || []).map((r: any) => ({ ...r.data, password_hash: undefined })).filter((r: any) => r.status === 'pending');
  }
  let accessRequests: any[] = [];
  if (admin) {
    const { data: ar } = await sb.from(ACCESS_REQ).select('data').order('updated_at', { ascending: true });
    accessRequests = (ar || []).map((x: any) => x.data).filter((x: any) => x.status === 'pending' || (x.status === 'approved' && Date.parse(x.until || '') > Date.now()));
  }
  void maybePurge();
  let signups: any[] = [];
  if (admin) {
    const { data: sg } = await sb.from(SIGNUPS).select('data').order('updated_at', { ascending: true });
    signups = (sg || []).map((r: any) => ({ ...r.data, password_hash: undefined, ip_hash: undefined })).filter((r: any) => r.status === 'pending');
  }
  const { data: prs } = await sb.from(PROFILE_REQ).select('data').order('updated_at', { ascending: true });
  const profileRequests = (prs || []).map((r: any) => r.data).filter((r: any) => (admin ? r.status === 'pending' : r.user_id === me.id && (r.status === 'pending' || r.status === 'rejected')));
  const { data: presRows } = await sb.from(PRESENCE).select('*');
  const pres = (presRows || []).map(({ typing_to: _tt, typing_at: _ta, ...r }: any) => r); // l'indicateur « écrit… » passe par sa propre route
  // Coches « lu » : jusqu'où les autres ont lu mes conversations (l'admin voit tout)
  let readsQ = sb.from(CHAT_READS).select('user_id, thread, ms');
  if (!admin) readsQ = readsQ.in('thread', [me.id, ...myGroupIds]);
  const { data: readRows } = await readsQ;
  const reads = (readRows || []).map((r: any) => ({ user_id: r.user_id, thread: r.thread, ms: Number(r.ms) }));
  return res.json({ serverTime, closed: await superClosed(), me, collections: out, reads, resets, accessRequests, signups, profileRequests, presence: admin ? pres : undefined, queue: admin ? undefined : queueOf(pres, me.id) });
}

// ---------- « est en train d'écrire… » : signe très court (6 s), lu toutes les 2-3 s par la messagerie ouverte ----------
async function typingPing(req: any, res: any, me: any) {
  const to = String((req.body || {}).to || '').slice(0, 80);
  if (!to || !/^[A-Za-z0-9_\-]+$/.test(to)) return res.status(400).json({ error: 'Conversation inconnue.' });
  await sb.from(PRESENCE).upsert({ user_id: me.id, typing_to: to, typing_at: new Date().toISOString() });
  return res.json({ ok: true });
}
async function typingList(req: any, res: any, me: any) {
  const since = new Date(Date.now() - 6000).toISOString();
  const { data: rows } = await sb.from(PRESENCE).select('user_id, typing_to, typing_at').gte('typing_at', since);
  const admin = me.role === 'admin';
  const { data: groupRows } = await sb.from(T.groups).select('id, data');
  const myGroupIds = (groupRows || []).filter((r: any) => admin || (r.data.members || []).includes(me.id)).map((r: any) => r.id);
  const out = (rows || [])
    .filter((r: any) => r.user_id !== me.id && r.typing_to && (r.typing_to === 'all' || r.typing_to === me.id || myGroupIds.includes(r.typing_to)))
    .map((r: any) => ({ user_id: r.user_id, to: r.typing_to }));
  return res.json({ typing: out });
}

// ---------- sync (écriture) ----------
async function sync(req: any, res: any, me: any) {
  const changes = (req.body && req.body.changes) || {};
  const admin = me.role === 'admin';
  const rejected: { col: string; id: string; reason: string }[] = [];
  const now = new Date().toISOString();
  let tookPost = false;
  const pushJobs: Promise<unknown>[] = [];

  for (const col of COLS) {
    const ch = changes[col];
    if (!ch) continue;
    const upserts: any[] = Array.isArray(ch.upserts) ? ch.upserts : [];
    const deletes: string[] = Array.isArray(ch.deletes) ? ch.deletes : [];

    if (col === 'entries') {
      // Écritures comptables (M14.3) : la synchro n'écrit ni ne supprime JAMAIS une écriture, quel que soit le rôle. Seules les routes accounting-* le font (vérification, numéro attribué par SQL).
      for (const r of upserts) rejected.push({ col, id: String((r && r.id) || ''), reason: 'forbidden' });
      for (const id of deletes) rejected.push({ col, id: String(id), reason: 'forbidden' });
      continue;
    }

    if (me.role === 'cashier' && !POS_COLS.includes(col)) { // Gestionnaire de Caisse : il n'écrit QUE produits, stock, caisse et clients
      for (const r of upserts) rejected.push({ col, id: String((r && r.id) || ''), reason: 'forbidden' });
      for (const id of deletes) rejected.push({ col, id: String(id), reason: 'forbidden' });
      continue;
    }

    if (!admin && ADMIN_ONLY_WRITE.includes(col) && !canWriteMoneyCol(me.role, col) && !(posCanManage(me) && POS_COLS.includes(col))) {
      // Finances : un employé ne peut rien écrire ni supprimer, quoi qu'il envoie
      for (const r of upserts) rejected.push({ col, id: String((r && r.id) || ''), reason: 'forbidden' });
      for (const id of deletes) rejected.push({ col, id: String(id), reason: 'forbidden' });
      continue;
    }

    for (const rec of upserts) {
      if (!rec || typeof rec.id !== 'string') continue;
      const { data: row } = await sb.from(T[col]).select('data').eq('id', rec.id).maybeSingle();
      const existing = row?.data as any | undefined;
      let toSave: any = rec;
      if (col === 'users' && (rec.id === SUPER_ID || rec.role === 'superadmin' || existing?.role === 'superadmin')) { rejected.push({ col, id: rec.id, reason: 'forbidden' }); continue; } // personne ne crée, change ni copie le Maître de contrôle depuis le site

      if (col === 'sheets') {
        // Tableaux (M12.4) : l'opérateur écrit ses tableaux ; l'admin (lecture seule) et les autres rôles sont refusés
        const { data: mine } = await sb.from(T.sheets).select('id, data').eq('data->>owner_id', me.id);
        const others = (mine || []).filter((x: any) => x.id !== rec.id);
        const personal = others.filter((x: any) => !x.data.post_id);
        const counts = { active: personal.filter((x: any) => !x.data.deleted_at).length, total: personal.length, mission: others.length - personal.length };
        let sessionRow: any = null; // tableau de mission (M18.6) : la session doit exister et être celle de l'opérateur
        if (!existing && typeof rec.post_id === 'string' && rec.post_id) { const { data: pr } = await sb.from(T.posts).select('data').eq('id', rec.post_id).maybeSingle(); sessionRow = pr?.data || null; }
        const sv = cleanSheetWrite(rec, existing, { id: me.id, name: String(me.name || ''), role: me.role }, now, counts, sessionRow);
        if (!sv.ok) { rejected.push({ col, id: rec.id, reason: sv.reason }); continue; }
        toSave = sv.save;
      } else if (col === 'reviews') {
        // Évaluations (M5.4) : le responsable écrit ; le salarié ne fait qu'accuser lecture de sa fiche partagée
        if (admin && !existing) {
          const eu = await getUserRow(String(rec.employee_id || ''));
          if (!eu || eu.role === 'admin') { rejected.push({ col, id: rec.id, reason: 'employee' }); continue; }
          rec.employee_name = eu.name;
        }
        const rv = cleanReview(rec, existing, { id: me.id, admin }, now);
        if (!rv.ok) { rejected.push({ col, id: rec.id, reason: rv.reason }); continue; }
        toSave = rv.save;
      } else if (col === 'leaves') {
        // Congés (M5.2) : tous les rôles passent par la même règle ; le salarié ne touche qu'à SA demande, l'admin décide
        const empId = existing ? String(existing.employee_id || '') : (admin ? String(rec.employee_id || '') : me.id);
        if (admin && !existing) {
          const eu = await getUserRow(empId);
          if (!eu || eu.role === 'admin') { rejected.push({ col, id: rec.id, reason: 'employee' }); continue; }
          if (!rec.employee_name) rec.employee_name = eu.name;
        }
        const lv = cleanLeave(rec, existing, { id: me.id, name: String(me.name || ''), admin }, now, await leaveCtx(empId));
        if (!lv.ok) { rejected.push({ col, id: rec.id, reason: lv.reason }); continue; }
        toSave = lv.save;
      } else if (col === 'shifts') {
        // Planning (M15.2) : seul le responsable écrit ; l'entrée est revérifiée (identifiant calculé, date proche) ; le salarié doit exister
        if (!admin) { rejected.push({ col, id: rec.id, reason: 'forbidden' }); continue; }
        const sh = cleanShift(rec, existing, String(me.id), now, { today: madagascarDate(Date.now()) });
        if (!sh.ok) { rejected.push({ col, id: rec.id, reason: sh.reason }); continue; }
        if (!existing) {
          const eu = await getUserRow(String(sh.save.employee_id));
          if (!eu || eu.role === 'admin') { rejected.push({ col, id: rec.id, reason: 'employee' }); continue; }
        }
        toSave = sh.save;
      } else if (col === 'messages' || col === 'groups') {
        const v = col === 'messages' ? await checkMessage(rec, existing, me, admin, now) : await checkGroup(rec, existing, me, admin, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: (v as any).reason || 'forbidden' }); continue; }
        toSave = v.save;
      } else if (!admin && !canMoneyCol(me, col)) {
        let ok = false;
        if (col === 'users') {
          ok = rec.id === me.id && !!existing;
          if (ok) {
            toSave = { ...existing };
            for (const k of ['is_online', 'pending_advance_ar']) if (k in rec) toSave[k] = rec[k];
            // Première photo (obligatoire à l'arrivée) : directe. Ensuite : demande validée par l'admin.
            if ('avatar_url' in rec && !existing.avatar_url) toSave.avatar_url = rec.avatar_url;
          }
        } else if (col === 'posts') {
          ok = rec.employee_id === me.id && EMP_POST_TARGET.includes(rec.status) &&
            (!existing || (existing.employee_id === me.id && OPEN_STATUS.includes(existing.status)));
          if (ok) {
            toSave = { ...rec, calculated_ar: existing?.calculated_ar, admin_notes: existing?.admin_notes, client_price_ar: existing?.client_price_ar, client_id: existing?.client_id }; // le prix client et le lien client ne viennent jamais d'un employé
            // Liste de tâches (M6.3) : seules les cases de la mission comptent ; envoi refusé si la mission exige tout coché
            const { data: crow } = await sb.from(T.contracts).select('data').eq('data->>post_number', String(rec.post_number)).maybeSingle();
            const tasks = Array.isArray((crow as any)?.data?.tasks) ? (crow as any).data.tasks : [];
            const done = cleanTasksDone(rec.tasks_done, tasks);
            if (tasks.length) toSave.tasks_done = done; else delete toSave.tasks_done;
            if (rec.status === 'pending_end' && tasksBlockSubmit((crow as any)?.data, done)) { rejected.push({ col, id: rec.id, reason: 'tasks' }); continue; }
          }
        } else if (col === 'advances') {
          ok = !existing && rec.employee_id === me.id && rec.status === 'pending' &&
            Number.isFinite(rec.amount_ar) && rec.amount_ar > 0 && rec.amount_ar <= 100_000_000;
          if (ok) {
            const cfg = await payCfg();
            if (cfg.capPct > 0) {
              const room = await advanceRoom(me.id, cfg);
              if (room.available !== null && rec.amount_ar > room.available) ok = false; // au-dessus du plafond
            }
          }
        } else if (col === 'securityLogs') {
          ok = !existing && rec.employee_id === me.id;
        }
        if (!ok) { rejected.push({ col, id: rec.id, reason: 'forbidden' }); continue; }
      }
      if (col === 'settings') { toSave = cleanSettingsRecord(rec, existing, me, now); toSave = { ...toSave, news_publish: cleanNewsPolicy(rec.news_publish === undefined ? existing?.news_publish : rec.news_publish) }; toSave = applyBudgets(toSave, rec, existing); toSave = applyPerformance(toSave, rec, existing); toSave = applyHealthAcks(toSave, rec, existing); toSave = applyStockCategories(toSave, rec, existing); toSave = applyStockSpaces(toSave, rec, existing); if (existing?.chat_ephemeral_all_ms) toSave.chat_ephemeral_all_ms = existing.chat_ephemeral_all_ms; else delete toSave.chat_ephemeral_all_ms; } // le mode « éphémère » de la discussion générale n'est écrit que par la route chat-ephemeral ; seul l'admin arrive ici ; `company` et `budgets` sont revérifiés
      if (col === 'settings') {
        // Réglages de la Caisse (C6) : seul l'admin les écrit (les employés n'envoient pas de réglages) ; revérifiés ; un vieux site qui ne les envoie pas ne les efface pas
        const sentPos = (rec as any).pos === undefined ? (existing as any)?.pos : (rec as any).pos;
        if (sentPos !== undefined) toSave = { ...toSave, pos: cleanPosSettings(sentPos) };
        // Modèles de mission (M6.2) : revérifiés ; un vieux site qui ne les envoie pas ne les efface pas
        const sentTpl = (rec as any).mission_templates === undefined ? (existing as any)?.mission_templates : (rec as any).mission_templates;
        if (sentTpl !== undefined) toSave = { ...toSave, mission_templates: cleanMissionTemplates(sentTpl) };
        // Types de travail créés à la main (M26.6b) : revérifiés ; un vieux site qui ne les envoie pas ne les efface pas
        const sentWt = (rec as any).work_types === undefined ? (existing as any)?.work_types : (rec as any).work_types;
        if (sentWt !== undefined) toSave = { ...toSave, work_types: cleanCustomTypes(sentWt) };
        // Missions récurrentes (M15.1) : revérifiées ; un vieux site qui ne les envoie pas ne les efface pas
        const sentRec = (rec as any).recurring_missions === undefined ? (existing as any)?.recurring_missions : (rec as any).recurring_missions;
        if (sentRec !== undefined) toSave = { ...toSave, recurring_missions: cleanRecurring(sentRec) };
        // Rapport automatique (M15.5) : réglage revérifié ; un vieux site qui ne l'envoie pas ne l'efface pas
        const sentAr = (rec as any).auto_report === undefined ? (existing as any)?.auto_report : (rec as any).auto_report;
        if (sentAr !== undefined) toSave = { ...toSave, auto_report: cleanAutoReport(sentAr) };
        // Objectifs par salarié et par équipe (M15.3) : revérifiés ; un vieux site qui ne les envoie pas ne les efface pas
        const sentGoals = (rec as any).team_goals === undefined ? (existing as any)?.team_goals : (rec as any).team_goals;
        if (sentGoals !== undefined) toSave = { ...toSave, team_goals: cleanTeamGoals(sentGoals) };
        // Budget prévu contre réel (M15.4) : plan mensuel revérifié ; un vieux site qui ne l'envoie pas ne l'efface pas
        const sentPlan = (rec as any).monthly_plan === undefined ? (existing as any)?.monthly_plan : (rec as any).monthly_plan;
        if (sentPlan !== undefined) toSave = { ...toSave, monthly_plan: cleanMonthlyPlan(sentPlan) };
        // Clôture de la comptabilité (M14.6) : écrite par la route accounting-close SEULEMENT ; ce qu'envoie le navigateur est ignoré
        if ((existing as any)?.acct_close !== undefined) toSave = { ...toSave, acct_close: (existing as any).acct_close }; else delete (toSave as any).acct_close;
      }
      if (admin && col === 'users') {
        // Dossier du salarié (M5.1) : revérifié ; un vieux site qui ne l'envoie pas ne l'efface pas
        const sentHr = (rec as any).hr === undefined ? existing?.hr : (rec as any).hr;
        const hv = cleanHrFile(sentHr);
        if (!hv.ok) { rejected.push({ col, id: rec.id, reason: 'hr_' + hv.reason }); continue; }
        toSave = { ...toSave };
        if (hv.hr) (toSave as any).hr = hv.hr; else delete (toSave as any).hr;
      }
      if (col === 'users') {
        // Caisse (C8) : `can_sell` (vendre depuis la Caisse) ne se change que par le responsable, et seulement pour un opérateur ou un chef d'équipe avec compte ; un employé ne se l'accorde jamais lui-même
        const wantSell = admin ? (rec as any).can_sell === true : (existing as any)?.can_sell === true;
        const sellRole = (toSave as any).role === 'employee' || (toSave as any).role === 'team_lead';
        if (wantSell && sellRole && !isEntryOnly(existing)) (toSave as any).can_sell = true; else delete (toSave as any).can_sell;
        // Stockage qui vend (`sell_space`) : choisi par le responsable seulement ; la demande du vendeur (`space_request`) n'est écrite que par la route pos-space-request, jamais par la synchro
        const wantSpace = admin ? (rec as any).sell_space : (existing as any)?.sell_space;
        const spaceRole = (toSave as any).role === 'seller' || sellRole;
        if (spaceRole && typeof wantSpace === 'string' && /^[a-z0-9_-]{1,32}$/.test(wantSpace)) (toSave as any).sell_space = wantSpace; else delete (toSave as any).sell_space;
        const wantAdd = admin ? (rec as any).can_add_products === true : (existing as any)?.can_add_products === true; // « peut ajouter des produits » : le responsable seulement
        if (spaceRole && wantAdd) (toSave as any).can_add_products = true; else delete (toSave as any).can_add_products;
        const wantMgr = admin ? (rec as any).can_manage_pos === true : (existing as any)?.can_manage_pos === true; // « Gestionnaire de Caisse » : le responsable seulement, et seulement pour un chef d'équipe avec compte
        if (wantMgr && (toSave as any).role === 'team_lead' && !isEntryOnly(existing)) (toSave as any).can_manage_pos = true; else delete (toSave as any).can_manage_pos;
        if ((existing as any)?.space_request) (toSave as any).space_request = (existing as any).space_request; else delete (toSave as any).space_request;
      }
      if (col === 'users') { if (isEntryOnly(existing)) (toSave as any).entry_only = true; else delete (toSave as any).entry_only; } // M26.7 : le drapeau « suivi par saisie » ne se change que par la création
      if (admin && col === 'users') {
        // Paie de CET employé (module 26, M26.6) : mode connu et tarif 0 à 100 000 000 Ar, sinon refusé ; vide = on retombe sur le réglage de l'entreprise
        const pm = (rec as any).pay_mode, pr = (rec as any).pay_rate_ar;
        if (pm === undefined || pm === null || pm === '') delete (toSave as any).pay_mode;
        else if (!decIsMode(pm)) { rejected.push({ col, id: rec.id, reason: 'pay_mode' }); continue; }
        if (pr === undefined || pr === null || pr === '' || pr === 0) delete (toSave as any).pay_rate_ar;
        else if (typeof pr !== 'number' || !isFinite(pr) || pr < 0 || pr > 100000000) { rejected.push({ col, id: rec.id, reason: 'pay_rate' }); continue; }
        else (toSave as any).pay_rate_ar = Math.round(pr);
      }
      if (col === 'clients') {
        const v = cleanClient(rec, existing, me.id, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        toSave = v.save;
      }
      if (admin && col === 'contracts') {
        const v = cleanMissionDeadline(toSave);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        toSave = v.save;
        const tk = cleanMissionTasks(toSave);
        if (!tk.ok) { rejected.push({ col, id: rec.id, reason: tk.reason }); continue; }
        toSave = tk.save;
      }
      if (col === 'suppliers') {
        const v = cleanSupplier(rec, existing, me.id, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        toSave = v.save;
      }
      if (admin && (col === 'contracts' || col === 'posts')) {
        // Lien mission ou session → fiche client : texte court, et la fiche doit exister ; sans lien, on n'écrit pas le champ.
        const ref = cleanClientRef((toSave as any)?.client_id);
        if (!ref.ok) { rejected.push({ col, id: rec.id, reason: 'client' }); continue; }
        if (ref.id) {
          const { data: crow } = await sb.from(T.clients).select('id').eq('id', ref.id).maybeSingle();
          if (!crow) { rejected.push({ col, id: rec.id, reason: 'client' }); continue; }
          toSave = { ...toSave, client_id: ref.id };
        } else if (toSave && typeof toSave === 'object' && 'client_id' in toSave) {
          toSave = { ...toSave }; delete (toSave as any).client_id;
        }
      }
      if (col === 'cash') {
        // Un paiement lié à une facture (ou portant un reçu) ne se modifie JAMAIS par la synchro : il est créé par invoice-pay et reste tel quel
        if (existing && (existing.invoice_id || existing.receipt_no)) { rejected.push({ col, id: rec.id, reason: 'invoice_locked' }); continue; }
        const v = cleanCash(rec, existing, me.id, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        toSave = v.save;
        if (v.save.supplier_id) { const { data: sr } = await sb.from(T.suppliers).select('id').eq('id', v.save.supplier_id).maybeSingle(); if (!sr) { rejected.push({ col, id: rec.id, reason: 'supplier' }); continue; } }
        if (v.save.po_id) { const { data: pr } = await sb.from(T.purchases).select('id').eq('id', v.save.po_id).maybeSingle(); if (!pr) { rejected.push({ col, id: rec.id, reason: 'po' }); continue; } }
      }
      if (col === 'invoices') {
        // La synchro n'écrit que des BROUILLONS. Émission, avoir et paiement passent par invoice-issue, invoice-cancel et invoice-pay ; une facture émise ne change plus.
        if (existing && (existing.status !== 'draft' || (existing.type || 'invoice') !== 'invoice')) { rejected.push({ col, id: rec.id, reason: 'locked' }); continue; }
        const v = cleanInvoice(rec, existing, me.id, now, await companyNow());
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        const { data: crow } = await sb.from(T.clients).select('id').eq('id', v.save.client_id).maybeSingle();
        if (!crow) { rejected.push({ col, id: rec.id, reason: 'client' }); continue; }
        const refs: string[] = [...new Set<string>(v.save.lines.flatMap((l: any) => l.refs || []))];
        if (refs.length) {
          const { data: chk } = await sb.rpc('df_invoice_ref_check', { p_id: rec.id, p_refs: refs });
          if (chk?.taken?.length) { rejected.push({ col, id: rec.id, reason: 'refs_taken' }); continue; }
          if (chk?.missing?.length) { rejected.push({ col, id: rec.id, reason: 'refs_missing' }); continue; }
        }
        toSave = v.save;
      }
      if (col === 'products') {
        const v = cleanProduct(rec, existing, me.id, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        toSave = v.save;
      }
      if (col === 'stock') {
        const v = cleanStockMove(rec, existing, me.id, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        const { data: prow } = await sb.from(T.products).select('id, data').eq('id', v.save.product_id).maybeSingle();
        if (!prow || (prow.data as any)?.archived === true) { rejected.push({ col, id: rec.id, reason: 'product' }); continue; } // mouvement d'un produit qui n'existe pas
        if (v.save.supplier_id) { const { data: sr } = await sb.from(T.suppliers).select('id').eq('id', v.save.supplier_id).maybeSingle(); if (!sr) { rejected.push({ col, id: rec.id, reason: 'supplier' }); continue; } }
        if (v.save.po_id) { const { data: pr } = await sb.from(T.purchases).select('id').eq('id', v.save.po_id).maybeSingle(); if (!pr) { rejected.push({ col, id: rec.id, reason: 'po' }); continue; } }
        toSave = v.save;
      }
      if (col === 'quotes') {
        const v = cleanQuote(rec, existing, me.id, now, await companyNow());
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        const { data: qcl } = await sb.from(T.clients).select('id').eq('id', v.save.client_id).maybeSingle();
        if (!qcl) { rejected.push({ col, id: rec.id, reason: 'client' }); continue; }
        if (v.save.invoice_id) { const { data: qin } = await sb.from(T.invoices).select('id').eq('id', v.save.invoice_id).maybeSingle(); if (!qin) { rejected.push({ col, id: rec.id, reason: 'invoice' }); continue; } }
        toSave = v.save;
      }
      if (col === 'purchases') {
        const v = cleanPurchase(rec, existing, me.id, now);
        if (!v.ok) { rejected.push({ col, id: rec.id, reason: v.reason }); continue; }
        const { data: srow } = await sb.from(T.suppliers).select('id').eq('id', v.save.supplier_id).maybeSingle();
        if (!srow) { rejected.push({ col, id: rec.id, reason: 'supplier' }); continue; } // fournisseur qui n'existe pas
        const ids: string[] = v.save.lines.map((l: any) => l.product_id);
        const { data: prows } = await sb.from(T.products).select('id').in('id', ids);
        if ((prows || []).length !== ids.length) { rejected.push({ col, id: rec.id, reason: 'product' }); continue; } // produit qui n'existe pas
        toSave = v.save;
      }
      if (col === 'news') {
        // Réservé au responsable (les autres sont déjà refusés plus haut). On ne perd jamais les réactions reçues.
        // Le statut, le motif de refus et les fichiers d'une publication existante ne changent jamais par ici.
        toSave = {
          id: rec.id, author_id: existing?.author_id || me.id, author_name: String(rec.author_name || existing?.author_name || me.name || '').slice(0, 80),
          author_role: existing?.author_role || 'admin',
          title: String(rec.title || '').slice(0, 120), text: String(rec.text || '').slice(0, NEWS_MAX_TEXT),
          created_at: existing?.created_at || rec.created_at || now, pinned: !!rec.pinned,
          ...pickAudience(rec.audience === undefined && rec.audience_users === undefined ? existing?.audience : rec.audience, rec.audience === undefined && rec.audience_users === undefined ? existing?.audience_users : rec.audience_users), // ancien site qui n'envoie pas le public : on garde l'existant
          ...(existing && (String(rec.text || '').slice(0, NEWS_MAX_TEXT) !== String(existing.text || '') || String(rec.title || '').slice(0, 120) !== String(existing.title || '')) && (existing.status || 'published') === 'published' ? { edited_at: now } : (existing?.edited_at ? { edited_at: existing.edited_at } : {})),
          status: existing?.status || 'published',
          files: existing ? (Array.isArray(existing.files) ? existing.files : []) : cleanFiles(rec.files, me.id),
          loves: Array.isArray(existing?.loves) ? existing.loves : [], comments: Array.isArray(existing?.comments) ? existing.comments : [],
          shares: Number(existing?.shares) || 0,
          ...(existing ? (existing.poll ? { poll: existing.poll } : {}) : (pollClean(rec.poll) ? { poll: pollClean(rec.poll) } : {})), // sondage : créé une seule fois ; votes et clôture seulement par les routes news-vote / news-poll-close
          ...(existing?.reject_reason ? { reject_reason: existing.reject_reason } : {}),
          ...(existing?.submitted_at ? { submitted_at: existing.submitted_at } : {}),
          ...(existing?.files_removed ? { files_removed: existing.files_removed } : {}),
        };
        if (!toSave.text.trim() && !toSave.files.length) { rejected.push({ col, id: rec.id, reason: 'empty' }); continue; }
      }
      if (col === 'posts' && toSave) toSave = stampPostTimes(existing, toSave, now); // heures des étapes : posées ici, jamais par le navigateur
      await sb.from(T[col]).upsert({ id: rec.id, data: toSave, updated_at: now });
      if ((admin || isMoneyRole(me.role) || canMoneyCol(me, col)) && existing) {
        // Journal d'audit : changement de tarif et de réglage (jamais bloquant ; seuls les noms de champs des Conditions sont notés, pas leurs valeurs)
        if (col === 'settings') {
          const tch = auditChanges(existing, toSave, AUDIT_TARIFF_KEYS);
          if (tch.length) await auditLog(me, 'tariff_change', { type: 'settings', id: rec.id, label: 'Réglages' }, tch.join(' ; '));
          const sk = auditSettingsKeys(existing, toSave);
          if (sk.length) await auditLog(me, 'settings_change', { type: 'settings', id: rec.id, label: 'Réglages' }, sk.join(', '));
          const cp = (Array.isArray((toSave as any).company_log) ? (toSave as any).company_log : []).filter((x: any) => x && x.at === now).map((x: any) => x.path);
          if (cp.length) await auditLog(me, 'company_change', { type: 'settings', id: rec.id, label: 'Conditions' }, cp.join(', '));
        } else if (col === 'contracts' || col === 'products') {
          const tch = auditChanges(existing, toSave, col === 'products' ? ['buy_price_ar', 'sell_price_ar'] : ['client_price_ar']);
          if (tch.length) await auditLog(me, 'tariff_change', { type: col, id: rec.id, label: auditLabelOf(toSave) }, tch.join(' ; '));
        } else if (col === 'cash') {
          // Ligne de caisse modifiée (montant, date, catégorie, sens) : ancien → nouveau, jamais bloquant ; la note et les liens ne sont pas notés
          const cch = auditChanges(existing, toSave, ['amount_ar', 'date', 'category', 'kind']);
          if (cch.length) await auditLog(me, 'cash_change', { type: 'cash', id: rec.id, label: auditCut(`${(toSave as any).category || 'Caisse'} ${(toSave as any).date || ''}`, 80) }, cch.join(' ; '));
        }
      }
      if (admin && col === 'posts' && existing && toSave && existing.status !== toSave.status) {
        // Notification de l'opérateur (M6.4) : début validé, mission validée ou refusée
        const k = pushKindFor(existing.status, toSave.status);
        if (k && toSave.employee_id) pushJobs.push(pushTo([String(toSave.employee_id)], pushText(k, { post_number: toSave.post_number, title: toSave.client_name, reason: toSave.rejection_reason }), `${k}:${rec.id}`.slice(0, 60), { go: 'active-post' }, 'missions'));
      }
      // Notifications externes (partie 2a) : ce que la cloche montre arrive aussi hors de l'appli, avec le lien exact ; jamais de montant ni de texte de message
      if (col === 'posts' && !admin && toSave && (toSave.status === 'pending_start' || toSave.status === 'pending_end') && (!existing || existing.status !== toSave.status)) {
        const kind: NotifyKind = toSave.status === 'pending_start' ? 'val_start' : 'val_end';
        pushJobs.push(pushAdmins(notifyCat(kind), notifyText(kind, { name: toSave.employee_name, client: toSave.client_name }), `${kind}:${rec.id}`.slice(0, 60), { go: 'validations', filter: toSave.status === 'pending_start' ? 'starts' : 'ends', nav: `val-post-${rec.id}` }));
      }
      if (col === 'advances' && toSave) {
        if (!existing && !admin && toSave.status === 'pending') pushJobs.push(pushAdmins('validations', notifyText('advance_new', { name: toSave.employee_name }), `adv_new:${rec.id}`.slice(0, 60), { go: 'validations', filter: 'advances', nav: `val-adv-${rec.id}` }));
        else if (existing && existing.status === 'pending' && (toSave.status === 'approved' || toSave.status === 'rejected') && toSave.employee_id) pushJobs.push(pushTo([String(toSave.employee_id)], notifyText(toSave.status === 'approved' ? 'advance_ok' : 'advance_no', { reason: toSave.admin_notes }), `adv_${toSave.status}:${rec.id}`.slice(0, 60), { go: 'advances', nav: `adv-${rec.id}` }, 'advances'));
      }
      if (col === 'securityLogs' && !existing && toSave) pushJobs.push(pushAdmins('security', notifyText('security', { name: toSave.employee_name }), `sec:${rec.id}`.slice(0, 60), { go: 'security', nav: `sec-${rec.id}` }));
      if (col === 'messages' && !existing && toSave && toSave.sender_id && !toSave.send_at) pushJobs.push(pushMessage(toSave)); // un message programmé est notifié à son heure (releaseScheduledMessages)
      if (col === 'news' && !existing && toSave && (toSave.status || 'published') === 'published') pushJobs.push(pushNewsNew(toSave)); // publication du responsable : tout le public concerné
      if (!admin && col === 'posts' && OPEN_STATUS.includes(rec.status)) tookPost = true;
    }

    const keepMove = new Map<string, boolean>(); // produit → « ses mouvements restent » (archivé, ou en train de l'être dans cet envoi)
    for (const id of deletes) {
      if (col === 'stock' && (admin || isMoneyRole(me.role) || canMoneyCol(me, col))) {
        // Le site efface aussi les mouvements d'un produit supprimé. Si le produit est archivé (déjà vendu), ses mouvements restent : ses retours et ses rapports en ont besoin.
        const { data: mrow } = await sb.from(T.stock).select('data').eq('id', id).maybeSingle();
        const pid = mrow && (mrow.data as any)?.product_id ? String((mrow.data as any).product_id) : '';
        if (pid) {
          if (!keepMove.has(pid)) {
            const { data: prow } = await sb.from(T.products).select('data').eq('id', pid).maybeSingle();
            let keep = !!prow && (prow.data as any)?.archived === true;
            const going = Array.isArray(changes.products?.deletes) && changes.products.deletes.map(String).includes(pid);
            if (!keep && prow && going) { const { data: sold } = await sb.from(POS_SALES).select('id').filter('data->lines', 'cs', JSON.stringify([{ product_id: pid }])).limit(1); keep = !!(sold && sold.length); }
            keepMove.set(pid, keep);
          }
          if (keepMove.get(pid)) continue;
        }
      }
      if (col === 'sheets') {
        // Tableaux : seul le propriétaire (opérateur) supprime ; l'admin lit seulement
        const { data: srow } = await sb.from(T.sheets).select('data').eq('id', id).maybeSingle();
        if (srow && !(me.role === 'employee' && (srow.data as any).owner_id === me.id)) { rejected.push({ col, id, reason: 'forbidden' }); continue; }
        await sb.from(T.sheets).delete().eq('id', id);
        continue;
      }
      // Journal d'audit : le nom de ce qu'on supprime est lu AVANT (la ligne disparaît ensuite). Les messages ne sont pas notés.
      const auditDel = (admin || isMoneyRole(me.role) || canMoneyCol(me, col)) && col !== 'messages' ? (await sb.from(T[col]).select('data').eq('id', id).maybeSingle()).data : null;
      if (!admin && !canMoneyCol(me, col)) {
        let ok = false;
        if (col === 'posts') {
          const { data: row } = await sb.from(T.posts).select('data').eq('id', id).maybeSingle();
          ok = !!row && row.data.employee_id === me.id && row.data.status === 'pending_start';
        } else if (col === 'messages') {
          const { data: row } = await sb.from(T.messages).select('data').eq('id', id).maybeSingle();
          ok = !!row && row.data.sender_id === me.id;
        } else if (col === 'groups') {
          const g = await getGroup(id);
          ok = !!g && g.owner_id === me.id;
        }
        if (!ok) { rejected.push({ col, id, reason: 'forbidden' }); continue; }
      }
      if (col === 'clients') {
        // Un client qui a des missions, des sessions ou des factures ne se supprime jamais : on le désactive (active = false).
        const { data: usedC } = await sb.from(T.contracts).select('id').eq('data->>client_id', id).limit(1);
        const { data: usedP } = await sb.from(T.posts).select('id').eq('data->>client_id', id).limit(1);
        const { data: usedI } = await sb.from(T.invoices).select('id').eq('data->>client_id', id).limit(1);
        const { data: usedQ } = await sb.from(T.quotes).select('id').eq('data->>client_id', id).limit(1);
        if ((usedC && usedC.length) || (usedP && usedP.length) || (usedI && usedI.length) || (usedQ && usedQ.length)) { rejected.push({ col, id, reason: 'in_use' }); continue; }
      }
      if (col === 'invoices' || col === 'cash') {
        // Une facture émise (ou annulée, ou un avoir) ne se supprime jamais : on l'annule par un avoir. Un paiement lié à une facture non plus. Seul un brouillon se supprime.
        const { data: xrow } = await sb.from(T[col]).select('data').eq('id', id).maybeSingle();
        const xd: any = xrow?.data;
        if (xd && ((col === 'invoices' && xd.status !== 'draft') || (col === 'cash' && (xd.invoice_id || xd.receipt_no)))) { rejected.push({ col, id, reason: col === 'cash' ? 'invoice_locked' : 'locked' }); continue; }
      }
      if (col === 'suppliers') {
        // Un fournisseur qui a servi (bon de commande, entrée de stock, dépense) ne se supprime jamais : on l'archive (active = false).
        let inUse = false;
        for (const t of [T.purchases, T.stock, T.cash]) {
          const { data: used } = await sb.from(t).select('id').eq('data->>supplier_id', id).limit(1);
          if (used && used.length) { inUse = true; break; }
        }
        if (inUse) { rejected.push({ col, id, reason: 'in_use' }); continue; }
      }
      if (col === 'quotes') {
        // Seuls un brouillon et un devis refusé (jamais facturé) se suppriment : un devis envoyé ou accepté reste (histoire du client).
        const { data: qrow } = await sb.from(T.quotes).select('data').eq('id', id).maybeSingle();
        if (qrow && (qrow.data.invoice_id || (qrow.data.status !== 'draft' && qrow.data.status !== 'refused'))) { rejected.push({ col, id, reason: 'status' }); continue; }
      }
      if (col === 'purchases') {
        // Seuls un brouillon et un bon annulé se suppriment : un bon commandé ou reçu reste (historique des achats).
        const { data: prow } = await sb.from(T.purchases).select('data').eq('id', id).maybeSingle();
        if (prow && prow.data.status !== 'draft' && prow.data.status !== 'cancelled') { rejected.push({ col, id, reason: 'status' }); continue; }
      }
      if (col === 'products') {
        // Un produit cité par un bon en cours (brouillon ou commandé) ne se supprime pas.
        const { data: inPo } = await sb.from(T.purchases).select('id').in('data->>status', ['draft', 'ordered']).filter('data->lines', 'cs', JSON.stringify([{ product_id: id }])).limit(1);
        if (inPo && inPo.length) { rejected.push({ col, id, reason: 'in_use' }); continue; }
        // Un produit déjà VENDU ne s'efface pas (ses ventes, ses retours et ses rapports en ont besoin) : il est archivé, invisible du site, avec ses mouvements.
        const { data: sold } = await sb.from(POS_SALES).select('id').filter('data->lines', 'cs', JSON.stringify([{ product_id: id }])).limit(1);
        if (sold && sold.length) {
          const { data: arow } = await sb.from(T.products).select('data').eq('id', id).maybeSingle();
          if (arow && arow.data) {
            const at = new Date().toISOString();
            const up: any = await sb.from(T.products).update({ data: { ...(arow.data as any), archived: true, archived_at: at }, updated_at: at }).eq('id', id);
            if (up && up.error) { rejected.push({ col, id, reason: 'internal' }); continue; }
            ARCH_CACHE = null;
            await auditLog(me, 'delete', { type: col, id, label: auditLabelOf((arow.data as any)) }, 'Archivé (produit déjà vendu : ventes et retours gardés)');
          }
          continue;
        }
      }
      if (col === 'users') {
        const u = await getUserRow(id);
        if (id === SUPER_ID || u?.role === 'superadmin') { rejected.push({ col, id, reason: 'forbidden' }); continue; }
        if (u?.role === 'admin') { rejected.push({ col, id, reason: 'admin' }); continue; }
        await purgeEmployee(id); // efface aussi toutes ses données (missions, messages, publications, fichiers…)
        await sb.from('df_credentials').delete().eq('user_id', id);
        await sb.from('df_totp').delete().eq('id', id);
        await sb.from(PRESENCE).delete().eq('user_id', id);
        await sb.from(PUSH_SUBS).delete().eq('data->>user_id', id); // plus de notifications pour un compte supprimé
      }
      if (col === 'news') {
        const { data: nrow } = await sb.from(T.news).select('data').eq('id', id).maybeSingle();
        if (nrow) await dropFiles(newsFilesOf(nrow.data));
      }
      await sb.from(T[col]).delete().eq('id', id);
      if (auditDel) await auditLog(me, 'delete', { type: col, id, label: auditLabelOf(auditDel.data) });
      if (col === 'products') await sb.from(T.stock).delete().eq('data->>product_id', id); // un produit supprimé emporte ses mouvements
      if (col === 'groups') {
        await sb.from(T.messages).delete().eq('data->>recipient_id', id);
        await sb.from(CHAT_READS).delete().eq('thread', id);
      }
    }
  }
  if (tookPost) await sb.from(PRESENCE).update({ waiting_since: null }).eq('user_id', me.id);
  if (pushJobs.length) await later(Promise.allSettled(pushJobs));
  return res.json({ ok: true, rejected });
}

// ---------- Facturation : émission, avoir, paiement (numéros attribués par des fonctions SQL atomiques) ----------
async function companyNow() {
  const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  return readCompany((st?.data as any)?.company);
}
/** Ce qu'il faut savoir pour juger une demande de congé : date du jour (Madagascar), solde annuel et jours travaillés des Conditions, autres demandes du même salarié. */
async function leaveCtx(employeeId: string) {
  const company = await companyNow();
  const { data: rows } = await sb.from(T.leaves).select('data').eq('data->>employee_id', employeeId);
  return {
    today: new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10),
    allowance: Number((company as any)?.leave?.leave_days_per_year) || 0,
    perWeek: Number((company as any)?.leave?.work_days_per_week) || 0,
    others: (rows || []).map((r: any) => r.data),
  };
}
const invoiceFail = (res: any, message: string) => { const f = invoiceErrorOf(message); return res.status(f.status).json({ error: f.error, ...(f.max !== undefined ? { max: f.max } : {}) }); };
const newDocId = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

async function invoiceIssue(req: any, res: any, me: any) {
  const no = moneyOnly(res, me); if (no) return no;
  const id = String(req.body?.id || '');
  if (!id) return res.status(400).json({ error: 'Demande invalide.' });
  const { data: row } = await sb.from(T.invoices).select('data, updated_at').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: INVOICE_ERRORS.invoice_missing[1] });
  const draft: any = row.data;
  if ((draft.type || 'invoice') !== 'invoice' || draft.status !== 'draft') return res.status(409).json({ error: INVOICE_ERRORS.not_draft[1] });
  const company = await companyNow();
  if (!String(company.identity.name || '').trim()) return res.status(422).json({ error: "Écris le nom de ton entreprise dans Réglages > Conditions avant d'émettre une facture.", code: 'company_incomplete' });
  const { data: crow } = await sb.from(T.clients).select('data').eq('id', draft.client_id).maybeSingle();
  if (!crow) return res.status(409).json({ error: "Le client de cette facture n'existe plus." });
  const now = new Date().toISOString();
  const v = cleanInvoice(draft, draft, me.id, now, company); // revérifie tout, recalcule les totaux avec la TVA actuelle
  if (!v.ok) return res.status(422).json({ error: 'Brouillon invalide.', code: v.reason });
  const today = invTodayMada();
  const patch = { ...invoiceIssuePatch(v.save, crow.data, company, today), lines: v.save.lines, note: v.save.note };
  const { data, error } = await sb.rpc('df_issue_invoice', { p_id: id, p_expected: row.updated_at, p_prefix: company.billing.invoice_prefix, p_year: Number(today.slice(0, 4)), p_patch: patch });
  if (error) return invoiceFail(res, error.message);
  await auditLog(me, 'invoice_issue', { type: 'invoices', id, label: auditLabelOf(data) || id }, `Client : ${auditLabelOf(crow.data)}`);
  return res.json({ ok: true, invoice: data });
}

async function invoiceCancel(req: any, res: any, me: any) {
  const no = moneyOnly(res, me); if (no) return no;
  const id = String(req.body?.id || '');
  if (!id) return res.status(400).json({ error: 'Demande invalide.' });
  const today = invTodayMada();
  const { data, error } = await sb.rpc('df_cancel_invoice', { p_id: id, p_credit_id: newDocId('cn'), p_prefix: 'AV-', p_year: Number(today.slice(0, 4)), p_today: today, p_by: me.id });
  if (error) return invoiceFail(res, error.message);
  await auditLog(me, 'invoice_cancel', { type: 'invoices', id, label: id }, 'Annulée par un avoir');
  return res.json({ ok: true, ...data });
}

async function invoicePay(req: any, res: any, me: any) {
  const no = moneyOnly(res, me); if (no) return no;
  const id = String(req.body?.id || '');
  const amount = invNum(req.body?.amount);
  const date = invDate(req.body?.date);
  if (!id || !date) return res.status(400).json({ error: 'Demande invalide.' });
  if (!Number.isFinite(amount) || amount < 1 || amount > INV_MAX || amount !== Math.trunc(amount)) return res.status(400).json({ error: INVOICE_ERRORS.bad_amount[1] });
  const company = await companyNow();
  const today = invTodayMada();
  const { data, error } = await sb.rpc('df_pay_invoice', {
    p_id: id, p_cash_id: newDocId('cash'), p_amount: amount, p_date: date, p_method: String(req.body?.method || '').slice(0, 40), p_note: String(req.body?.note || '').slice(0, 300),
    p_prefix: company.billing.receipt_prefix, p_year: Number(today.slice(0, 4)), p_by: me.id,
  });
  if (error) return invoiceFail(res, error.message);
  await auditLog(me, 'invoice_pay', { type: 'invoices', id, label: id }, `${amount} Ar le ${date}${req.body?.method ? ` (${String(req.body.method).slice(0, 40)})` : ''}`);
  return res.json({ ok: true, ...data });
}


/** Annule un paiement de facture saisi par erreur : une ligne de correction liée (jamais de suppression), motif obligatoire, tracé dans le Journal d'audit. */
async function invoiceVoidPayment(req: any, res: any, me: any) {
  const no = moneyOnly(res, me); if (no) return no;
  const id = String(req.body?.id || '');
  const paymentId = String(req.body?.payment_id || '');
  const reason = String(req.body?.reason || '').trim().slice(0, 200);
  if (!id || !paymentId) return res.status(400).json({ error: 'Demande invalide.' });
  if (reason.length < 10) return res.status(400).json({ error: INVOICE_ERRORS.bad_reason[1], code: 'bad_reason' });
  const today = invTodayMada();
  const { data, error } = await sb.rpc('df_void_invoice_payment', { p_id: id, p_cash_id: paymentId, p_void_id: newDocId('cash'), p_date: today, p_reason: reason, p_by: me.id });
  if (error) return invoiceFail(res, error.message);
  await auditLog(me, 'invoice_void_payment', { type: 'invoices', id, label: id }, `${data?.cash?.amount_ar ?? ''} Ar : ${reason}`);
  return res.json({ ok: true, ...data });
}


// ---------- Caisse (C8) : vendre, rendre, lister ----------
const posFail = (res: any, message: string) => {
  const e = posErrorOf(message);
  return res.status(e.status).json({ error: e.error, code: e.code, ...(e.id !== undefined ? { id: e.id } : {}), ...(e.have !== undefined ? { have: e.have } : {}), ...(e.total !== undefined ? { total: e.total } : {}) });
};
const posForbidden = (res: any) => res.status(403).json({ error: "Tu n'as pas le droit de vendre. Demande au responsable de t'autoriser.", code: "forbidden" });
async function posAllRows(table: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select("data").order("id").range(from, from + 999);
    if (error) throw new Error("pos_read"); // jamais de liste partielle en silence : un stock faux est pire qu'une erreur
    if (!data || !data.length) break;
    out.push(...data.map((r: any) => r.data));
    if (data.length < 1000) break;
  }
  return out;
}
/** Remise vendeur : le réglage « Remises » (Caisse) et le plafond en %, lus à chaque fois (pas de copie gardée : éteindre le réglage coupe la remise tout de suite). */
/** Stockage du vendeur : fixé par le responsable (`sell_space` sur sa fiche). Vide = pas de limite (comme avant). Le responsable n'est jamais limité. */
/** Quand il y a PLUSIEURS stockages, un vendeur est toujours limité à UN stockage : celui choisi par le responsable, sinon le principal (« main ») tant que le responsable n'a rien choisi. Un seul stockage = pas de limite. */
async function posMySpace(me: any): Promise<string | null> {
  if (!me || posCanManage(me)) return null;
  const names = await posSpaceNames();
  if (names.length < 2) return null;
  const ok = (id: any) => typeof id === "string" && names.some((s) => s.id === id);
  if (ok(me.sell_space)) return me.sell_space;
  return ok("main") ? "main" : names[0].id;
}
const posStorageOf = (p: any): string => (p && typeof p.storage_id === "string" && p.storage_id ? p.storage_id : "main");
/** Vrai si tous les produits sont dans le stockage du vendeur (un produit inconnu est laissé à la base : « produit introuvable »). */
async function posSpaceOk(me: any, ids: string[]): Promise<boolean> {
  const mine = await posMySpace(me);
  if (!mine) return true;
  const want = [...new Set(ids.map((id) => String(id)))];
  if (!want.length) return true;
  const { data, error } = await sb.from(T.products).select("data").in("id", want); // seulement les produits de la vente, pas tout le catalogue
  if (error) throw new Error("pos_read");
  const byId = new Map((data || []).map((r: any) => [String(r.data && r.data.id), r.data]));
  return want.every((id) => { const p = byId.get(id); return !p || posStorageOf(p) === mine; });
}
/** Ajouter des produits : le responsable l'autorise PAR VENDEUR (`can_add_products` sur la fiche). Le responsable le peut toujours. */
const posCanAdd = (me: any): boolean => posCanSell(me) && (posCanManage(me) || me.can_add_products === true);
/** Le vendeur autorisé crée un produit : nom, prix de vente, quantité de départ, photo, RIEN d'autre (prix d'achat 0, pas de catégorie). Il va dans SON stockage. Jamais d'écrasement d'un produit existant. */
async function posProductAddRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  if (!posCanAdd(me)) return posFail(res, "add_off");
  const b = req.body;
  if (!b || typeof b !== "object" || !posIdOk(b.product_id)) return posFail(res, "bad_id");
  const name = String(b.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return posFail(res, "bad_name");
  const price = Number(b.sell_price_ar);
  if (!Number.isInteger(price) || price < 1 || price > 1_000_000_000) return posFail(res, "bad_price");
  const qty = b.qty === undefined || b.qty === null || b.qty === "" ? 0 : Number(b.qty);
  if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) return posFail(res, "bad_qty");
  const rows = await posAllRows(T.products);
  const same = rows.find((p: any) => p && p.id === b.product_id);
  if (same) return same.created_by === me.id ? res.json({ ok: true, duplicate: true, id: same.id }) : posFail(res, "id_taken"); // même demande renvoyée après une coupure : rien de plus n'est écrit
  const sid = (await posMySpace(me)) || "main";
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  if (rows.some((p: any) => p && p.archived !== true && key(String(p.name || "")) === key(name) && posStorageOf(p) === sid)) return posFail(res, "name_taken");
  const order = b.zone_order === undefined || b.zone_order === null || b.zone_order === 0 ? 0 : b.zone_order; // numéro dans la zone : 1 à 9999, rien ou 0 = aucun ; un faux numéro est refusé (pas ignoré en silence)
  if (order !== 0 && !(typeof order === "number" && Number.isInteger(order) && order >= 1 && order <= 9999)) return posFail(res, "bad_order");
  const now = new Date().toISOString();
  const c = cleanProduct({ id: b.product_id, name, sell_price_ar: price, buy_price_ar: 0, photo_url: typeof b.photo_url === "string" ? b.photo_url : "", storage_id: sid, zone_id: typeof b.zone_id === "string" ? b.zone_id : undefined, zone_order: order || undefined }, null, me.id, now);
  if (!c.ok) return posFail(res, c.reason === "photo" ? "bad_photo" : "bad_name");
  const up: any = await sb.from(T.products).upsert({ id: b.product_id, data: c.save, updated_at: now });
  if (up && up.error) return posFail(res, "internal");
  if (qty > 0) { // quantité de départ = une entrée de stock (même id si renvoyée : jamais comptée deux fois)
    const mid = `${b.product_id}-start`;
    const mv = { id: mid, product_id: b.product_id, type: "in", qty, date: invTodayMada(), note: "Stock de départ (ajouté depuis la Caisse)", created_by: me.id, created_at: now, updated_at: now };
    const um: any = await sb.from(T.stock).upsert({ id: mid, data: mv, updated_at: now });
    if (um && um.error) return posFail(res, "internal");
  }
  await auditLog(me, "pos_product_add", { type: "products", id: b.product_id, label: name }, `Produit ajouté depuis la Caisse : ${name}, ${price} Ar, quantité ${qty}`);
  return res.json({ ok: true, duplicate: false, id: b.product_id });
}

/** Nettoie la demande « mets ces produits dans cette zone, avec ce numéro » : 1 à 50 produits, chacun avec une zone, un numéro, ou les deux ; jamais deux fois le même produit. COPIE EXACTE de `cleanAssign` (src/utils/zonePlan.ts), comparée au hasard par check:pos-server. Ne dit rien de l'existence de la zone ou du produit : la route le vérifie. */
function posAssignClean(raw: unknown): { ok: true; items: { id: string; zone?: string; order?: number }[] } | { ok: false; code: string } {
  const ordOk = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 9999;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, code: "bad_items" };
  if (raw.length > 50) return { ok: false, code: "too_many" };
  const seen = new Set<string>(); const items: { id: string; zone?: string; order?: number }[] = [];
  for (const r of raw as any[]) {
    if (!r || typeof r !== "object" || !posIdOk(r.product_id) || seen.has(r.product_id)) return { ok: false, code: "bad_items" };
    seen.add(r.product_id);
    const it: { id: string; zone?: string; order?: number } = { id: r.product_id };
    if (r.zone_id !== undefined) {
      if (r.zone_id === null || r.zone_id === "" || r.zone_id === "home") it.zone = "";
      else if (typeof r.zone_id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(r.zone_id)) it.zone = r.zone_id;
      else return { ok: false, code: "bad_items" };
    }
    if (r.order !== undefined) {
      if (r.order === null || r.order === 0) it.order = 0;
      else if (ordOk(r.order)) it.order = r.order;
      else return { ok: false, code: "bad_order" };
    }
    if (it.zone === undefined && it.order === undefined) return { ok: false, code: "bad_items" };
    items.push(it);
  }
  return { ok: true, items };
}
/** Déplacer des produits dans une zone et/ou leur donner un numéro dans la zone (tous ceux qui peuvent vendre : vendeur, responsable, opérateur autorisé).
 *  Le serveur ne change QUE `zone_id` et `zone_order`, jamais un prix, un stock ou un nom. Tout ou rien (une seule écriture). Un vendeur ne touche que les produits de SON stockage ;
 *  la zone doit exister dans le plan de ce stockage (« Accueil » = enlever la zone) ; un produit archivé ou inconnu = refus. */
async function posZoneAssignRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  const b = req.body;
  if (!b || typeof b !== "object") return posFail(res, "bad_items");
  const mine = await posMySpace(me);
  const asked = typeof b.storage_id === "string" && b.storage_id ? b.storage_id : "";
  if (asked && !posIdOk(asked)) return posFail(res, "bad_items");
  if (mine && asked && asked !== mine) return posFail(res, "space");
  const sid = mine || asked || "main";
  const c = posAssignClean(b.items);
  if (!c.ok) return posFail(res, c.code);
  if (c.items.some((i) => i.zone)) { // une zone nommée doit exister dans le plan de ce stockage
    const cur: any = await sb.rpc("df_get_stock_plan", { p_storage_id: sid });
    if (cur && cur.error) return posFail(res, "internal");
    const zs = cur && cur.data && cur.data.plan && cur.data.plan.grid ? cur.data.plan.grid.zones : null;
    const known = new Set<string>((Array.isArray(zs) ? zs : []).filter((z: any) => z && typeof z.id === "string").map((z: any) => z.id));
    if (c.items.some((i) => i.zone && !known.has(i.zone))) return posFail(res, "bad_zone");
  }
  const { data, error } = await sb.from(T.products).select("id, data").in("id", c.items.map((i) => i.id));
  if (error) return posFail(res, "internal");
  const byId = new Map<string, any>((data || []).map((r: any) => [String(r.id), r.data]));
  const now = new Date().toISOString();
  const rows: any[] = [];
  for (const it of c.items) {
    const p = byId.get(it.id);
    if (!p || p.archived === true) return posFail(res, "no_product");
    if (posStorageOf(p) !== sid) return posFail(res, "space");
    const next: any = { ...p, updated_at: now };
    if (it.zone !== undefined) { if (it.zone) next.zone_id = it.zone; else delete next.zone_id; }
    if (it.order !== undefined) { if (it.order) next.zone_order = it.order; else delete next.zone_order; }
    rows.push({ id: it.id, data: next, updated_at: now });
  }
  const up: any = await sb.from(T.products).upsert(rows);
  if (up && up.error) return posFail(res, "internal");
  return res.json({ ok: true, count: rows.length });
}
/** Photo d'un produit ajouté par le vendeur : image seulement, taille limitée ; même envoi que le reste du site. */
async function posUploadRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  if (!posCanAdd(me)) return posFail(res, "add_off");
  const d = req.body && req.body.dataUrl;
  if (typeof d !== "string" || d.length > 4_000_000 || !/^data:image\/(jpeg|png|webp);base64,/i.test(d)) return posFail(res, "bad_photo");
  return await upload(req, res, me);
}
/** Le vendeur DEMANDE un autre stockage ; seul le responsable accepte (posSpaceDecisionRoute). Une seule demande à la fois par vendeur. */
async function posSpaceRequestRoute(req: any, res: any, me: any) {
  if (!posCanSell(me) || posCanManage(me)) return posForbidden(res);
  const to = req.body && req.body.to;
  if (typeof to !== "string" || !/^[a-z0-9_-]{1,32}$/.test(to)) return posFail(res, "bad_space");
  if (!(await posSpaceNames()).some((s) => s.id === to)) return posFail(res, "bad_space");
  if ((await posMySpace(me)) === to) return posFail(res, "same_space");
  const row = await getUserRow(me.id);
  if (!row) return posForbidden(res);
  const at = new Date().toISOString();
  const up: any = await sb.from(T.users).upsert({ id: row.id, data: { ...row, space_request: { to, at } }, updated_at: at });
  if (up && up.error) return posFail(res, "internal");
  return res.json({ ok: true, request: { to, at } });
}
async function posSpaceDecisionRoute(req: any, res: any, me: any) {
  if (!posCanManage(me)) return posForbidden(res);
  const b = req.body;
  if (!b || typeof b.user_id !== "string" || typeof b.accept !== "boolean") return posFail(res, "bad_id");
  const row = await getUserRow(b.user_id);
  if (!row || !row.space_request || typeof row.space_request.to !== "string") return posFail(res, "no_request");
  const next: any = { ...row };
  const to = row.space_request.to;
  delete next.space_request;
  if (b.accept) {
    if (!(await posSpaceNames()).some((s) => s.id === to)) return posFail(res, "bad_space");
    next.sell_space = to;
  }
  const at = new Date().toISOString();
  const up: any = await sb.from(T.users).upsert({ id: row.id, data: next, updated_at: at });
  if (up && up.error) return posFail(res, "internal");
  return res.json({ ok: true, user_id: row.id, sell_space: next.sell_space || null });
}
/** Les noms des stockages (id → nom) : le vendeur sait ainsi sur quel stockage il vend. Seulement id et nom, rien d'autre des réglages. */
async function posSpaceNames(): Promise<{ id: string; name: string }[]> {
  try {
    const { data } = await sb.from(T.settings).select("data").eq("id", "general").maybeSingle();
    return cleanStockSpaces(data && data.data && data.data.stock_spaces) || [{ id: "main", name: "Stockage 1" }];
  } catch { return [{ id: "main", name: "Stockage 1" }]; }
}
async function posDiscountRule(): Promise<{ on: boolean; max_pct: number; up_max_pct: number | null }> {
  try {
    const { data } = await sb.from(T.settings).select("data").eq("id", "general").maybeSingle();
    const pos = cleanPosSettings(data && data.data && data.data.pos);
    return { on: pos.discounts === true, max_pct: pos.discount_free === true ? 100 : (pos.discount_max_pct || 20), up_max_pct: pos.price_up === true ? (pos.price_up_max_pct || 50) : null }; // up_max_pct : hausse maximale d'un prix en %, null = réglage éteint
  } catch { return { on: false, max_pct: 20, up_max_pct: null }; }
}
/** Instant de la dernière vente déjà écrite de ce vendeur (heure de la vente, ou d'écriture si elle a été faite en ligne). Une vente « hors ligne » ne peut pas être datée avant : sinon on ne croit pas l'horloge du téléphone. */
async function posSellerFloor(me: any): Promise<number | undefined> {
  const { data, error } = await sb.from(POS_SALES).select("data").eq("data->>by", me.id).order("updated_at", { ascending: false }).limit(5);
  if (error || !Array.isArray(data)) return undefined;
  let f = 0;
  for (const r of data) { const d: any = r && r.data; const t = d ? Date.parse(String(d.sold_at || d.created_at || "")) : NaN; if (Number.isFinite(t) && t > f) f = t; }
  return f > 0 ? f : undefined;
}
/** Écrit l'heure de la vente faite sans réseau APRÈS l'écriture atomique de la vente : deux essais, jamais bloquant (la vente est déjà écrite). Renvoie vrai si l'heure est bien écrite. */
async function posMarkOffline(sale: any, extra: Record<string, unknown>): Promise<any | null> {
  const fixed = { ...sale, ...extra };
  for (let i = 0; i < 2; i++) {
    const up: any = await sb.from(POS_SALES).update({ data: fixed }).eq("id", sale.id);
    if (!up || !up.error) return fixed;
  }
  return null;
}
/** Vente : tout est recalculé ici et dans la base (prix, total, monnaie, stock, date, numéro). Le vendeur ne reçoit que sa vente ; le responsable reçoit aussi les écritures pour sa copie locale. */
async function posSaleRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  const v = posCleanSale(req.body);
  if (!v.ok) return posFail(res, v.code);
  if (!(await posSpaceOk(me, v.lines.map((l: any) => l.product_id)))) return posFail(res, "space"); // le vendeur ne vend que dans son stockage (même si le site est contourné)
  const claimed = req.body && req.body.sold_at;
  const floor = claimed ? await posSellerFloor(me) : undefined;
  const at = posSoldAt(claimed, Date.now(), floor);
  const tooEarly = !at && claimed && floor !== undefined && !!posSoldAt(claimed, Date.now()); // l'heure serait bonne, sauf qu'elle est avant la dernière vente du vendeur
  // vente faite sans réseau (C14) : le jour et l'heure de l'appareil, SEULEMENT s'ils sont plausibles ; sinon l'heure du serveur
  const rule = await posDiscountRule();
  const { data, error } = await sb.rpc("df_make_sale", { p_sale_id: v.sale_id, p_date: at ? at.date : invTodayMada(), p_lines: v.lines, p_received: v.received, p_by: me.id, p_allow_below_zero: false, p_discount: v.discount, p_max_pct: rule.on ? rule.max_pct : null, p_max_up_pct: rule.up_max_pct });
  if (error) return posFail(res, error.message);
  if (data && !data.duplicate && data.sale && typeof data.sale.id === "string") {
    // L'heure de la vente (la base écrit l'heure de la réception) et la marque « faite sans réseau », pour que le responsable la voie. Jamais bloquant : la vente est déjà écrite.
    // Heure du téléphone refusée (trop ancienne, avant la dernière vente) : la vente garde l'heure du serveur et porte la marque `late_clock`.
    const extra = at ? { time: at.time, sold_at: at.iso, offline: true } : tooEarly ? { offline: true, late_clock: true } : null;
    if (extra) { const fixed = await posMarkOffline(data.sale, extra); if (fixed) data.sale = fixed; }
  }
  if (data && data.duplicate && !posCanManage(me) && data.sale && data.sale.by !== me.id) return res.status(409).json({ error: "Cette vente appartient à quelqu'un d'autre.", code: "bad_id" });
  const full = posCanManage(me) && !(data && data.duplicate);
  return res.json({ ok: true, duplicate: !!(data && data.duplicate), sale: data.sale, ...(full ? { moves: data.moves, cash: data.cash } : {}) });
}
/** Règle des retours et échanges du vendeur : le réglage « Retours par le vendeur », le plafond (Ar) et la durée (heures), lus à chaque fois (éteindre le réglage coupe tout de suite). */
async function posReturnRule(): Promise<{ on: boolean; max_ar: number; hours: number }> {
  try {
    const { data } = await sb.from(T.settings).select("data").eq("id", "general").maybeSingle();
    const pos = cleanPosSettings(data && data.data && data.data.pos);
    return { on: pos.seller_returns === true, max_ar: pos.seller_return_max_ar || 20000, hours: pos.seller_return_hours || 24 };
  } catch { return { on: false, max_ar: 20000, hours: 24 }; }
}
/** Retour ou annulation : le responsable sans limite ; un vendeur seulement si le réglage est allumé, sur SES ventes, avec une raison, sous le plafond et dans la durée (la base revérifie tout). Une ligne de plus dans le stock et dans l'argent, jamais de suppression. */
async function posReturnRoute(req: any, res: any, me: any) {
  const admin = posCanReturn(me);
  if (!admin && !posCanSell(me)) return res.status(403).json({ error: "Réservé au responsable.", code: "forbidden" });
  const rule = admin ? null : await posReturnRule();
  if (rule && !rule.on) return posFail(res, "seller_off");
  const v = posCleanReturn(req.body);
  if (!v.ok) return posFail(res, v.code);
  const { data, error } = await sb.rpc("df_return_sale", { p_return_id: v.return_id, p_sale_id: v.sale_id, p_kind: v.kind, p_picks: v.picks, p_date: invTodayMada(), p_by: me.id, p_reason: v.reason, p_restock: v.restock, p_only_by: rule ? me.id : null, p_max_amount: rule ? rule.max_ar : null, p_max_hours: rule ? rule.hours : null });
  if (error) return posFail(res, error.message);
  if (data && !data.duplicate) await auditLog(me, "pos_return", { type: "sales", id: v.sale_id, label: auditLabelOf({ id: data.sale && data.sale.no }) }, `${v.kind === "cancel" ? "Annulation" : "Retour"} de ${data.cash && data.cash.amount_ar} Ar${v.reason ? ` : ${v.reason}` : ""}${v.restock ? "" : " (produit abîmé)"}`);
  return res.json({ ok: true, duplicate: !!(data && data.duplicate), sale: data.sale, ...(admin ? { moves: data.moves, cash: data.cash } : { amount: data.cash && data.cash.amount_ar }) });
}
/** Échange : le retour de lignes choisies PUIS la nouvelle vente, dans la même transaction de la base (tout ou rien). Mêmes limites que le retour pour un vendeur. */
async function posExchangeRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  const admin = posCanManage(me);
  const rule = admin ? null : await posReturnRule();
  if (rule && !rule.on) return posFail(res, "seller_off");
  const v = posCleanExchange(req.body);
  if (!v.ok) return posFail(res, v.code);
  if (!(await posSpaceOk(me, v.lines.map((l: any) => l.product_id)))) return posFail(res, "space");
  const { data, error } = await sb.rpc("df_exchange_sale", { p_exchange_id: v.exchange_id, p_sale_id: v.sale_id, p_picks: v.picks, p_new_sale_id: v.new_sale_id, p_new_lines: v.lines, p_paid: v.paid, p_date: invTodayMada(), p_by: me.id, p_reason: v.reason, p_restock: v.restock, p_only_by: rule ? me.id : null, p_max_amount: rule ? rule.max_ar : null, p_max_hours: rule ? rule.hours : null, p_allow_below_zero: false });
  if (error) return posFail(res, error.message);
  if (data && !data.duplicate) await auditLog(me, "pos_exchange", { type: "sales", id: v.sale_id, label: auditLabelOf({ id: data.return_sale && data.return_sale.no }) }, `Échange : rendu ${data.refund} Ar, nouvelle vente ${data.sale && data.sale.total} Ar${v.reason ? ` : ${v.reason}` : ""}${v.restock ? "" : " (produit abîmé)"}`);
  const full = admin && !(data && data.duplicate);
  return res.json({ ok: true, duplicate: !!(data && data.duplicate), sale: data.sale, return_sale: data.return_sale, refund: data.refund, ...(full ? { moves: data.moves, cash: data.cash } : {}) });
}
/** Stock de chaque produit (id → quantité) : calculé par la base (df_stock_levels, un seul résultat). Si la fonction n'est pas encore installée, ancien calcul (lecture de tous les mouvements). Erreur de lecture = erreur, jamais un stock partiel. */
async function posStockLevels(): Promise<Map<string, number>> {
  const q = new Map<string, number>();
  const r: any = await sb.rpc("df_stock_levels");
  if (r && !r.error && r.data && typeof r.data === "object" && !Array.isArray(r.data)) {
    for (const [id, n] of Object.entries(r.data)) q.set(id, posRound2(Number(n) || 0));
    return q;
  }
  for (const m of await posAllRows(T.stock)) if (m && typeof m.product_id === "string") q.set(m.product_id, posRound2((q.get(m.product_id) || 0) + posDelta(m)));
  return q;
}
/** Produits vendables avec leur stock, sans prix d'achat ni fournisseur : ce que la Caisse montre au vendeur (le vendeur ne reçoit JAMAIS la collection « products » de la synchro). */
async function posProductsRoute(_req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  const [products, q] = await Promise.all([posAllRows(T.products), posStockLevels()]);
  const rule = await posDiscountRule(); // le vendeur apprend seulement : remise permise ou non, et le plafond en % (rien d'autre des réglages)
  const spaces = await posSpaceNames();
  const rr = await posReturnRule(); // idem pour les retours et échanges : permis ou non, plafond en Ar, durée en heures
  const mine = await posMySpace(me);
  // Les photos pèsent : un vendeur dont le stockage est fixé ne reçoit que SA photo (les autres stockages gardent leur nom, sans photo).
  const spacesOut = mine ? spaces.map((s: any) => (s.id === mine ? s : { id: s.id, name: s.name })) : spaces; // stockage du vendeur (choisi par le responsable, sinon le principal) : il ne reçoit que ses produits
  const rq = me.space_request && typeof me.space_request.to === "string" ? { to: me.space_request.to, at: String(me.space_request.at || "") } : null;
  return res.json({ my_space: mine, space_request: rq, can_add: posCanAdd(me), products: products.filter((p: any) => p && p.id && p.archived !== true && Number(p.sell_price_ar) > 0 && (!mine || posStorageOf(p) === mine)).map((p: any) => posSellerProduct(p, q.get(String(p.id)) || 0)), discount: { on: rule.on, max_pct: rule.max_pct, ...(rule.up_max_pct ? { up_max_pct: rule.up_max_pct } : {}) }, spaces: spacesOut, returns: { on: rr.on, max_ar: rr.max_ar, hours: rr.hours } });
}
/** Ventes d'un jour : le vendeur voit les siennes, aujourd'hui seulement ; le responsable voit tout, le jour de son choix. */
async function posSalesRoute(req: any, res: any, me: any) {
  const sc = posSalesScope(me, req.query && req.query.date, invTodayMada());
  if (!sc) return posForbidden(res);
  let q = sb.from(POS_SALES).select("data").eq("data->>date", sc.date);
  if (sc.onlyMine) q = q.eq("data->>by", me.id);
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(500);
  if (error) return res.status(500).json({ error: "Les ventes n'ont pas pu être lues." });
  return res.json({ date: sc.date, sales: (data || []).map((r: any) => r.data) });
}


// ===== BEGIN STOCKPLAN (plan de zones du vendeur : routes pos-plan et pos-plan-save ; ce bloc est contrôlé par scripts/check-stock-plan-server.ts) =====
// Le plan = une grille de zones (`grid`) : des noms, des couleurs, des places. JAMAIS un produit, un prix, un stock ni un montant (la zone d'un produit est écrite sur le produit : `zone_id`). Table df_stock_plans et fonctions SQL : supabase/migrations/20261207_create_df_stock_plans.sql.
// L'ancien plan « étages, cubes, boîtes » n'existe plus : `floors` est toujours vide (la base exige encore la clé, un tableau). Le serveur ne croit RIEN du navigateur : il nettoie la grille avant de l'écrire.
// df_stock_plans n'est JAMAIS dans T : ni la synchro ni state ne la lisent ni ne l'écrivent ; seulement ces deux routes et les fonctions SQL.
const PLAN_MAX_CHARS = 300000;
const planFin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
/** Les étages de l'ancien plan ne sont plus gardés : toujours un tableau vide. */
function planClean(_raw: unknown): { floors: any[] } { return { floors: [] }; }

// ----- Plan de zones (phase 1) : `gridClean` est la COPIE de `cleanGrid` de src/utils/zonePlan.ts (comparées au hasard par check:stock-plan-server). Le plan garde `floors` (ancien plan, retiré en phase 5) et `grid` (les zones). -----
const GRID_HOME = "home", GRID_HOME_NAME = "Accueil", GRID_MAX_SIDE = 6, GRID_MAX_ZONES = 36, GRID_MAX_NAME = 24;
const GRID_COLORS = ["#F4D35E", "#C8B6FF", "#FF8FA3", "#8ECAE6", "#FFB86B", "#B7E4C7", "#1B2A49", "#6D2E46"];
const gridSide = (n: unknown, fallback: number): number => (planFin(n) ? Math.min(Math.max(Math.round(n), 1), GRID_MAX_SIDE) : fallback);
const gridText = (s: unknown): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, GRID_MAX_NAME) : "");
const gridOrderOk = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 9999;
const gridIdOk = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(s);
function gridClean(raw: unknown): { cols: number; rows: number; slots: (string | null)[]; zones: any[] } {
  const r: any = raw && typeof raw === "object" ? raw : {};
  let cols = gridSide(r.cols, 1), rows = gridSide(r.rows, 1);
  const known = new Map<string, any>();
  for (const z of Array.isArray(r.zones) ? r.zones : []) {
    if (!z || typeof z !== "object" || !gridIdOk(z.id) || known.has(z.id) || known.size >= GRID_MAX_ZONES) continue;
    const order = gridOrderOk(z.order) ? z.order : 0;
    known.set(z.id, { id: z.id, name: gridText(z.name) || (z.id === GRID_HOME ? GRID_HOME_NAME : "Zone"), color: typeof z.color === "string" && GRID_COLORS.includes(z.color) ? z.color : GRID_COLORS[0], status: z.status === "blocked" && z.id !== GRID_HOME ? "blocked" : "active", ...(order ? { order } : {}) });
  }
  let slots: (string | null)[] = [];
  const rawSlots: unknown[] = Array.isArray(r.slots) ? r.slots : [];
  const used = new Set<string>();
  for (let i = 0; i < cols * rows; i++) {
    const id = rawSlots[i];
    if (typeof id === "string" && known.has(id) && !used.has(id)) { used.add(id); slots.push(id); } else slots.push(null);
  }
  if (!used.has(GRID_HOME)) {
    const free = slots.indexOf(null);
    if (free >= 0) slots[free] = GRID_HOME;
    else if (rows < GRID_MAX_SIDE) { slots = [...slots, GRID_HOME, ...Array(cols - 1).fill(null)]; rows += 1; }
    else if (cols < GRID_MAX_SIDE) { const out: (string | null)[] = []; for (let y = 0; y < rows; y++) { out.push(...slots.slice(y * cols, (y + 1) * cols), y === 0 ? GRID_HOME : null); } slots = out; cols += 1; }
    else slots[slots.length - 1] = GRID_HOME;
    if (!known.has(GRID_HOME)) known.set(GRID_HOME, { id: GRID_HOME, name: GRID_HOME_NAME, color: GRID_COLORS[0], status: "active" });
    used.clear(); slots = slots.map(id => (id !== null && !used.has(id) ? (used.add(id), id) : null));
  }
  const zones: any[] = [];
  for (const id of slots) if (id !== null) zones.push(known.get(id));
  return { cols, rows, slots, zones };
}
/** Plan complet nettoyé : les étages (ancien plan) + la grille de zones SI le plan en a une (sinon aucune clé `grid`). */
function planCleanFull(raw: unknown): { floors: any[]; grid?: any } {
  const base: any = planClean(raw);
  const g = raw && typeof raw === "object" ? (raw as any).grid : undefined;
  return g && typeof g === "object" ? { ...base, grid: gridClean(g) } : base;
}
const planVersion = (v: unknown): number => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000_000 ? (v as number) : 0);
const PLAN_ERRORS: Record<string, [number, string]> = {
  bad_storage: [400, "Demande invalide."], bad_version: [400, "Demande invalide."], bad_plan: [400, "Plan invalide."],
  plan_too_big: [422, "Le plan est trop grand."], too_many_floors: [422, "Trop d'étages (12 au plus)."], too_many_cubes: [422, "Trop de cubes dans un étage (60 au plus)."],
  storage_unknown: [404, "Stockage inconnu."],
};
/** Traduit le texte d'une erreur de la base (« bad_plan », « plan_too_big »…) en réponse claire. Une erreur inconnue ne montre jamais le texte technique. */
function planErrorOf(message: string): { status: number; error: string; code: string } {
  const m = String(message || "").trim();
  const e = Object.prototype.hasOwnProperty.call(PLAN_ERRORS, m) ? PLAN_ERRORS[m] : null;
  return e ? { status: e[0], error: e[1], code: m } : { status: 500, error: "Le plan n'a pas pu être lu ou enregistré. Rien n'a été changé.", code: "error" };
}
const planFail = (res: any, message: string) => { const e = planErrorOf(message); return res.status(e.status).json({ error: e.error, code: e.code }); };
/** Un plan ne s'écrit que pour un stockage qui existe : « main », ou un stockage où il y a au moins un produit (un vendeur ne crée pas de lignes au hasard). */
async function planStorageKnown(id: string): Promise<boolean> {
  if (id === "main") return true;
  const { data, error } = await sb.from(T.products).select("id").eq("data->>storage_id", id).limit(1);
  return !error && Array.isArray(data) && data.length > 0;
}
/** Lire le plan d'un stockage : tous ceux qui peuvent vendre (vendeur, responsable, opérateur autorisé). */
async function posPlanRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  const id = req.query && req.query.storage;
  if (!posIdOk(id)) return planFail(res, "bad_storage");
  const { data, error } = await sb.rpc("df_get_stock_plan", { p_storage_id: id });
  if (error) return planFail(res, error.message);
  return res.json({ plan: planCleanFull(data && data.plan), version: planVersion(data && data.version) });
}
/** Enregistrer le plan : le navigateur dit « je pars de la version N ». Version périmée = RIEN n'est écrit, on renvoie le plan actuel avec `conflict: true`. Un plan qui n'a pas la forme d'un plan est REFUSÉ (jamais nettoyé en plan vide : il effacerait tout). */
async function posPlanSaveRoute(req: any, res: any, me: any) {
  if (!posCanSell(me)) return posForbidden(res);
  const b = req.body;
  if (!b || typeof b !== "object" || !posIdOk(b.storage_id)) return planFail(res, "bad_storage");
  if (typeof b.base_version !== "number" || !Number.isInteger(b.base_version) || b.base_version < 0 || b.base_version > 1_000_000_000) return planFail(res, "bad_version");
  if (!b.plan || typeof b.plan !== "object" || !Array.isArray(b.plan.floors)) return planFail(res, "bad_plan");
  let size = 0; try { size = JSON.stringify(b.plan).length; } catch { return planFail(res, "bad_plan"); }
  if (size > PLAN_MAX_CHARS) return planFail(res, "plan_too_big");
  if (!(await planStorageKnown(b.storage_id))) return planFail(res, "storage_unknown");
  let toSave: any = planCleanFull(b.plan);
  if (toSave.grid === undefined) { // un envoi sans grille (ancien écran) ne l'efface JAMAIS : on garde celle qui est déjà enregistrée
    const cur: any = await sb.rpc("df_get_stock_plan", { p_storage_id: b.storage_id });
    const g = cur && !cur.error && cur.data && cur.data.plan ? cur.data.plan.grid : undefined;
    if (g && typeof g === "object") toSave = { ...toSave, grid: gridClean(g) };
  }
  const { data, error } = await sb.rpc("df_save_stock_plan", { p_storage_id: b.storage_id, p_plan: toSave, p_base_version: b.base_version, p_by: me.id });
  if (error) return planFail(res, error.message);
  return res.json({ ok: true, conflict: !!(data && data.conflict), version: planVersion(data && data.version), plan: planCleanFull(data && data.plan) });
}
// ===== END STOCKPLAN =====

// ===== BEGIN SWITCH (changement de compte par un admin : copie exacte de src/utils/switchAccount.ts ; contrôlée par scripts/check-switch-account.ts) =====
const SWITCH_TTL_MS = 12 * 3600 * 1000; // un compte emprunté se ferme tout seul au bout de 12 h
function switchRefusal(target: any, me: any): { status: number; code: string; error: string } | null {
  if (!me || me.role !== "admin") return { status: 403, code: "forbidden", error: "Réservé à l'administrateur." };
  if (!target || typeof target.id !== "string") return { status: 404, code: "not_found", error: "Compte introuvable." };
  if (target.id === me.id) return { status: 400, code: "same", error: "C'est déjà ton compte." };
  if (target.role === "superadmin") return { status: 403, code: "forbidden", error: "Compte introuvable." };
  if (target.role === "admin") return { status: 403, code: "admin", error: "Pas de passage sur le compte d'un autre administrateur." };
  if (target.status === "blocked") return { status: 403, code: "blocked", error: "Ce compte est bloqué." };
  if (target.entry_only === true) return { status: 403, code: "entry_only", error: "Ce compte est suivi par saisie : il ne se connecte pas." };
  return null;
}
// ===== END SWITCH =====

// ---------- Changer de compte (admin) : un clic, sans se déconnecter ni taper de mot de passe ----------
async function switchAccountRoute(req: any, res: any, me: any) {
  if (impBy.has(me)) return res.status(403).json({ error: "Reviens d'abord à ton compte administrateur.", code: "nested" }); // jamais de passage de compte en compte
  const id = typeof req.body?.user_id === "string" ? req.body.user_id.slice(0, 80) : "";
  const target = id ? await getUserRow(id) : null;
  const no = switchRefusal(target, me);
  if (no) return res.status(no.status).json({ error: no.error, code: no.code });
  if (!SECRET) return res.status(500).json({ error: "Serveur mal configuré (SESSION_SECRET manquant)." });
  const token = sign({ uid: target.id, by: me.id, exp: Date.now() + SWITCH_TTL_MS });
  await auditLog(me, "account_switch", { type: "user", id: target.id, label: target.name || target.username }, `Passage sur le compte (${target.role})`);
  return res.json({ token, user: target, by: me.id, expires_ms: SWITCH_TTL_MS });
}

// ---------- Journal d'audit : écriture (jamais bloquante) et lecture (admin) ----------
const AUDIT = "df_audit";
async function auditLog(me: any, action: string, target: { type?: string; id?: string; label?: string } | undefined, detail?: unknown) {
  try {
    const e = buildAuditEntry(me, action, target, detail, new Date().toISOString(), Math.random().toString(36).slice(2, 8));
    if (!e) return;
    const { error } = await sb.from(AUDIT).insert({ id: e.id, data: e, updated_at: e.at });
    if (error) console.error("audit error:", error.message);
  } catch (err) { console.error("audit error:", err); }
}
async function auditList(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const limit = Math.min(1000, Math.max(1, Math.trunc(Number(req.query?.limit)) || 300));
  const { data, error } = await sb.from(AUDIT).select("data").order("id", { ascending: false }).limit(limit);
  if (error) return res.status(500).json({ error: "Le journal n'est pas disponible (table df_audit absente ?)." });
  return res.json({ rows: (data || []).map((r: any) => r.data) });
}

// ---------- Décision sur une session par le Chef d'équipe (M7.1 d) : le calcul de la paie et du prix client se fait ICI, jamais dans son navigateur ----------
async function postDecide(req: any, res: any, me: any) {
  if (me.role !== 'admin' && me.role !== 'team_lead') return res.status(403).json({ error: "Réservé au responsable et au chef d'équipe." });
  const b = req.body || {};
  const id = String(b.id || '');
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return res.status(400).json({ error: 'Mission introuvable.' });
  const { data: prow } = await sb.from(T.posts).select('data').eq('id', id).maybeSingle();
  if (!prow) return res.status(404).json({ error: 'Mission introuvable.' });
  const post = prow.data;
  const owner = await getUserRow(String(post.employee_id || ''));
  if (!canDecidePost(me, owner)) return res.status(403).json({ error: "Cette mission n'est pas dans ton équipe." });
  if (weSelfEntered(me, post)) return res.status(403).json({ error: 'Tu ne peux pas valider ta propre saisie.' }); // M26.5a : personne ne valide sa propre saisie
  const approve = b.approve === true;
  const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  const teamLimit = cleanTeamLeadLimit(st?.data?.team_lead_limit_ar); // plafond du Chef d'équipe (M15.6) : 0 = aucun
  let cRow: any = null;
  if ((approve && post.status === 'pending_end') || (me.role === 'team_lead' && teamLimit > 0)) {
    const { data: c1 } = await sb.from(T.contracts).select('id, data').eq('data->>post_number', String(post.post_number)).limit(1);
    cRow = (c1 || [])[0] || null;
    if (!cRow && post.client_name) {
      const { data: c2 } = await sb.from(T.contracts).select('id, data').eq('data->>client_name', String(post.client_name)).limit(1);
      cRow = (c2 || [])[0] || null;
    }
  }
  // Au-dessus du plafond, la décision revient au responsable (début, fin et refus). Le montant n'est jamais dit au Chef d'équipe.
  if (decisionNeedsAdmin(me.role, decisionClientPrice(cRow ? cRow.data : undefined, st?.data || {}), teamLimit)) return res.status(403).json({ error: 'Cette mission est au-dessus du plafond : la décision revient au responsable.' });
  const now = new Date().toISOString();
  const plan = planPostDecision(post, cRow ? cRow.data : undefined, st?.data || {}, owner, approve, b.reason, now);
  if (!plan.ok) {
    const msg: Record<string, string> = { missing: 'Mission introuvable.', not_pending: "Cette mission n'est plus en attente.", reason: 'Un motif de refus est obligatoire.' };
    return res.status(plan.error === 'reason' ? 400 : 409).json({ error: msg[plan.error] || 'Décision impossible.' });
  }
  if (approve) { const note = String(b.note ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300); if (note) plan.post = { ...plan.post, admin_notes: note }; } // mot facultatif du responsable pour l'opérateur
  await sb.from(T.posts).upsert({ id, data: plan.post, updated_at: now });
  if (plan.contract && cRow) await sb.from(T.contracts).upsert({ id: cRow.id, data: plan.contract, updated_at: now });
  if (plan.employee) await sb.from(T.users).upsert({ id: plan.employee.id, data: plan.employee, updated_at: now });
  const k = pushKindFor(post.status, plan.post.status);
  if (k && post.employee_id) await pushTo([String(post.employee_id)], pushText(k, { post_number: post.post_number, title: post.client_name, reason: plan.post.rejection_reason }), `${k}:${id}`.slice(0, 60), { go: 'active-post' }, 'missions');
  await auditLog(me, 'mission_decision', { type: 'posts', id, label: `${auditLabelOf(owner)} · ${post.client_name || post.post_number || id}` }, plan.kind === 'refused' ? `Refusée : ${plan.post.rejection_reason}` : plan.kind === 'start_ok' ? 'Début validé' : 'Mission validée');
  return res.json({ ok: true, kind: plan.kind });
}

// ---------- Feuille du jour (module 26, M26.5a) : le responsable ou le Chef d'équipe saisit présence, heures, quantité et refus ; TOUT se vérifie ici ----------
async function workEntryRoute(req: any, res: any, me: any) {
  if (me.role !== 'admin' && me.role !== 'team_lead' && !isOperator(me.role)) return res.status(403).json({ error: "Réservé au responsable et au chef d'équipe." }); // l'employé : seulement si l'entreprise l'a permis (le plan le refuse sinon)
  const b = req.body || {};
  const now = new Date();
  const today = new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10); // jour de Madagascar (UTC+3)
  if (!weDateOk(b.date, today)) return res.status(400).json({ error: "Date impossible : aujourd'hui ou les 31 derniers jours." });
  // Période de paie clôturée (ou payée) : plus de saisie sur ce jour, sinon une paie s'ajouterait après la clôture. Pour corriger : rouvrir la période (Paie).
  const { data: closedPeriods } = await sb.from(PAYROLL).select('data').eq('data->>kind', 'period');
  if (dayInClosedPeriod(closedPeriods || [], String(b.date))) return res.status(409).json({ error: 'La période de paie de ce jour est clôturée : impossible de saisir ce jour-là. Choisis une date plus récente, ou rouvre la période dans Paie.' });
  const { data: urows } = await sb.from(T.users).select('id, data');
  const users = (urows || []).map((r: any) => r.data).filter((u: any) => u && typeof u.id === 'string');
  const { data: prows } = await sb.from(T.posts).select('id, data').like('id', `we-${b.date}-%`);
  const existing = (prows || []).map((r: any) => r.data).filter(Boolean);
  const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  const plan = planWorkEntries(me, users, existing, b, st?.data || {}, now.toISOString(), today);
  if (!plan.ok) {
    const msg: Record<string, string> = { role: "Tu ne peux pas envoyer ta journée : l'entreprise ne l'a pas permis.", bad: 'Feuille illisible.', date: "Date impossible : aujourd'hui ou les 31 derniers jours.", empty: 'La feuille est vide.', too_many: 'Trop de lignes (100 au plus).' };
    return res.status(plan.error === 'role' ? 403 : 400).json({ error: msg[plan.error] || 'Feuille refusée.' });
  }
  const at = now.toISOString();
  for (const post of plan.saved) await sb.from(T.posts).upsert({ id: post.id, data: post, updated_at: at });
  for (const u of plan.users) await sb.from(T.users).upsert({ id: u.id, data: u, updated_at: at });
  if (plan.saved.length > 0) await auditLog(me, 'work_entry', { type: 'posts', id: `we-${b.date}`, label: `Feuille du ${b.date}` }, `${plan.saved.length} ligne(s) enregistrée(s), ${plan.failed.length} refusée(s)${plan.validated ? ' · validées' : ' · en attente du responsable'}`);
  return res.json({ ok: true, saved: plan.saved.length, failed: plan.failed, validated: plan.validated });
}

async function workCancelRoute(req: any, res: any, me: any) {
  if (me.role !== 'admin' && me.role !== 'team_lead') return res.status(403).json({ error: 'Réservé au responsable et au chef d\'équipe.' });
  const id = String((req.body || {}).id || '');
  if (!id.startsWith('we-')) return res.status(400).json({ error: 'Ligne illisible.' });
  const { data: prow } = await sb.from(T.posts).select('id, data').eq('id', id).maybeSingle();
  const post = prow?.data;
  if (!post) return res.status(404).json({ error: 'Ligne introuvable (déjà annulée ?).' });
  const { data: urow } = await sb.from(T.users).select('id, data').eq('id', post.employee_id).maybeSingle();
  const { data: prs } = await sb.from(PAYROLL).select('data').eq('data->>kind', 'period');
  const closed = dayInClosedPeriod(prs || [], String(post.date)); // clôturée OU payée
  const plan = planWorkCancel(me, post, urow?.data || null, closed);
  if (!plan.ok) {
    const msg: Record<string, string> = { role: 'Le chef d\'équipe ne peut annuler que sa propre ligne encore en attente.', notline: "Ce n'est pas une ligne de la feuille du jour.", closed: 'La période de paie de ce jour est clôturée : impossible de l\'annuler.' };
    return res.status(plan.error === 'role' ? 403 : plan.error === 'closed' ? 409 : 400).json({ error: msg[plan.error] || 'Annulation refusée.' });
  }
  await sb.from(T.posts).delete().eq('id', plan.id);
  if (plan.user) await sb.from(T.users).upsert({ id: plan.user.id, data: plan.user, updated_at: new Date().toISOString() });
  await auditLog(me, 'work_cancel', { type: 'posts', id: post.id, label: `Ligne du ${post.date}` }, `Ligne annulée : ${String(post.employee_name || '').slice(0, 60)} · ${String(post.work_type).slice(0, 40)}`);
  return res.json({ ok: true });
}

// ---------- comptes ----------
async function createUser(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { user, password } = req.body || {};
  if (user && user.entry_only === true) {
    // M26.7 : employé suivi par saisie seulement : AUCUN mot de passe, AUCUN compte de connexion
    const e = entryOnlyRecord(user, Date.now());
    if (!e.ok) return res.status(400).json({ error: 'Nom complet manquant.' });
    await sb.from(T.users).upsert({ id: e.rec.id, data: e.rec, updated_at: new Date().toISOString() });
    await auditLog(me, 'user_create', { type: 'users', id: e.rec.id, label: e.rec.name }, 'Suivi par saisie seulement (sans compte)');
    return res.json({ user: e.rec });
  }
  const uname = String(user?.username || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(uname)) return res.status(400).json({ error: 'Pseudo invalide (3 à 30 lettres/chiffres).' });
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'Mot de passe : 6 caractères minimum.' });
  const { data: dup } = await sb.from('df_credentials').select('user_id').eq('username', uname).maybeSingle();
  if (dup) return res.status(409).json({ error: 'Ce pseudo existe déjà.' });

  const newRole = user?.role === undefined ? 'employee' : (isCreatableRole(user.role) ? String(user.role) : '');
  if (!newRole) return res.status(400).json({ error: 'Rôle inconnu.' });
  const id = `user-emp-${Date.now()}`;
  const rec = {
    ...user, id, username: uname, role: newRole, status: 'active', is_online: false, entry_only: undefined,
    team: cleanTeam(user?.team),
    total_score_boosted: 0, total_earnings_ar: 0, pending_advance_ar: 0,
  };
  await sb.from(T.users).upsert({ id, data: rec, updated_at: new Date().toISOString() });
  await sb.from('df_credentials').insert({ user_id: id, username: uname, password_hash: hashPw(password) });
  await auditLog(me, 'user_create', { type: 'users', id, label: rec.name || uname }, `Pseudo : ${uname}`);
  return res.json({ user: rec });
}

// T3 : donner un vrai compte (identifiant + mot de passe) à un employé « suivi par saisie seulement ». Le drapeau entry_only est retiré ; son historique (lignes, paie) reste.
async function giveAccount(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé au responsable.' });
  const { userId, username, password } = req.body || {};
  const target = await getUserRow(String(userId || ''));
  if (!target || !isEntryOnly(target)) return res.status(400).json({ error: "Cet employé n'est pas suivi par saisie seulement." });
  const uname = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(uname)) return res.status(400).json({ error: 'Pseudo invalide (3 à 30 lettres/chiffres).' });
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'Mot de passe : 6 caractères minimum.' });
  const { data: dup } = await sb.from('df_credentials').select('user_id').eq('username', uname).maybeSingle();
  if (dup) return res.status(409).json({ error: 'Ce pseudo existe déjà.' });
  const rec: any = { ...target, username: uname }; delete rec.entry_only;
  await sb.from('df_credentials').insert({ user_id: target.id, username: uname, password_hash: hashPw(password) });
  await sb.from(T.users).upsert({ id: target.id, data: rec, updated_at: new Date().toISOString() });
  await auditLog(me, 'user_create', { type: 'users', id: target.id, label: auditLabelOf(rec) }, `Compte donné (pseudo : ${uname}) à un employé suivi par saisie`);
  return res.json({ user: rec });
}

async function setPassword(req: any, res: any, me: any) {
  const { userId, password, currentPassword } = req.body || {};
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'Mot de passe : 6 caractères minimum.' });
  const target = me.role === 'admin' && userId ? userId : me.id;
  if (target === SUPER_ID && me.id !== SUPER_ID) return res.status(403).json({ error: 'Compte introuvable.' });
  if (isEntryOnly(await getUserRow(target))) return res.status(400).json({ error: 'Cet employé est suivi par saisie : pas de mot de passe.' });
  if (me.role !== 'admin') {
    const { data: c } = await sb.from('df_credentials').select('password_hash').eq('user_id', me.id).maybeSingle();
    if (!c || !checkPw(String(currentPassword || ''), c.password_hash)) return res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
  }
  await sb.from('df_credentials').update({ password_hash: hashPw(password), updated_at: new Date().toISOString() }).eq('user_id', target);
  if (target === me.id && me.must_change) { const { must_change: _m, ...rest } = me; await sb.from(T.users).upsert({ id: me.id, data: rest, updated_at: new Date().toISOString() }); } // mot de passe provisoire remplacé
  await auditLog(me, 'user_password', { type: 'users', id: target, label: auditLabelOf(await getUserRow(target)) }, target === me.id ? 'Son propre mot de passe' : 'Changé par l\'admin');
  return res.json({ ok: true });
}

async function logout(_req: any, res: any, me: any) {
  if (impBy.has(me)) return res.json({ ok: true }); // compte emprunté : la personne n'est pas déconnectée (ni son départ noté) parce qu'un admin le quitte
  me.is_online = false;
  await sb.from(T.users).upsert({ id: me.id, data: me, updated_at: new Date().toISOString() });
  await sb.from(PRESENCE).update({ last_seen: new Date(0).toISOString(), waiting_since: null }).eq('user_id', me.id);
  await closeAttendanceSession(me);
  return res.json({ ok: true });
}


const isBucketUrl = (u: unknown) =>
  typeof u === 'string' && (u.startsWith(`${SB_URL}/storage/v1/object/public/${BUCKET}/`) || u.startsWith(CLD_PREFIX));

// ---------- modification de profil (validée par l'admin) ----------
// Description facultative jointe à une demande (300 caractères max)
const noteOf = (body: any): string => String(body?.note || '').trim().slice(0, 300);

async function profileRequest(req: any, res: any, me: any) {
  if (me.role === 'admin') return res.status(403).json({ error: 'Réservé aux opérateurs.' });
  const { name, username, phone, avatar_url } = req.body || {};
  const nm = String(name || '').trim();
  const un = String(username || '').trim().toLowerCase();
  const ph = String(phone || '').trim();
  if (nm.length < 2 || nm.length > 60) return res.status(400).json({ error: 'Nom : 2 à 60 caractères.' });
  if (!/^[a-z0-9_.-]{3,30}$/.test(un)) return res.status(400).json({ error: 'Pseudo invalide (3 à 30 lettres/chiffres).' });
  if (ph.length > 30) return res.status(400).json({ error: 'Téléphone trop long.' });
  if (avatar_url && !isBucketUrl(avatar_url)) return res.status(400).json({ error: 'Photo invalide.' });
  const newAvatar = avatar_url || me.avatar_url || '';
  if (nm === me.name && un === me.username && ph === (me.phone || '') && newAvatar === (me.avatar_url || '')) {
    return res.status(400).json({ error: 'Aucun changement.' });
  }
  if (un !== me.username) {
    const { data: dup } = await sb.from('df_credentials').select('user_id').eq('username', un).maybeSingle();
    if (dup && dup.user_id !== me.id) return res.status(409).json({ error: 'Ce pseudo existe déjà.' });
    const { data: pend } = await sb.from(PROFILE_REQ).select('id').eq('data->>username', un).eq('data->>status', 'pending').neq('id', `pr-${me.id}`).limit(1);
    if (pend && pend.length) return res.status(409).json({ error: 'Ce pseudo existe déjà.' });
  }
  const id = `pr-${me.id}`;
  await sb.from(PROFILE_REQ).upsert({
    id,
    data: {
      id, user_id: me.id, status: 'pending', created_at: new Date().toISOString(),
      old: { name: me.name, username: me.username, phone: me.phone || '', avatar_url: me.avatar_url || '' },
      name: nm, username: un, phone: ph, avatar_url: newAvatar, note: noteOf(req.body),
    },
    updated_at: new Date().toISOString(),
  });
  await later(pushAdmins('validations', notifyText('profile', { name: me.name }), `profile:${id}`.slice(0, 60), { go: 'validations', filter: 'profiles', nav: `val-prf-${id}` }));
  return res.json({ ok: true });
}

async function profileDecision(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { id, approve } = req.body || {};
  if (typeof id !== 'string') return res.status(400).json({ error: 'Demande invalide.' });
  if (approve !== true && reasonOf(req.body).length < 3) return res.status(400).json({ error: REASON_ERR });
  const { data: row } = await sb.from(PROFILE_REQ).select('data').eq('id', id).maybeSingle();
  if (!row || row.data.status !== 'pending') return res.status(404).json({ error: 'Demande introuvable.' });
  const r = row.data;
  if (approve === true) {
    const user = await getUserRow(r.user_id);
    if (!user) { await sb.from(PROFILE_REQ).delete().eq('id', id); return res.status(404).json({ error: 'Compte introuvable.' }); }
    if (r.username !== user.username) {
      const { data: dup } = await sb.from('df_credentials').select('user_id').eq('username', r.username).maybeSingle();
      if (dup && dup.user_id !== user.id) return res.status(409).json({ error: 'Ce pseudo est déjà pris par un autre compte.' });
      await sb.from('df_credentials').update({ username: r.username, updated_at: new Date().toISOString() }).eq('user_id', user.id);
    }
    const nameChanged = r.name !== user.name;
    const next = { ...user, name: r.name, username: r.username, phone: r.phone, avatar_url: r.avatar_url };
    await sb.from(T.users).upsert({ id: user.id, data: next, updated_at: new Date().toISOString() });
    if (nameChanged) await sb.rpc('df_rename_employee', { uid: user.id, new_name: r.name });
  }
  if (approve === true) await sb.from(PROFILE_REQ).delete().eq('id', id);
  else {
    const now = new Date().toISOString();
    await sb.from(PROFILE_REQ).upsert({ id, data: { ...r, status: 'rejected', reason: reasonOf(req.body), decided_at: now }, updated_at: now });
  }
  await auditLog(me, 'profile_decision', { type: 'users', id: String(r.user_id || ''), label: auditLabelOf(r) }, approve === true ? 'Acceptée' : `Refusée : ${reasonOf(req.body)}`);
  return res.json({ ok: true });
}

// ---------- mot de passe oublié ----------
async function forgot(req: any, res: any) {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim()) {
    return res.status(400).json({ error: 'Pseudo et nouveau mot de passe requis.' });
  }
  if (password.length < 6 || password.length > 100) return res.status(400).json({ error: 'Mot de passe : 6 caractères minimum.' });
  const uname = username.trim().toLowerCase();
  await sleep(400);
  const { data: cred } = await sb.from('df_credentials').select('user_id').eq('username', uname).maybeSingle();
  const user = cred ? await getUserRow(cred.user_id) : null;
  if (user && user.role === 'employee' && user.status !== 'blocked') {
    const id = `reset-${user.id}`;
    const { data: ex } = await sb.from(RESETS).select('data').eq('id', id).maybeSingle();
    if (!ex || ex.data.status !== 'pending') {
      await sb.from(RESETS).upsert({
        id,
        data: {
          id, user_id: user.id, username: uname, name: user.name, phone: user.phone || '',
          password_hash: hashPw(password), status: 'pending', created_at: new Date().toISOString(), note: noteOf(req.body),
        },
        updated_at: new Date().toISOString(),
      });
      await later(pushAdmins('validations', notifyText('reset', { name: user.name }), `reset:${id}`.slice(0, 60), { go: 'validations', filter: 'resets', nav: `val-rst-${id}` }));
    }
  }
  // Même réponse dans tous les cas : on ne révèle pas quels pseudos existent
  return res.json({ ok: true });
}

async function resetDecision(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { id, approve } = req.body || {};
  if (typeof id !== 'string') return res.status(400).json({ error: 'Demande invalide.' });
  if (approve !== true && reasonOf(req.body).length < 3) return res.status(400).json({ error: REASON_ERR });
  const { data: row } = await sb.from(RESETS).select('data').eq('id', id).maybeSingle();
  if (!row || row.data.status !== 'pending') return res.status(404).json({ error: 'Demande introuvable.' });
  if (approve === true) {
    await sb.from('df_credentials').update({ password_hash: row.data.password_hash, updated_at: new Date().toISOString() }).eq('user_id', row.data.user_id);
  }
  if (approve === true) await sb.from(RESETS).delete().eq('id', id);
  else {
    const now = new Date().toISOString();
    await sb.from(RESETS).upsert({ id, data: { ...row.data, status: 'rejected', reason: reasonOf(req.body), decided_at: now }, updated_at: now });
  }
  await auditLog(me, 'reset_decision', { type: 'users', id: String(row.data.user_id || ''), label: auditLabelOf(row.data) }, approve === true ? 'Acceptée' : `Refusée : ${reasonOf(req.body)}`);
  return res.json({ ok: true });
}

// ---------- inscription : ce qu'il faut savoir AVANT la connexion (lecture seule, rien de personnel) ----------
// Le formulaire d'inscription s'affiche avant la connexion : il demande seulement le mode des horaires (Réglages) pour savoir s'il doit proposer Jour / Nuit.
async function signupInfo(res: any) {
  const st = await getSettings();
  return res.json({ shift_mode: cleanShiftMode(st.shift_mode) });
}

// ---------- inscription (validation par l'admin) ----------
async function signup(req: any, res: any) {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const uname = String(b.username || '').trim().toLowerCase();
  const password = String(b.password || '');
  const phone = String(b.phone || '').trim();
  const shift = b.shift === 'night' ? 'night' : 'day';
  if (name.length < 2 || name.length > 60) return res.status(400).json({ error: 'Nom complet invalide (2 à 60 caractères).' });
  if (!/^[a-z0-9_.-]{3,30}$/.test(uname)) return res.status(400).json({ error: 'Pseudo invalide (3 à 30 lettres ou chiffres, sans espace).' });
  if (password.length < 6 || password.length > 100) return res.status(400).json({ error: 'Mot de passe : 6 caractères minimum.' });
  const digits = phone.replace(/\D/g, '');
  if (digits.length > 3 && digits.length !== 12) return res.status(400).json({ error: 'Téléphone incomplet. Format : 261 34 12 345 67' });
  const phoneClean = digits.length === 12 ? `${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 10)} ${digits.slice(10, 12)}` : '';
  // Réglage de l'admin (Réglages > Inscriptions) : « fermées » = plus aucune nouvelle demande. Absent ou autre valeur = ouvertes.
  const { data: stSignup } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  if (stSignup?.data?.signup_open === false) return res.status(403).json({ error: "Les inscriptions sont fermées pour le moment. Contacte l'administrateur.", closed: true });
  await sleep(400);
  const { data: cred } = await sb.from('df_credentials').select('user_id').eq('username', uname).maybeSingle();
  if (cred) return res.status(409).json({ error: "Ce pseudo n'est pas disponible. Choisissez-en un autre." });
  const { data: pend } = await sb.from(SIGNUPS).select('data');
  const pending = (pend || []).map((r: any) => r.data).filter((r: any) => r.status === 'pending');
  if (pending.length >= 50) return res.status(429).json({ error: 'Trop de demandes en attente. Réessayez plus tard.' });
  // Anti-spam : limites sur les dernières 24 h (demandes en attente ou refusées)
  const dayAgo = Date.now() - 24 * 3600 * 1000;
  const recent = (pend || []).map((r: any) => r.data).filter((r: any) => Date.parse(r.created_at || '') > dayAgo);
  const ipHash = req.headers.ip ? createHash('sha256').update('df-ip:' + req.headers.ip).digest('hex').slice(0, 16) : '';
  if (recent.length >= 40) return res.status(429).json({ error: "Trop de demandes aujourd'hui. Réessayez demain." });
  if (phoneClean && recent.filter((r: any) => r.phone === phoneClean).length >= 3) return res.status(429).json({ error: 'Trop de demandes avec ce numéro. Réessayez demain.' });
  if (ipHash && recent.filter((r: any) => r.ip_hash === ipHash).length >= 8) return res.status(429).json({ error: 'Trop de demandes depuis cet appareil. Réessayez demain.' });
  if (pending.some((r: any) => r.username === uname)) return res.status(409).json({ error: "Ce pseudo n'est pas disponible. Choisissez-en un autre." });
  if (phoneClean && pending.some((r: any) => r.phone === phoneClean)) return res.status(409).json({ error: 'Une demande avec ce numéro est déjà en attente.' });
  const id = `signup-${uname}`;
  await sb.from(SIGNUPS).upsert({
    id,
    data: { id, name, username: uname, phone: phoneClean, shift, password_hash: hashPw(password), status: 'pending', created_at: new Date().toISOString(), ip_hash: ipHash, note: noteOf(req.body) },
    updated_at: new Date().toISOString(),
  });
  await later(pushAdmins('validations', notifyText('signup', { name }), `signup:${id}`.slice(0, 60), { go: 'validations', filter: 'signups', nav: `val-sig-${id}` }));
  return res.json({ ok: true });
}

async function signupDecision(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { id, approve } = req.body || {};
  if (typeof id !== 'string') return res.status(400).json({ error: 'Demande invalide.' });
  if (approve !== true && reasonOf(req.body).length < 3) return res.status(400).json({ error: REASON_ERR });
  const { data: row } = await sb.from(SIGNUPS).select('data').eq('id', id).maybeSingle();
  if (!row || row.data.status !== 'pending') return res.status(404).json({ error: 'Demande introuvable.' });
  const r = row.data;
  if (approve === true) {
    const { data: dup } = await sb.from('df_credentials').select('user_id').eq('username', r.username).maybeSingle();
    if (dup) {
      await sb.from(SIGNUPS).delete().eq('id', id);
      return res.status(409).json({ error: 'Ce pseudo existe déjà. La demande a été supprimée.' });
    }
    const uid = `user-emp-${Date.now()}`;
    const rec = {
      id: uid, name: r.name, username: r.username, phone: r.phone || '', role: 'employee', status: 'active',
      shift: r.shift === 'night' ? 'night' : 'day', is_online: false, avatar_url: '', performance_badge: 'Standard',
      total_score_boosted: 0, total_earnings_ar: 0, pending_advance_ar: 0,
      cv_data: { joinedDate: new Date().toISOString().slice(0, 10) },
    };
    await sb.from(T.users).upsert({ id: uid, data: rec, updated_at: new Date().toISOString() });
    await sb.from('df_credentials').insert({ user_id: uid, username: r.username, password_hash: r.password_hash });
  }
  if (approve === true) await sb.from(SIGNUPS).delete().eq('id', id);
  else {
    const now = new Date().toISOString();
    await sb.from(SIGNUPS).upsert({ id, data: { ...r, status: 'rejected', reason: reasonOf(req.body), decided_at: now }, updated_at: now });
  }
  await auditLog(me, 'signup_decision', { type: 'users', id, label: auditLabelOf(r) }, approve === true ? 'Acceptée' : `Refusée : ${reasonOf(req.body)}`);
  return res.json({ ok: true });
}

// ---------- paie : périodes, fiches figées, primes, retenues, paiement (table df_payroll) ----------
const PAYROLL = "df_payroll";
type AutoPen = { on: boolean; late1Min: number; late1M: number; late2Min: number; late2M: number; absentM: number };
type PayCfg = { mode: 'month' | 'half'; capPct: number; repayPct: number; methods: string[]; penalties: boolean; auto: AutoPen; price: number; dayStart: string; nightStart: string };
const num = (v: any, def: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
async function payCfg(): Promise<PayCfg> {
  const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  const d: any = st?.data || {};
  const methods = Array.isArray(d.pay_methods) ? d.pay_methods.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 10) : [];
  return {
    mode: d.pay_period === 'half' ? 'half' : 'month',
    capPct: num(d.advance_cap_pct, 0, 0, 100), // 0 = pas de plafond
    repayPct: num(d.advance_repay_pct, 100, 0, 100),
    methods: methods.length ? methods : ['MVola', 'Orange Money', 'Airtel Money', 'Espèces'],
    penalties: d.penalties_enabled === true,
    // Pénalités automatiques en score (1M de score = prix du 1M) : retards par paliers, absence non annoncée
    auto: {
      on: d.auto_pen_enabled !== false,
      late1Min: num(d.auto_pen_late1_min, 15, 1, 600), late1M: num(d.auto_pen_late1_m, 1, 0, 1000),
      late2Min: num(d.auto_pen_late2_min, 30, 1, 600), late2M: num(d.auto_pen_late2_m, 2, 0, 1000),
      absentM: num(d.auto_pen_absent_m, 5, 0, 1000),
    },
    price: num(d.price_per_million, 1000, 0, 100000000),
    dayStart: String(d.day_shift_start || '08:00'), nightStart: String(d.night_shift_start || '20:00'),
  };
}

// Pénalités automatiques d'une période : retard (palier 1 / palier 2) et absence, chacune en millions de score × prix du 1M.
// Mêmes règles que le calendrier : retard = première session du jour plus tard que le début du shift ; absence = jour passé (lundi à samedi)
// sans aucune session, depuis la première activité du booster. Les absences « annoncées » n'existent pas encore sur le site : toute absence compte.
const hmMin = (t: string) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
async function autoPenalties(info: { start: string; end: string }, cfg: PayCfg, onlyUser: string | undefined, users: Map<string, any>) {
  const out = new Map<string, any[]>();
  if (!cfg.auto.on) return out;
  const rows = await fetchAll((a, b) => {
    let q = sb.from(T.posts).select('data').gte('data->>date', info.start).lte('data->>date', info.end);
    if (onlyUser) q = q.eq('data->>employee_id', onlyUser);
    return q.order('id').range(a, b);
  });
  const WORKED = new Set(['completed', 'active', 'pending_start', 'pending_end']);
  const byUser = new Map<string, Map<string, any[]>>();
  for (const r of rows) {
    const p = r.data;
    if (!WORKED.has(p.status)) continue;
    if (!byUser.has(p.employee_id)) byUser.set(p.employee_id, new Map());
    const days = byUser.get(p.employee_id)!;
    if (!days.has(p.date)) days.set(p.date, []);
    days.get(p.date)!.push(p);
  }
  const yesterday = new Date(new Date(todayMada() + 'T00:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
  const lastAbs = info.end < yesterday ? info.end : yesterday;
  const emps = [...users.values()].filter(u => u.role === 'employee' && u.status !== 'blocked' && (!onlyUser || u.id === onlyUser));
  const first = new Map<string, string>(); // première activité (première session ou première connexion)
  for (let i = 0; i < emps.length; i += 20) {
    await Promise.all(emps.slice(i, i + 20).map(async u => {
      const [{ data: a }, { data: b }] = await Promise.all([
        sb.from(T.posts).select('d:data->>date').eq('data->>employee_id', u.id).order('data->>date', { ascending: true }).limit(1),
        sb.from(ATTENDANCE).select('day').eq('user_id', u.id).order('day', { ascending: true }).limit(1),
      ]);
      const c = [a?.[0]?.d, b?.[0]?.day].filter(Boolean).sort();
      if (c.length) first.set(u.id, c[0] as string);
    }));
  }
  const addM = (uid: string, id: string, m: number, reason: string, date: string) => {
    if (m <= 0) return;
    if (!out.has(uid)) out.set(uid, []);
    out.get(uid)!.push({ id, amount: Math.round(m * cfg.price), reason, at: date + 'T12:00:00.000Z', auto: true });
  };
  for (const u of emps) {
    const days = byUser.get(u.id) || new Map<string, any[]>();
    for (const [date, list] of days) {
      const first1 = [...list].sort((x, y) => String(x.start_time).localeCompare(String(y.start_time)))[0];
      const base = first1.shift_type === 'night' ? cfg.nightStart : cfg.dayStart;
      const diff = hmMin(first1.start_time) - hmMin(base);
      if (diff < 0 || diff >= 12 * 60) continue;
      if (diff >= cfg.auto.late2Min) addM(u.id, `auto-late-${date}`, cfg.auto.late2M, `Retard de ${diff} min le ${date} (−${cfg.auto.late2M}M de volume)`, date);
      else if (diff >= cfg.auto.late1Min) addM(u.id, `auto-late-${date}`, cfg.auto.late1M, `Retard de ${diff} min le ${date} (−${cfg.auto.late1M}M de volume)`, date);
    }
    const f = first.get(u.id);
    if (!f) continue;
    for (let d = info.start; d <= lastAbs; d = new Date(new Date(d + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10)) {
      if (d < f || days.has(d)) continue;
      if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) continue; // dimanche = repos
      addM(u.id, `auto-abs-${d}`, cfg.auto.absentM, `Absence non annoncée le ${d} (−${cfg.auto.absentM}M de volume)`, d);
    }
  }
  return out;
}
const todayMada = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
const p2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function pidInfo(pid: string) {
  const m = /^(\d{4})-(\d{2})(?:-([AB]))?$/.exec(String(pid));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const ym = `${m[1]}-${m[2]}`;
  if (m[3] === 'A') return { pid, start: `${ym}-01`, end: `${ym}-15` };
  if (m[3] === 'B') return { pid, start: `${ym}-16`, end: `${ym}-${p2(lastDay(y, mo))}` };
  return { pid, start: `${ym}-01`, end: `${ym}-${p2(lastDay(y, mo))}` };
}
const periodOfDate = (date: string, mode: 'month' | 'half') =>
  pidInfo(mode === 'half' ? `${date.slice(0, 7)}-${Number(date.slice(8, 10)) <= 15 ? 'A' : 'B'}` : date.slice(0, 7))!;
function prevPid(pid: string): string {
  const m = /^(\d{4})-(\d{2})(?:-([AB]))?$/.exec(pid)!;
  if (m[3] === 'B') return `${m[1]}-${m[2]}-A`;
  let y = Number(m[1]), mo = Number(m[2]) - 1;
  if (mo === 0) { mo = 12; y -= 1; }
  return m[3] === 'A' ? `${y}-${p2(mo)}-B` : `${y}-${p2(mo)}`;
}
async function fetchAll(build: (a: number, b: number) => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
const sumOf = (a: any[]) => a.reduce((t, x) => t + (Number(x.amount) || 0), 0);
const audit = (pid: string, action: string, me: any, detail: string) =>
  sb.from(PAYROLL).upsert({
    id: `audit-${Date.now()}-${randomBytes(3).toString('hex')}`,
    data: { kind: 'audit', pid, action, by: me.id, by_name: me.name || me.username || '', at: new Date().toISOString(), detail: String(detail).slice(0, 300) },
    updated_at: new Date().toISOString(),
  });

// Salaire fixe (T1) : copie de src/utils/fixedSalary.ts, comparée par scripts/check-fixed-salary.ts.
// ===== BEGIN FIXEDSALARY =====
function fixedSalaryAr(employee: any, settings: any, pid: unknown): number {
  if (!employee || typeof employee !== "object" || employee.role !== "employee") return 0;
  if (employee.status !== undefined && employee.status !== "active") return 0;
  const work = (settings && settings.company && settings.company.work) || {};
  const okMode = (v: unknown) => typeof v === "string" && ["mission", "day", "hour", "piece", "fixed"].includes(v);
  const mode = okMode(employee.pay_mode) ? employee.pay_mode : okMode(work.pay_default) ? work.pay_default : "mission";
  if (mode !== "fixed") return 0;
  const rate = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 && v <= 100000000 ? v : 0);
  const own = rate(employee.pay_rate_ar);
  const monthly = own > 0 ? own : rate(work.rate_fixed_ar);
  const m = /^\d{4}-(0[1-9]|1[0-2])(?:-([AB]))?$/.exec(String(pid ?? ""));
  if (!m || monthly <= 0) return 0;
  return Math.round(monthly * (m[2] ? 0.5 : 1));
}
// ===== END FIXEDSALARY =====
// Calcule les fiches d'une période (aperçu, ou base de la clôture). Les montants par session viennent de calculated_ar (figé à la validation).
async function computeSlips(info: { pid: string; start: string; end: string }, cfg: PayCfg, onlyUser?: string) {
  const posts = await fetchAll((a, b) => {
    let q = sb.from(T.posts).select('data').gte('data->>date', info.start).lte('data->>date', info.end).eq('data->>status', 'completed');
    if (onlyUser) q = q.eq('data->>employee_id', onlyUser);
    return q.order('id').range(a, b);
  });
  const bonusRows = await fetchAll((a, b) => {
    let q = sb.from(PAYROLL).select('data').eq('data->>kind', 'bonus').eq('data->>pid', info.pid);
    if (onlyUser) q = q.eq('data->>user_id', onlyUser);
    return q.order('id').range(a, b);
  });
  const advRows = await fetchAll((a, b) => {
    let q = sb.from(T.advances).select('data').eq('data->>status', 'approved').lte('data->>request_date', info.end + '~');
    if (onlyUser) q = q.eq('data->>employee_id', onlyUser);
    return q.order('id').range(a, b);
  });
  const slipRows = await fetchAll((a, b) => {
    let q = sb.from(PAYROLL).select('data').eq('data->>kind', 'slip').lt('data->>period_end', info.start);
    if (onlyUser) q = q.eq('data->>user_id', onlyUser);
    return q.order('id').range(a, b);
  });
  const { data: urows } = await sb.from(T.users).select('data');
  const users = new Map<string, any>((urows || []).map((r: any) => [r.data.id, r.data]));

  const acc = new Map<string, any>();
  const get = (uid: string) => {
    if (!acc.has(uid)) acc.set(uid, { lines: [], bonuses: [], penalties: [], approved: 0, deducted: 0 });
    return acc.get(uid);
  };
  for (const r of posts) {
    const p = r.data;
    const amount = Math.max(0, Math.round(Number(p.calculated_ar) || 0));
    const score = Math.max(0, (Number(p.final_score ?? p.current_score) || 0) - (Number(p.initial_score) || 0));
    get(p.employee_id).lines.push({ post_id: p.id, date: p.date, client: p.client_name, post_number: p.post_number ?? null, score, rate: score > 0 ? Math.round((amount / score) * 1_000_000) : 0, amount });
  }
  const stg = await getSettings();
  for (const [uid, u] of users) { // salaire fixe : une ligne par fiche (le mois entier, la moitié pour une quinzaine)
    if (onlyUser && uid !== onlyUser) continue;
    const fixed = fixedSalaryAr(u, stg, info.pid);
    if (fixed > 0) get(uid).lines.push({ post_id: `fixed-${info.pid}-${uid}`, date: info.end, client: 'Salaire fixe', post_number: null, score: 0, rate: 0, amount: fixed });
  }
  for (const r of bonusRows) {
    const b = r.data;
    const e = { id: b.id, amount: Number(b.amount) || 0, reason: b.reason, at: b.at };
    (b.type === 'penalty' ? get(b.user_id).penalties : get(b.user_id).bonuses).push(e);
  }
  for (const [uid, list] of await autoPenalties(info, cfg, onlyUser, users)) get(uid).penalties.push(...list);
  for (const r of advRows) get(r.data.employee_id).approved += Math.max(0, Math.round(Number(r.data.amount_ar) || 0));
  for (const r of slipRows) get(r.data.user_id).deducted += Math.round(Number(r.data.advance_deducted) || 0);

  const slips: any[] = [];
  for (const [uid, a] of acc) {
    const u = users.get(uid);
    if (!u || u.role === 'admin') continue;
    const gross = a.lines.reduce((t: number, l: any) => t + l.amount, 0);
    const bon = sumOf(a.bonuses), pen = sumOf(a.penalties);
    const due = Math.max(0, a.approved - a.deducted);
    if (gross === 0 && bon === 0 && pen === 0 && due === 0) continue;
    const total = gross + bon;
    const penApplied = Math.min(pen, total);
    const afterPen = total - penApplied;
    const advDeducted = Math.min(due, Math.floor((afterPen * cfg.repayPct) / 100)); // jamais plus que le dû, jamais de net négatif
    slips.push({
      id: `slip-${info.pid}-${uid}`, kind: 'slip', pid: info.pid, period_start: info.start, period_end: info.end,
      user_id: uid, name: u.name, username: u.username, phone: u.phone || '',
      lines: a.lines.sort((x: any, y: any) => String(x.date).localeCompare(String(y.date))),
      gross, bonuses: a.bonuses, penalties: a.penalties, penalty_applied: penApplied,
      advance_due_before: due, advance_deducted: advDeducted, advance_carry: due - advDeducted,
      net: afterPen - advDeducted, paid: null,
    });
  }
  return slips.sort((x, y) => String(x.name).localeCompare(String(y.name)));
}

// Avance possible : plafond = % de ce que le booster a gagné dans la période en cours (0 = pas de plafond)
async function advanceRoom(uid: string, cfg: PayCfg) {
  const info = periodOfDate(todayMada(), cfg.mode);
  const mine = (await computeSlips(info, cfg, uid)).find(x => x.user_id === uid);
  const base = (mine?.gross || 0) + sumOf(mine?.bonuses || []);
  const advs = await fetchAll((a, b) =>
    sb.from(T.advances).select('data').eq('data->>employee_id', uid).in('data->>status', ['approved', 'pending'])
      .gte('data->>request_date', info.start).lte('data->>request_date', info.end + '~').order('id').range(a, b));
  const used = advs.reduce((t, r) => t + (Number(r.data.amount_ar) || 0), 0);
  const max = cfg.capPct > 0 ? Math.floor((base * cfg.capPct) / 100) : null;
  return {
    pid: info.pid, start: info.start, end: info.end, gross: mine?.gross || 0, bonuses: sumOf(mine?.bonuses || []),
    due: mine?.advance_due_before || 0, cap_pct: cfg.capPct, max, used, available: max === null ? null : Math.max(0, max - used),
  };
}

const moneyOnly = (res: any, me: any) => (!isMoneyRole(me.role) ? res.status(403).json({ error: "Réservé à l'administrateur et au comptable." }) : null);
const adminOnly = (res: any, me: any) => (me.role !== 'admin' ? res.status(403).json({ error: "Réservé à l'administrateur." }) : null);
const reasonText = (b: any) => String(b?.reason || '').trim().slice(0, 200);

async function payrollPeriod(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const info = pidInfo(req.body?.pid);
  if (!info) return res.status(400).json({ error: 'Période invalide.' });
  const cfg = await payCfg();
  const { data: pd } = await sb.from(PAYROLL).select('data').eq('id', `period-${info.pid}`).maybeSingle();
  const slips = pd
    ? (await fetchAll((a, b) => sb.from(PAYROLL).select('data').eq('data->>kind', 'slip').eq('data->>pid', info.pid).order('id').range(a, b))).map(r => r.data)
        .sort((x: any, y: any) => String(x.name).localeCompare(String(y.name)))
    : await computeSlips(info, cfg);
  const status = pd ? pd.data.status : info.end < todayMada() ? 'to_check' : 'open';
  const { count } = await sb.from(T.posts).select('id', { count: 'exact', head: true })
    .gte('data->>date', info.start).lte('data->>date', info.end).in('data->>status', ['pending_start', 'pending_end', 'active']);
  const { data: au } = await sb.from(PAYROLL).select('data').eq('data->>kind', 'audit').eq('data->>pid', info.pid).order('updated_at', { ascending: false }).limit(30);
  const { data: idx } = await sb.from(PAYROLL).select('data').eq('data->>kind', 'period').order('id', { ascending: false }).limit(60);
  return res.json({
    pid: info.pid, start: info.start, end: info.end, status, closed_at: pd?.data.closed_at || null, closed_by_name: pd?.data.closed_by_name || '',
    slips, pending_validation: count || 0, audit: (au || []).map((r: any) => r.data),
    index: (idx || []).map((r: any) => ({ pid: r.data.pid, status: r.data.status })),
    cfg: { methods: cfg.methods, penalties: cfg.penalties, cap_pct: cfg.capPct, repay_pct: cfg.repayPct, mode: cfg.mode },
  });
}

async function payrollClose(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const info = pidInfo(req.body?.pid);
  if (!info) return res.status(400).json({ error: 'Période invalide.' });
  const cfg = await payCfg();
  const { data: ex } = await sb.from(PAYROLL).select('id').eq('id', `period-${info.pid}`).maybeSingle();
  if (ex) return res.status(409).json({ error: 'Cette période est déjà clôturée.' });
  if (info.end >= todayMada()) return res.status(400).json({ error: "Cette période n'est pas terminée. Clôture-la après son dernier jour." });
  const { count: pend } = await sb.from(T.posts).select('id', { count: 'exact', head: true })
    .gte('data->>date', info.start).lte('data->>date', info.end).in('data->>status', ['pending_start', 'pending_end', 'active']);
  if ((pend || 0) > 0) return res.status(409).json({ error: `${pend} session(s) de cette période sont encore à valider ou en cours. Valide-les d'abord.` });
  const prev = pidInfo(prevPid(info.pid))!;
  const { count: prevDone } = await sb.from(T.posts).select('id', { count: 'exact', head: true })
    .gte('data->>date', prev.start).lte('data->>date', prev.end).eq('data->>status', 'completed');
  if ((prevDone || 0) > 0) {
    const { data: pp } = await sb.from(PAYROLL).select('id').eq('id', `period-${prev.pid}`).maybeSingle();
    if (!pp) return res.status(409).json({ error: `Clôture d'abord la période précédente (${prev.pid}).` });
  }
  const slips = await computeSlips(info, cfg);
  const now = new Date().toISOString();
  for (const sl of slips) await sb.from(PAYROLL).upsert({ id: sl.id, data: { ...sl, closed_at: now }, updated_at: now });
  await sb.from(PAYROLL).upsert({
    id: `period-${info.pid}`,
    data: { kind: 'period', pid: info.pid, period_start: info.start, period_end: info.end, status: 'closed', closed_at: now, closed_by: me.id, closed_by_name: me.name || '', gross: slips.reduce((t, x) => t + x.gross, 0), net: slips.reduce((t, x) => t + x.net, 0), count: slips.length },
    updated_at: now,
  });
  await audit(info.pid, 'close', me, `Clôture : ${slips.length} fiche(s), net total ${slips.reduce((t, x) => t + x.net, 0)} Ar`);
  await auditLog(me, 'payroll_close', { type: 'payroll', id: info.pid, label: info.pid }, `${slips.length} fiche(s), net total ${slips.reduce((t, x) => t + x.net, 0)} Ar`);
  return res.json({ ok: true });
}

async function payrollReopen(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const info = pidInfo(req.body?.pid);
  if (!info) return res.status(400).json({ error: 'Période invalide.' });
  const reason = reasonText(req.body);
  if (reason.length < 3) return res.status(400).json({ error: 'Écris un motif (3 caractères minimum).' });
  const { data: pd } = await sb.from(PAYROLL).select('data').eq('id', `period-${info.pid}`).maybeSingle();
  if (!pd) return res.status(404).json({ error: "Cette période n'est pas clôturée." });
  const slips = await fetchAll((a, b) => sb.from(PAYROLL).select('data').eq('data->>kind', 'slip').eq('data->>pid', info.pid).order('id').range(a, b));
  if (slips.some(r => r.data.paid)) return res.status(409).json({ error: 'Une fiche est déjà payée. Annule le paiement avant de rouvrir.' });
  await sb.from(PAYROLL).delete().eq('data->>kind', 'slip').eq('data->>pid', info.pid);
  await sb.from(PAYROLL).delete().eq('id', `period-${info.pid}`);
  await audit(info.pid, 'reopen', me, `Réouverture. Motif : ${reason}`);
  await auditLog(me, 'payroll_reopen', { type: 'payroll', id: info.pid, label: info.pid }, `Motif : ${reason}`);
  return res.json({ ok: true });
}

async function payrollPay(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const info = pidInfo(req.body?.pid);
  const uid = String(req.body?.user_id || '');
  if (!info || !uid) return res.status(400).json({ error: 'Demande invalide.' });
  const cfg = await payCfg();
  const { data: row } = await sb.from(PAYROLL).select('data').eq('id', `slip-${info.pid}-${uid}`).maybeSingle();
  const { data: pd } = await sb.from(PAYROLL).select('data').eq('id', `period-${info.pid}`).maybeSingle();
  if (!row || !pd) return res.status(404).json({ error: 'Fiche introuvable. La période doit être clôturée.' });
  const slip = row.data;
  const now = new Date().toISOString();
  if (req.body?.undo === true) {
    const reason = reasonText(req.body);
    if (reason.length < 3) return res.status(400).json({ error: 'Écris un motif (3 caractères minimum).' });
    if (!slip.paid) return res.status(409).json({ error: "Cette fiche n'est pas marquée payée." });
    await sb.from(PAYROLL).upsert({ id: slip.id, data: { ...slip, paid: null }, updated_at: now });
    await sb.from(PAYROLL).upsert({ id: `period-${info.pid}`, data: { ...pd.data, status: 'closed' }, updated_at: now });
    await audit(info.pid, 'unpay', me, `Paiement annulé pour ${slip.name}. Motif : ${reason}`);
    await auditLog(me, 'payroll_pay', { type: 'payroll', id: info.pid, label: String(slip.name || info.pid) }, `Paiement annulé. Motif : ${reason}`);
    return res.json({ ok: true });
  }
  const method = String(req.body?.method || '');
  if (!cfg.methods.includes(method)) return res.status(400).json({ error: 'Mode de paiement invalide.' });
  const date = String(req.body?.date || todayMada());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayMada()) return res.status(400).json({ error: 'Date de paiement invalide.' });
  if (slip.net <= 0) return res.status(400).json({ error: 'Rien à payer sur cette fiche (net à 0).' });
  if (slip.paid) return res.status(409).json({ error: 'Cette fiche est déjà payée.' });
  const ref = String(req.body?.ref || '').trim().slice(0, 60);
  await sb.from(PAYROLL).upsert({ id: slip.id, data: { ...slip, paid: { at: date, method, ref, by: me.id, by_name: me.name || '' } }, updated_at: now });
  const all = await fetchAll((a, b) => sb.from(PAYROLL).select('data').eq('data->>kind', 'slip').eq('data->>pid', info.pid).order('id').range(a, b));
  const allPaid = all.every(r => (r.data.id === slip.id ? true : r.data.net <= 0 || !!r.data.paid));
  if (allPaid) await sb.from(PAYROLL).upsert({ id: `period-${info.pid}`, data: { ...pd.data, status: 'paid' }, updated_at: now });
  await audit(info.pid, 'pay', me, `${slip.name} : ${slip.net} Ar payé par ${method}${ref ? ` (réf. ${ref})` : ''}`);
  await auditLog(me, 'payroll_pay', { type: 'payroll', id: info.pid, label: String(slip.name || info.pid) }, `${slip.net} Ar par ${method}${ref ? ` (réf. ${ref})` : ''}`);
  return res.json({ ok: true });
}

async function payrollBonus(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const info = pidInfo(req.body?.pid);
  const uid = String(req.body?.user_id || '');
  const type = req.body?.type === 'penalty' ? 'penalty' : 'bonus';
  const amount = Math.round(Number(req.body?.amount));
  const reason = reasonText(req.body);
  if (!info || !uid) return res.status(400).json({ error: 'Demande invalide.' });
  if (!Number.isFinite(amount) || amount < 1 || amount > 10_000_000) return res.status(400).json({ error: 'Montant invalide (1 à 10 000 000 Ar).' });
  if (reason.length < 3) return res.status(400).json({ error: 'Écris un motif (3 caractères minimum).' });
  const cfg = await payCfg();
  if (type === 'penalty' && !cfg.penalties) return res.status(403).json({ error: 'Les pénalités sont désactivées dans les Réglages.' });
  const { data: pd } = await sb.from(PAYROLL).select('id').eq('id', `period-${info.pid}`).maybeSingle();
  if (pd) return res.status(409).json({ error: 'Cette période est clôturée. Rouvre-la pour la modifier.' });
  const u = await getUserRow(uid);
  if (!u || u.role === 'admin') return res.status(404).json({ error: 'Opérateur introuvable.' });
  const now = new Date().toISOString();
  const id = `bonus-${info.pid}-${uid}-${Date.now()}`;
  await sb.from(PAYROLL).upsert({ id, data: { kind: 'bonus', type, id, pid: info.pid, user_id: uid, user_name: u.name, amount, reason, by: me.id, by_name: me.name || '', at: now }, updated_at: now });
  await audit(info.pid, type === 'penalty' ? 'penalty' : 'bonus', me, `${type === 'penalty' ? 'Retenue' : 'Prime'} de ${amount} Ar pour ${u.name}. Motif : ${reason}`);
  return res.json({ ok: true });
}

async function payrollBonusDelete(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const id = String(req.body?.id || '');
  const reason = reasonText(req.body);
  if (reason.length < 3) return res.status(400).json({ error: 'Écris un motif (3 caractères minimum).' });
  const { data: row } = await sb.from(PAYROLL).select('data').eq('id', id).maybeSingle();
  if (!row || row.data.kind !== 'bonus') return res.status(404).json({ error: 'Introuvable.' });
  const { data: pd } = await sb.from(PAYROLL).select('id').eq('id', `period-${row.data.pid}`).maybeSingle();
  if (pd) return res.status(409).json({ error: 'Cette période est clôturée. Rouvre-la pour la modifier.' });
  await sb.from(PAYROLL).delete().eq('id', id);
  await audit(row.data.pid, 'bonus-delete', me, `${row.data.type === 'penalty' ? 'Retenue' : 'Prime'} de ${row.data.amount} Ar supprimée (${row.data.user_name}). Motif : ${reason}`);
  return res.json({ ok: true });
}

// Pour le booster : ses fiches clôturées + sa période en cours (avec le plafond d'avance possible)
async function payrollMine(_req: any, res: any, me: any) {
  const cfg = await payCfg();
  const rows = await fetchAll((a, b) => sb.from(PAYROLL).select('data').eq('data->>kind', 'slip').eq('data->>user_id', me.id).order('id', { ascending: false }).range(a, b));
  const slips = rows.map(r => r.data).sort((x: any, y: any) => String(y.pid).localeCompare(String(x.pid))).slice(0, 24);
  const current = await advanceRoom(me.id, cfg);
  return res.json({ slips, current, cfg: { methods: cfg.methods, mode: cfg.mode } });
}

// ---------- fichiers (photos, pièces jointes) ----------
// ---------- Cloudinary (photos) ----------
let cldCache: { key: string; secret: string; at: number } | null = null;
async function cldCreds() {
  if (cldCache && Date.now() - cldCache.at < 10 * 60 * 1000) return cldCache;
  const [k, sc] = await Promise.all([
    sb.rpc('df_get_secret', { secret_name: 'cloudinary_api_key' }),
    sb.rpc('df_get_secret', { secret_name: 'cloudinary_api_secret' }),
  ]);
  if (k.error || sc.error || !k.data || !sc.data) { console.error('cloudinary vault error:', k.error || sc.error); return null; }
  cldCache = { key: String(k.data), secret: String(sc.data), at: Date.now() };
  return cldCache;
}
const sha1 = (t: string) => createHash('sha1').update(t).digest('hex');

// Envoie une image ; renvoie l'URL https ou null si échec
async function cldUpload(dataUrl: string, id: string): Promise<string | null> {
  try {
    const c = await cldCreds();
    if (!c) return null;
    const publicId = `df-proofs/${id}`;
    const ts = String(Math.floor(Date.now() / 1000));
    const form = new FormData();
    form.set('file', dataUrl);
    form.set('api_key', c.key);
    form.set('timestamp', ts);
    form.set('public_id', publicId);
    form.set('signature', sha1(`public_id=${publicId}&timestamp=${ts}${c.secret}`));
    const r = await fetch(`https://api.cloudinary.com/v1_1/${CLD_CLOUD}/image/upload`, { method: 'POST', body: form });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.secure_url !== 'string' || !j.secure_url.startsWith(CLD_PREFIX)) {
      console.error('cloudinary upload error:', r.status, j?.error?.message);
      return null;
    }
    return j.secure_url;
  } catch (e) { console.error('cloudinary upload exception:', e); return null; }
}

// Supprime une image (identifiant lu dans l'URL) ; true si supprimée ou déjà absente
async function cldDestroy(publicId: string): Promise<boolean> {
  try {
    const c = await cldCreds();
    if (!c) return false;
    const ts = String(Math.floor(Date.now() / 1000));
    const body = new URLSearchParams({
      public_id: publicId, timestamp: ts, api_key: c.key, invalidate: 'true',
      signature: sha1(`invalidate=true&public_id=${publicId}&timestamp=${ts}${c.secret}`),
    });
    const r = await fetch(`https://api.cloudinary.com/v1_1/${CLD_CLOUD}/image/destroy`, { method: 'POST', body });
    const j: any = await r.json().catch(() => ({}));
    return r.ok && (j.result === 'ok' || j.result === 'not found');
  } catch (e) { console.error('cloudinary destroy exception:', e); return false; }
}
const cldIdOf = (u: string) => {
  if (!u.startsWith(CLD_PREFIX)) return '';
  const m = u.slice(CLD_PREFIX.length).match(/^(?:v\d+\/)?(.+)\.[a-z0-9]+$/i);
  return m ? decodeURIComponent(m[1]) : '';
};

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'application/pdf': 'pdf', 'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};
async function upload(req: any, res: any, me: any) {
  const { dataUrl } = req.body || {};
  const m = typeof dataUrl === 'string' ? dataUrl.match(/^data:([a-z0-9.+\/-]+);base64,(.+)$/i) : null;
  if (!m) return res.status(400).json({ error: 'Fichier invalide.' });
  const mime = m[1].toLowerCase();
  const ext = EXT[mime];
  if (!ext) return res.status(400).json({ error: 'Type de fichier non accepté.' });
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > 10 * 1024 * 1024) return res.status(413).json({ error: 'Fichier trop gros (10 Mo max).' });
  // Images : Cloudinary (plus de place gratuite). En cas d'échec ou de PDF/texte : Supabase Storage.
  if (mime.startsWith('image/')) {
    const url = await cldUpload(dataUrl, `${me.id}-${Date.now()}-${randomBytes(6).toString('hex')}`);
    if (url) return res.json({ url, path: '' });
  }
  const path = `${me.id}/${Date.now()}-${randomBytes(6).toString('hex')}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (error) { console.error('upload error:', error); return res.status(500).json({ error: 'Envoi impossible.' }); }
  const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
  return res.json({ url: data.publicUrl, path });
}

// ---------- nettoyage automatique des anciennes preuves ----------
let lastPurge = 0;
const pathOf = (u: string) => {
  const i = u.indexOf(`/object/public/${BUCKET}/`);
  return i >= 0 ? decodeURIComponent(u.slice(i + `/object/public/${BUCKET}/`.length)) : '';
};
async function maybePurge() {
  if (Date.now() - lastPurge < 2 * 3600 * 1000) return;
  lastPurge = Date.now();
  try {
    const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
    const days = Math.max(1, Number(st?.data?.retention_days) || 7);
    const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
    // Journal des erreurs : résolues gardées 30 jours, tout le reste 90 jours (la base gratuite est limitée à 500 Mo)
    await sb.from(ERRORS).delete().eq('status', 'resolved').lt('last_seen', new Date(Date.now() - 30 * 86400_000).toISOString());
    await sb.from(ERRORS).delete().lt('last_seen', new Date(Date.now() - 90 * 86400_000).toISOString());
    await sb.from(AUDIT).delete().lt('updated_at', new Date(auditCutoffMs(Date.now())).toISOString()); // journal d'audit : 12 mois
    const { data: rows } = await sb.from(T.posts).select('id,data')
      .lt('updated_at', cutoff).in('data->>status', ['completed', 'rejected', 'force_released']).order('updated_at', { ascending: true }).limit(60);
    for (const r of rows || []) {
      const p = r.data;
      if (p.proofs_purged) continue;
      const urls: string[] = [p.start_proof_url, p.end_proof_url, ...(p.start_proof_urls || []), ...(p.end_proof_urls || [])].filter(Boolean);
      const paths = urls.map(pathOf).filter(Boolean);
      if (paths.length) await sb.storage.from(BUCKET).remove(paths);
      // Photos Cloudinary : si une suppression échoue, on réessaie au prochain passage (la session n'est pas marquée)
      const ids = urls.map(cldIdOf).filter(Boolean);
      const results = await Promise.all(ids.map(cldDestroy));
      if (results.some(ok => !ok)) continue;
      const next = { ...p, start_proof_url: '', end_proof_url: '', start_proof_urls: [], end_proof_urls: [], proofs_purged: true };
      await sb.from(T.posts).upsert({ id: r.id, data: next, updated_at: new Date().toISOString() });
    }
  } catch (e) { console.error('purge error:', e); }
}

// ---------- erreurs du site : rapports automatiques, signalements, journal (table df_errors) ----------
const ERRORS = "df_errors";
const errRate = new Map<string, number[]>(); // 30 rapports par heure et par adresse (compteur propre à chaque instance)
const cutTxt = (v: unknown, n: number) => String(v ?? '').slice(0, n);
async function reportError(req: any, res: any) {
  const b = req.body || {};
  const kind = ['crash', 'error', 'server', 'report'].includes(b.kind) ? String(b.kind) : 'error';
  const me = await authenticate(req); // facultatif : la page de connexion peut planter aussi
  const ipKey = req.headers.ip || 'inconnue';
  const nowMs = Date.now();
  const hits = (errRate.get(ipKey) || []).filter(t => nowMs - t < 3600_000);
  if (hits.length >= 30) return res.status(429).json({ error: 'Trop de rapports.' });
  hits.push(nowMs);
  errRate.set(ipKey, hits);
  if (errRate.size > 2000) errRate.clear();
  const nowIso = new Date().toISOString();
  const common = {
    kind,
    message: cutTxt(b.message, 300),
    stack: cutTxt(b.stack, 1500),
    page: cutTxt(b.page, 60),
    role: me ? me.role : cutTxt(b.role, 20),
    device: cutTxt(b.device, 140),
    version: cutTxt(b.version, 40),
  };
  if (kind === 'report') {
    if (!me) return res.status(401).json({ error: 'Connecte-toi pour signaler un problème.' });
    const detail = cutTxt(b.detail, 1000).trim();
    if (detail.length < 3) return res.status(400).json({ error: 'Décris le problème en quelques mots.' });
    const shot = typeof b.screenshot_url === 'string' && b.screenshot_url.startsWith(CLD_PREFIX) ? b.screenshot_url.slice(0, 400) : null;
    const id = `rp-${Date.now()}-${randomBytes(3).toString('hex')}`;
    await sb.from(ERRORS).insert({ id, ...common, message: common.message || 'Signalement', detail, screenshot_url: shot, users: [me.id], first_seen: nowIso, last_seen: nowIso, status: 'open' });
    return res.json({ ok: true, id });
  }
  const fp = /^[a-f0-9]{6,16}$/.test(String(b.fingerprint || '')) ? String(b.fingerprint) : '';
  if (!fp) return res.status(400).json({ error: 'Empreinte invalide.' });
  const { data: ex } = await sb.from(ERRORS).select('*').eq('fingerprint', fp).maybeSingle();
  if (ex) {
    const users: string[] = Array.isArray(ex.users) ? ex.users : [];
    if (me && !users.includes(me.id) && users.length < 20) users.push(me.id);
    // Une erreur déjà « résolue » qui revient est rouverte
    await sb.from(ERRORS).update({ count: (ex.count || 1) + 1, last_seen: nowIso, users, status: 'open', version: common.version || ex.version }).eq('id', ex.id);
  } else {
    const { error } = await sb.from(ERRORS).insert({ id: `er-${fp}`, fingerprint: fp, ...common, users: me ? [me.id] : [], first_seen: nowIso, last_seen: nowIso, count: 1, status: 'open' });
    if (error) console.error('error insert:', error.message); // deux rapports identiques en même temps : le 2e est ignoré
  }
  return res.json({ ok: true });
}
async function errorsList(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const st = String(req.query.status || 'open');
  let q = sb.from(ERRORS).select('*').order('last_seen', { ascending: false }).limit(300);
  if (st === 'open' || st === 'resolved') q = q.eq('status', st);
  const { data } = await q;
  return res.json({ rows: data || [] });
}
// ---------- Sauvegardes de nuit (table df_backups, remplie chaque nuit par la fonction SQL df_take_backup()) ----------
async function backupsList(_req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { data, error } = await sb.from('df_backups').select('id, taken_at, tables, bytes').order('taken_at', { ascending: false }).limit(30);
  if (error) return res.status(500).json({ error: 'Impossible de lire les sauvegardes.' });
  return res.json({ rows: data || [] });
}
async function backupGet(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const id = Number(req.query.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Sauvegarde invalide.' });
  const { data, error } = await sb.from('df_backups').select('id, taken_at, tables, bytes, data').eq('id', id).maybeSingle();
  if (error) return res.status(500).json({ error: 'Impossible de lire cette sauvegarde.' });
  if (!data) return res.status(404).json({ error: 'Sauvegarde introuvable.' });
  return res.json({ backup: data });
}
// ===== BEGIN BACKUPFILE (contrôle d'un fichier de sauvegarde importé ; ce bloc est contrôlé par scripts/check-export.ts) =====
const EXPORT_LIMITS = { fileBytes: 25 * 1024 * 1024, tables: 80, rowsPerTable: 200_000, rowsTotal: 500_000 };
/** Tables qui ne reviennent jamais d'un fichier (état du moment, pas des données). */
const EXPORT_NEVER = ['df_backups', 'df_restore', 'df_presence', 'df_errors'];
interface BackupFileCheck { ok: boolean; error?: string; tables: { name: string; rows: number }[]; totalRows: number }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Le contenu lu dans le fichier ressemble-t-il à une sauvegarde de Gestion Pro ? Ne regarde pas dans les lignes (la base les contrôle à la restauration, tout ou rien). */
function checkBackupFile(raw: unknown): BackupFileCheck {
  const bad = (error: string): BackupFileCheck => ({ ok: false, error, tables: [], totalRows: 0 });
  if (!isObj(raw)) return bad('not_object');
  const names = Object.keys(raw);
  if (!names.length || names.length > EXPORT_LIMITS.tables) return bad('tables_count');
  const tables: { name: string; rows: number }[] = [];
  let total = 0;
  for (const name of names) {
    if (!/^df_[a-z][a-z0-9_]{0,40}$/.test(name)) return bad('table_name');
    if (EXPORT_NEVER.includes(name)) return bad('table_forbidden');
    const rows = raw[name];
    if (!Array.isArray(rows)) return bad('table_not_list');
    if (rows.length > EXPORT_LIMITS.rowsPerTable) return bad('too_many_rows');
    for (const r of rows) if (!isObj(r)) return bad('row_not_object');
    total += rows.length;
    if (total > EXPORT_LIMITS.rowsTotal) return bad('too_many_rows');
    tables.push({ name, rows: rows.length });
  }
  const users = raw['df_users'];
  if (!Array.isArray(users) || users.length < 1) return bad('no_users');
  return { ok: true, tables, totalRows: total };
}
// ===== END BACKUPFILE =====

/** M16.5 : un fichier d'export est AJOUTÉ à la liste des sauvegardes. Aucune table n'est touchée : pour l'utiliser, l'admin passe par « Restaurer » (garde-fous de M7.3). */
async function backupImport(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const data = req.body?.data;
  const chk = checkBackupFile(data);
  if (!chk.ok) return res.status(400).json({ error: 'Fichier refusé.', code: chk.error });
  const { data: last } = await sb.from('df_backups').select('taken_at').order('taken_at', { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - new Date(last.taken_at).getTime() < 60_000) return res.status(429).json({ error: 'Une sauvegarde vient d\'être faite. Réessayez dans une minute.' });
  const bytes = JSON.stringify(data).length;
  const { data: row, error } = await sb.from('df_backups').insert({ taken_at: new Date().toISOString(), tables: chk.tables.length, bytes, data }).select('id').maybeSingle();
  if (error) return res.status(500).json({ error: 'Le fichier n\'a pas pu être ajouté.' });
  await auditLog(me, 'backup_import', { type: 'backups', id: String(row?.id ?? ''), label: 'Fichier importé' }, `${chk.tables.length} tables, ${chk.totalRows} lignes`);
  return res.json({ ok: true, id: row?.id, tables: chk.tables.length, rows: chk.totalRows });
}
async function backupNow(_req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  // Une seule sauvegarde manuelle par minute (évite de remplir la base par erreur)
  const { data: last } = await sb.from('df_backups').select('taken_at').order('taken_at', { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - new Date(last.taken_at).getTime() < 60_000) return res.status(429).json({ error: 'Une sauvegarde vient d\'être faite. Réessayez dans une minute.' });
  const { data, error } = await sb.rpc('df_take_backup');
  if (error) return res.status(500).json({ error: 'La sauvegarde a échoué.' });
  await auditLog(me, 'backup_now', { type: 'backups', id: String(data ?? ''), label: 'Sauvegarde' }, '');
  return res.json({ ok: true, id: data });
}
/** Même règle que le site (src/utils/stock.ts, `sameSpaceName`) : le nom écrit = le nom du stockage, sans tenir compte des majuscules ni des espaces en trop. */
const spaceNameKey = (s: string): string => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
/** Supprimer un stockage MÊME s'il contient des produits (choix du responsable). Réservé à l'ADMIN, avec DEUX validations vérifiées ICI, jamais crues du navigateur :
 *  1) le nom écrit du stockage ; 2) le mot de passe du compte connecté (avec le même blocage après trop d'essais ratés que la connexion).
 *  Ordre : sauvegarde AVANT (si elle échoue, rien n'est supprimé) → produits (jamais vendus et hors bon en cours = supprimés avec leurs mouvements ; sinon ARCHIVÉS, leur historique reste)
 *  → vendeurs réglés sur ce stockage passent sur un autre → le stockage quitte la liste → ligne dans le journal. Le plan de zones du stockage reste en base, invisible (la sauvegarde le contient). */
async function stockSpaceDelete(req: any, res: any, me: any) {
  if (me.role !== "admin") return res.status(403).json({ error: "Réservé à l'administrateur." });
  const b = req.body || {};
  const spaceId = typeof b.space_id === "string" ? b.space_id : "";
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(spaceId)) return res.status(400).json({ error: "Stockage invalide.", code: "bad_space" });
  const typed = typeof b.name === "string" ? b.name : "", password = typeof b.password === "string" ? b.password : "";
  if (!typed.trim() || !password) return res.status(400).json({ error: "Écris le nom du stockage et ton mot de passe.", code: "missing" });
  const { data: srow, error: serr } = await sb.from(T.settings).select("data").eq("id", "general").maybeSingle();
  if (serr) return res.status(500).json({ error: "Réglages illisibles : rien n'a été supprimé.", code: "internal" });
  const spaces = cleanStockSpaces(srow && srow.data && srow.data.stock_spaces) || [{ id: "main", name: "Stockage 1" }];
  const space = spaces.find((x) => x.id === spaceId);
  if (!space) return res.status(404).json({ error: "Ce stockage n'existe pas.", code: "no_space" });
  if (spaces.length <= 1) return res.status(409).json({ error: "C'est le dernier stockage : il en faut toujours un.", code: "space_last" });
  if (spaceNameKey(typed) !== spaceNameKey(space.name)) return res.status(422).json({ error: "Le nom écrit n'est pas celui du stockage.", code: "name_mismatch" });
  // validation 2 : le mot de passe de l'admin connecté
  const { data: cred } = await sb.from("df_credentials").select("*").eq("user_id", me.id).maybeSingle();
  if (!cred) return res.status(403).json({ error: "Mot de passe impossible à vérifier pour ce compte.", code: "no_password" });
  const ip = String(req.headers?.ip || "");
  const gd = await guardCheck(cred.username, ip);
  if (gd.blocked) return res.status(429).json({ error: retryMessage(gd.waitSec), code: "locked", retry_after: gd.waitSec });
  if (!checkPw(password, cred.password_hash)) {
    await sleep(500);
    await guardFail(cred.username, ip, true);
    return res.status(401).json({ error: "Mot de passe incorrect.", code: "bad_password" });
  }
  await guardClear(cred.username);
  // sauvegarde AVANT toute suppression
  const bk: any = await sb.rpc("df_take_backup");
  if (!bk || bk.error) return res.status(500).json({ error: "La sauvegarde a échoué : rien n'a été supprimé.", code: "backup_failed" });
  const backupId = bk.data;
  let deleted = 0, archived = 0, moved = 0;
  try {
    const mine = (await posAllRows(T.products)).filter((p: any) => p && typeof p.id === "string" && posStorageOf(p) === spaceId && p.archived !== true);
    const keep = new Set<string>(); // produits à ARCHIVER : déjà vendus, ou cités par un bon d'achat en cours
    for (let i = 0; i < mine.length; i += 20) {
      await Promise.all(mine.slice(i, i + 20).map(async (p: any) => {
        const lines = JSON.stringify([{ product_id: p.id }]);
        const { data: sold } = await sb.from(POS_SALES).select("id").filter("data->lines", "cs", lines).limit(1);
        if (sold && sold.length) { keep.add(p.id); return; }
        const { data: inPo } = await sb.from(T.purchases).select("id").in("data->>status", ["draft", "ordered"]).filter("data->lines", "cs", lines).limit(1);
        if (inPo && inPo.length) keep.add(p.id);
      }));
    }
    const at = new Date().toISOString();
    const toArchive = mine.filter((p: any) => keep.has(p.id)).map((p: any) => ({ id: p.id, data: { ...p, archived: true, archived_at: at }, updated_at: at }));
    if (toArchive.length) { const up: any = await sb.from(T.products).upsert(toArchive); if (up && up.error) throw up.error; archived = toArchive.length; ARCH_CACHE = null; }
    const toDelete = mine.filter((p: any) => !keep.has(p.id)).map((p: any) => p.id as string);
    for (let i = 0; i < toDelete.length; i += 100) {
      const ids = toDelete.slice(i, i + 100);
      const m: any = await sb.from(T.stock).delete().in("data->>product_id", ids); if (m && m.error) throw m.error;
      const d: any = await sb.from(T.products).delete().in("id", ids); if (d && d.error) throw d.error;
      deleted += ids.length;
    }
    // les vendeurs réglés sur ce stockage passent sur un autre (jamais « sans limite » par accident)
    const fallback = (spaces.find((x) => x.id !== spaceId) as { id: string }).id;
    const { data: urows } = await sb.from(T.users).select("id, data").eq("data->>sell_space", spaceId);
    for (const r of urows || []) {
      const next: any = { ...(r.data as any), sell_space: fallback };
      if (next.space_request && next.space_request.to === spaceId) delete next.space_request;
      const up: any = await sb.from(T.users).upsert({ id: r.id, data: next, updated_at: at }); if (up && up.error) throw up.error;
      moved++;
    }
    // une demande de changement vers ce stockage n'a plus d'objet
    const { data: reqs } = await sb.from(T.users).select("id, data").eq("data->space_request->>to", spaceId);
    for (const r of reqs || []) { const next: any = { ...(r.data as any) }; delete next.space_request; const up: any = await sb.from(T.users).upsert({ id: r.id, data: next, updated_at: at }); if (up && up.error) throw up.error; }
    // le stockage quitte la liste (en dernier : si quelque chose a échoué avant, il est encore là et on peut recommencer)
    const sd: any = await sb.from(T.settings).upsert({ id: "general", data: { ...(srow && srow.data ? srow.data : {}), stock_spaces: spaces.filter((x) => x.id !== spaceId) }, updated_at: at });
    if (sd && sd.error) throw sd.error;
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: `La suppression s'est arrêtée au milieu. Rien n'est perdu : la sauvegarde n° ${backupId} a été faite juste avant. Réessaie, ou dis-le au support.`, code: "partial", backup_id: backupId, deleted, archived });
  }
  await auditLog(me, "space_delete", { type: "settings", id: spaceId, label: space.name }, `Stockage « ${space.name} » supprimé : ${deleted} produit(s) supprimé(s), ${archived} archivé(s) (déjà vendus ou dans un bon en cours), ${moved} vendeur(s) déplacé(s) ; sauvegarde n° ${backupId}`);
  return res.json({ ok: true, backup_id: backupId, deleted, archived, sellers_moved: moved });
}
async function errorUpdate(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé à l\'administrateur.' });
  const { id, status, remove } = req.body || {};
  if (typeof id !== 'string') return res.status(400).json({ error: 'Rapport invalide.' });
  if (remove === true) await sb.from(ERRORS).delete().eq('id', id);
  else if (status === 'open' || status === 'resolved') await sb.from(ERRORS).update({ status }).eq('id', id);
  else return res.status(400).json({ error: 'Statut invalide.' });
  return res.json({ ok: true });
}

// ===== BEGIN SUPER (Maître de contrôle : un seul compte, créé à la main ; ne voit ni ne touche la Caisse) =====
const superOneTimePw = (): string => { const A = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const b = randomBytes(12); let o = ""; for (let i = 0; i < 12; i++) o += A[b[i] % A.length]; return o; }; // 12 signes lisibles, jamais écrits dans le code
async function superAccounts(res: any) {
  const [{ data: us }, { data: cr }] = await Promise.all([sb.from(T.users).select("id, data"), sb.from("df_credentials").select("user_id, username")]);
  const names = new Map<string, string>((cr || []).map((c: any) => [String(c.user_id), String(c.username)]));
  const rows = (us || []).map((r: any) => r.data).filter((u: any) => u && u.role !== "superadmin").map((u: any) => ({ id: u.id, name: u.name || "", username: names.get(String(u.id)) || u.username || "", role: u.role, status: u.status === "blocked" ? "blocked" : "active", entry_only: u.entry_only === true }));
  return res.json({ rows });
}
async function superTarget(res: any, id: unknown) {
  const uid = typeof id === "string" ? id.slice(0, 80) : "";
  const u = uid && uid !== SUPER_ID ? await getUserRow(uid) : null;
  if (!u || u.role === "superadmin") { res.status(404).json({ error: "Compte introuvable." }); return null; }
  return u;
}
async function superAccountSave(req: any, res: any, me: any) {
  const u = await superTarget(res, req.body?.id); if (!u) return;
  const b = req.body || {};
  const next: any = { ...u };
  const now = new Date().toISOString();
  if (typeof b.username === "string") {
    const uname = b.username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,30}$/.test(uname)) return res.status(400).json({ error: "Identifiant invalide (3 à 30 lettres ou chiffres)." });
    const { data: dup } = await sb.from("df_credentials").select("user_id").eq("username", uname).maybeSingle();
    if (dup && String(dup.user_id) !== String(u.id)) return res.status(409).json({ error: "Cet identifiant existe déjà." });
    if (isEntryOnly(u)) return res.status(400).json({ error: "Ce compte est suivi par saisie : pas d'identifiant." });
    await sb.from("df_credentials").update({ username: uname, updated_at: now }).eq("user_id", u.id);
    next.username = uname;
    await auditLog(me, "super_rename", { type: "users", id: u.id, label: auditLabelOf(u) }, `Nouvel identifiant : ${uname}`);
  }
  if (b.status === "blocked" || b.status === "active") {
    if (b.status === "blocked") next.status = "blocked"; else delete next.status;
    await auditLog(me, "super_block", { type: "users", id: u.id, label: auditLabelOf(u) }, b.status === "blocked" ? "Compte bloqué" : "Compte débloqué");
  }
  await sb.from(T.users).upsert({ id: u.id, data: next, updated_at: now });
  return res.json({ ok: true });
}
async function superPassword(req: any, res: any, me: any) {
  const u = await superTarget(res, req.body?.id); if (!u) return;
  if (isEntryOnly(u)) return res.status(400).json({ error: "Ce compte est suivi par saisie : pas de mot de passe." });
  const pw = superOneTimePw();
  await sb.from("df_credentials").update({ password_hash: hashPw(pw), updated_at: new Date().toISOString() }).eq("user_id", u.id);
  await auditLog(me, "super_password", { type: "users", id: u.id, label: auditLabelOf(u) }, "Mot de passe provisoire créé");
  return res.json({ ok: true, password: pw }); // montré UNE fois, jamais gardé en clair
}
let superAcCache: { at: number; v: any } | null = null;
async function superAccess(): Promise<{ site?: boolean; gestion?: boolean; seller?: boolean }> {
  if (superAcCache && Date.now() - superAcCache.at < 10_000) return superAcCache.v;
  const u = await getUserRow(SUPER_ID);
  const a = u && u.access && typeof u.access === "object" ? u.access : {};
  const v = { site: a.site !== false, gestion: a.gestion !== false, seller: a.seller !== false };
  superAcCache = { at: Date.now(), v };
  return v;
}
const superClosed = async () => { const a = await superAccess(); return { site: a.site === false, gestion: a.gestion === false, seller: a.seller === false }; };
async function superAccessSave(req: any, res: any, me: any) {
  const u = await getUserRow(SUPER_ID);
  if (!u) return res.status(404).json({ error: "Introuvable." });
  const cur = await superAccess();
  const b = req.body || {};
  const next = { site: typeof b.site === "boolean" ? b.site : cur.site !== false, gestion: typeof b.gestion === "boolean" ? b.gestion : cur.gestion !== false, seller: typeof b.seller === "boolean" ? b.seller : cur.seller !== false };
  await sb.from(T.users).upsert({ id: SUPER_ID, data: { ...u, access: next }, updated_at: new Date().toISOString() });
  superAcCache = null;
  await auditLog(me, "super_block", { type: "pages", id: "access", label: "Accès aux pages" }, `Site ${next.site ? "ouvert" : "fermé"} · Caisse ${next.gestion ? "ouverte" : "fermée"} · Vendeur ${next.seller ? "ouvert" : "fermé"}`);
  return res.json({ ok: true, access: next });
}
async function superHealth(res: any) {
  const cnt = async (t: string) => { const { count } = await sb.from(t).select("id", { count: "exact", head: true }); return count ?? 0; };
  const last = async (t: string, col: string) => { const { data } = await sb.from(t).select(col).order(col, { ascending: false }).limit(1).maybeSingle(); return (data as any)?.[col] || null; };
  const [users, products, moves, errOpen, lastBackup, lastMove] = await Promise.all([
    cnt(T.users), cnt(T.products), cnt(T.stock),
    sb.from(ERRORS).select("id", { count: "exact", head: true }).eq("status", "open").then((r: any) => r.count ?? 0),
    last("df_backups", "taken_at"), last(T.stock, "updated_at"),
  ]);
  return res.json({ users: Math.max(0, users - 1), products, moves, errors_open: errOpen, last_backup: lastBackup, last_activity: lastMove, server_time: new Date().toISOString() });
}
// ===== END SUPER =====

// ---------- fil d'actualité : « J'adore », commentaires, partages (actions atomiques) ----------
const NEWS_MAX_TEXT = 2000;
const NEWS_MAX_COMMENT = 500;
const NEWS_MAX_COMMENTS = 200;
const NEWS_MAX_FILES = 200; // plafond technique de sécurité (pas de limite pratique pour les utilisateurs)
const NEWS_MAX_PENDING = 10; // publications en attente par employé

// Pièces jointes : seulement des fichiers envoyés par la personne elle-même (stockage Supabase ou Cloudinary)
const ownsFile = (u: string, uid: string) => pathOf(u).startsWith(`${uid}/`) || cldIdOf(u).startsWith(`df-proofs/${uid}-`);
const cleanFiles = (v: unknown, uid: string): { url: string; name: string; kind: 'image' | 'file'; size?: number }[] => {
  if (!Array.isArray(v)) return [];
  const out: { url: string; name: string; kind: 'image' | 'file'; size?: number }[] = [];
  for (const f of v as any[]) {
    if (!f || !isBucketUrl(f.url) || !ownsFile(String(f.url), uid)) continue;
    const size = Number(f.size);
    out.push({
      url: String(f.url).slice(0, 600), name: String(f.name || 'fichier').slice(0, 120), kind: f.kind === 'image' ? 'image' : 'file',
      ...(Number.isFinite(size) && size > 0 ? { size: Math.round(size) } : {}),
    });
    if (out.length >= NEWS_MAX_FILES) break;
  }
  return out;
};
const newsFilesOf = (d: any): { url?: string }[] => [...(Array.isArray(d?.files) ? d.files : []), ...(Array.isArray(d?.comments) ? d.comments : []).flatMap((c: any) => (Array.isArray(c?.files) ? c.files : []))];
async function dropFiles(files: { url?: string }[]) {
  const urls = files.map(f => f?.url).filter((u): u is string => typeof u === 'string' && !!u);
  try {
    const paths = urls.map(pathOf).filter(Boolean);
    if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    await Promise.all(urls.map(cldIdOf).filter(Boolean).map(cldDestroy));
  } catch (e) { console.error('news files cleanup:', e); }
}

// ---------- suppression complète d'un employé : toutes ses données, puis ses fichiers ----------
// Chaque étape est indépendante : une erreur est notée dans les logs mais n'arrête pas les suivantes.
async function purgeEmployee(uid: string) {
  const urls: string[] = [];
  const addUrl = (u: unknown) => { if (typeof u === 'string' && u) urls.push(u); };
  const step = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { console.error('purgeEmployee ' + label + ':', e); }
  };
  const now = new Date().toISOString();
  const dropReaction = (rx: any) => {
    if (!rx || typeof rx !== 'object') return rx;
    const next: Record<string, string[]> = {};
    for (const e of Object.keys(rx)) { const l = (Array.isArray(rx[e]) ? rx[e] : []).filter((x: string) => x !== uid); if (l.length) next[e] = l; }
    return Object.keys(next).length ? next : undefined;
  };

  // photo de profil
  await step('avatar', async () => { addUrl((await getUserRow(uid))?.avatar_url); });

  // missions : justificatifs puis lignes
  await step('posts', async () => {
    const rows = await fetchAll((a, b) => sb.from(T.posts).select('data').eq('data->>employee_id', uid).order('id').range(a, b));
    for (const r of rows) {
      const p = r.data || {};
      [p.start_proof_url, p.end_proof_url, ...(p.start_proof_urls || []), ...(p.end_proof_urls || [])].forEach(addUrl);
    }
    await sb.from(T.posts).delete().eq('data->>employee_id', uid);
  });
  await step('advances', async () => { await sb.from(T.advances).delete().eq('data->>employee_id', uid); });
  await step('leaves', async () => { await sb.from(T.leaves).delete().eq('data->>employee_id', uid); });
  await step('shifts', async () => { await sb.from(T.shifts).delete().eq('data->>employee_id', uid); });
  await step('sheets', async () => { await sb.from(T.sheets).delete().eq('data->>owner_id', uid); });
  await step('reviews', async () => { await sb.from(T.reviews).delete().eq('data->>employee_id', uid); });
  await step('securityLogs', async () => { await sb.from(T.securityLogs).delete().eq('data->>employee_id', uid); });

  // groupes créés par lui : on les supprime avec leurs messages ; les autres : on le retire des membres
  await step('groups', async () => {
    const groups = await fetchAll((a, b) => sb.from(T.groups).select('id, data').order('id').range(a, b));
    for (const g of groups) {
      const d = g.data || {};
      if (d.owner_id === uid) {
        addUrl(d.avatar_url);
        const msgs = await fetchAll((a, b) => sb.from(T.messages).select('data').eq('data->>recipient_id', g.id).order('id').range(a, b));
        msgs.forEach(m => addUrl(m.data?.attachment_url));
        await sb.from(T.messages).delete().eq('data->>recipient_id', g.id);
        await sb.from(CHAT_READS).delete().eq('thread', g.id);
        await sb.from(T.groups).delete().eq('id', g.id);
      } else if ((d.members || []).includes(uid) || (d.admins || []).includes(uid)) {
        await sb.from(T.groups).upsert({ id: g.id, data: { ...d, members: (d.members || []).filter((x: string) => x !== uid), admins: (d.admins || []).filter((x: string) => x !== uid) }, updated_at: now });
      }
    }
  });

  // messages envoyés ou reçus (conversations privées) + ses réactions sur les autres messages
  await step('messages', async () => {
    for (const field of ['sender_id', 'recipient_id']) {
      const rows = await fetchAll((a, b) => sb.from(T.messages).select('data').eq('data->>' + field, uid).order('id').range(a, b));
      rows.forEach(m => addUrl(m.data?.attachment_url));
      await sb.from(T.messages).delete().eq('data->>' + field, uid);
    }
    const reacted = await fetchAll((a, b) => sb.from(T.messages).select('id, data').like('data->>reactions', '%' + uid + '%').order('id').range(a, b));
    for (const r of reacted) {
      const next = { ...r.data }; const rx = dropReaction(r.data.reactions);
      if (rx) next.reactions = rx; else delete next.reactions;
      await sb.from(T.messages).upsert({ id: r.id, data: next, updated_at: now });
    }
  });

  // publications : les siennes disparaissent ; sur les autres on retire ses commentaires, « J'adore » et réactions
  await step('news', async () => {
    const rows = await fetchAll((a, b) => sb.from(T.news).select('id, data').order('id').range(a, b));
    for (const r of rows) {
      const d = r.data || {};
      if (d.author_id === uid) {
        newsFilesOf(d).forEach(f => addUrl(f?.url));
        await sb.from(T.news).delete().eq('id', r.id);
        continue;
      }
      const comments: any[] = Array.isArray(d.comments) ? d.comments : [];
      const mine = comments.filter(c => c?.user_id === uid);
      const loved = Array.isArray(d.loves) && d.loves.includes(uid);
      const voted = !!(d.poll && d.poll.votes && uid in d.poll.votes);
      const reacted = comments.some(c => JSON.stringify(c?.reactions || {}).includes(uid));
      if (!mine.length && !loved && !reacted && !voted) continue;
      mine.forEach(c => (Array.isArray(c.files) ? c.files : []).forEach((f: any) => addUrl(f?.url)));
      const kept = comments.filter(c => c?.user_id !== uid).map(c => {
        if (!c?.reactions) return c;
        const next = { ...c }; const rx = dropReaction(c.reactions);
        if (rx) next.reactions = rx; else delete next.reactions;
        return next;
      });
      await sb.from(T.news).upsert({ id: r.id, data: { ...d, comments: kept, loves: (Array.isArray(d.loves) ? d.loves : []).filter((x: string) => x !== uid), ...(voted ? { poll: { ...d.poll, votes: Object.fromEntries(Object.entries(d.poll.votes).filter(([k]) => k !== uid)) } } : {}) }, updated_at: now });
    }
  });

  // paie, demandes en attente, présence, lectures de messagerie
  await step('payroll', async () => { await sb.from(PAYROLL).delete().eq('data->>user_id', uid); });
  await step('profile requests', async () => {
    const { data: prs } = await sb.from(PROFILE_REQ).select('data').eq('data->>user_id', uid);
    (prs || []).forEach((r: any) => { addUrl(r.data?.avatar_url); });
    await sb.from(PROFILE_REQ).delete().eq('data->>user_id', uid);
  });
  await step('resets', async () => { await sb.from(RESETS).delete().eq('data->>user_id', uid); });
  await step('attendance', async () => { await sb.from(ATTENDANCE).delete().eq('user_id', uid); });
  await step('chat reads', async () => {
    await sb.from(CHAT_READS).delete().eq('user_id', uid);
    await sb.from(CHAT_READS).delete().eq('thread', uid);
  });
  // journal des erreurs : on garde le rapport, on retire seulement son identifiant
  await step('errors', async () => {
    const { data: errs } = await sb.from(ERRORS).select('id, users').filter('users', 'cs', JSON.stringify([uid]));
    for (const e of errs || []) await sb.from(ERRORS).update({ users: (Array.isArray(e.users) ? e.users : []).filter((x: string) => x !== uid) }).eq('id', e.id);
  });

  // fichiers (Cloudinary et stockage Supabase) en dernier
  await dropFiles(urls.map(url => ({ url })));
}

// ===== BEGIN POLL (copie dans supabase/functions/df-api/index.ts) =====
const POLL_MIN_OPTIONS = 2;
const POLL_MAX_OPTIONS = 6;
const POLL_MAX_DATES = 10; // choix de date : jusqu'à 10 dates proposées
const POLL_MAX_QUESTION = 200;
const POLL_MAX_OPTION = 100;
const POLL_MAX_VOTES = 2000;
const POLL_ACK_TEXT = 'J\u2019ai lu';
type PollKind = 'poll' | 'date' | 'ack'; // poll = un choix ; date = plusieurs dates possibles (disponibilités) ; ack = « J'ai lu » (confirmation de lecture)
interface PollOpt { id: string; text: string }
interface PollStored { question: string; kind?: PollKind; options: PollOpt[]; closed: boolean; votes: Record<string, string | string[]> }
const pollMulti = (poll: { kind?: string }): boolean => poll.kind === 'date' || poll.kind === 'ack';
const pollText = (v: unknown, n: number): string => String(typeof v === 'object' && v && 'text' in (v as object) ? (v as { text: unknown }).text : v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** Un sondage valable : une question, 2 à 6 choix différents (10 dates pour un choix de date ; un seul bouton « J'ai lu » pour une confirmation de lecture). Les votes repartent toujours de zéro (le serveur ne reprend jamais les votes envoyés par un navigateur). */
function pollClean(input: unknown): PollStored | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const question = pollText(o.question, POLL_MAX_QUESTION);
  const kind: PollKind = o.kind === 'date' || o.kind === 'ack' ? o.kind : 'poll';
  if (!question) return null;
  if (kind === 'ack') return { question, kind, options: [{ id: 'o1', text: POLL_ACK_TEXT }], closed: false, votes: {} };
  if (!Array.isArray(o.options)) return null;
  const max = kind === 'date' ? POLL_MAX_DATES : POLL_MAX_OPTIONS;
  const seen = new Set<string>();
  const options: PollOpt[] = [];
  for (const raw of o.options) {
    const text = pollText(raw, POLL_MAX_OPTION);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    options.push({ id: `o${options.length + 1}`, text });
    if (options.length >= max) break;
  }
  return options.length >= POLL_MIN_OPTIONS ? { question, ...(kind === 'date' ? { kind } : {}), options, closed: false, votes: {} } : null;
}
const pollPicks = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** Nombre de votes par choix (les votes pour un choix qui n'existe plus ne comptent pas ; une personne compte une fois par choix). */
function pollCounts(poll: { options: PollOpt[]; votes?: Record<string, string | string[]> }): Record<string, number> {
  const c: Record<string, number> = {};
  for (const o of poll.options) c[o.id] = 0;
  for (const v of Object.values(poll.votes || {})) for (const id of new Set(pollPicks(v))) if (id in c) c[id]++;
  return c;
}
/** Voter : sondage simple = un autre choix remplace le vote, le même choix le retire. Choix de date et « J'ai lu » = chaque choix s'ajoute ou se retire. Refusé si le sondage est clos. */
function pollApplyVote(poll: PollStored, userId: string, optionId: string): { ok: true; poll: PollStored } | { ok: false; error: string } {
  if (poll.closed) return { ok: false, error: poll.kind === 'ack' ? 'Cette confirmation de lecture est close.' : 'Ce sondage est clos.' };
  if (!poll.options.some(o => o.id === optionId)) return { ok: false, error: 'Choix inconnu.' };
  const votes = { ...(poll.votes || {}) };
  if (!(userId in votes) && Object.keys(votes).length >= POLL_MAX_VOTES) return { ok: false, error: 'Trop de votes sur ce sondage.' };
  if (pollMulti(poll)) {
    const mine = new Set(pollPicks(votes[userId]));
    if (mine.has(optionId)) mine.delete(optionId); else mine.add(optionId);
    const list = poll.options.map(o => o.id).filter(id => mine.has(id));
    if (list.length) votes[userId] = list; else delete votes[userId];
  } else if (votes[userId] === optionId) delete votes[userId];
  else votes[userId] = optionId;
  return { ok: true, poll: { ...poll, votes } };
}
/** Ce que voit chacun : le responsable reçoit aussi qui a voté quoi ; les autres, seulement les comptes et leur propre vote. */
function pollView(poll: PollStored, userId: string, isAdmin: boolean): Record<string, unknown> {
  const base = { question: poll.question, ...(poll.kind === 'date' || poll.kind === 'ack' ? { kind: poll.kind } : {}), options: poll.options, closed: !!poll.closed, counts: pollCounts(poll) };
  if (isAdmin) return { ...base, votes: { ...(poll.votes || {}) } };
  const mine = poll.votes ? poll.votes[userId] : undefined;
  return { ...base, ...(typeof mine === 'string' || Array.isArray(mine) ? { my: mine } : {}) };
}
// ===== END POLL =====
// Ce que chacun reçoit d'une publication : un sondage n'expose jamais QUI a voté quoi, sauf au responsable.
const viewNews = (d: any, me: any): any => (d && d.poll ? { ...d, poll: pollView(d.poll, String(me?.id || ''), me?.role === 'admin') } : d);

async function newsAction(kind: 'react' | 'comment' | 'comment-delete' | 'comment-react' | 'share' | 'vote' | 'poll-close', req: any, res: any, me: any) {
  const { id, text, commentId, files, emoji, parentId, replyToName, option, closed } = req.body || {};
  if (typeof id !== 'string' || !id) return res.status(400).json({ error: 'Publication inconnue.' });
  if (kind === 'poll-close' && me.role !== 'admin') return res.status(403).json({ error: 'Réservé au responsable.' });
  const { data: row } = await sb.from(T.news).select('data').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: 'Publication introuvable.' });
  let newComment: any = null, newParent: any = null; // pour prévenir après l'enregistrement
  const d: any = {
    ...row.data,
    loves: Array.isArray(row.data.loves) ? [...row.data.loves] : [],
    comments: Array.isArray(row.data.comments) ? [...row.data.comments] : [],
    shares: Number(row.data.shares) || 0,
  };
  if (d.status && d.status !== 'published') return res.status(400).json({ error: 'Cette publication n’est pas encore validée.' });
  if (!canSeeNews(d, me)) return res.status(404).json({ error: 'Publication introuvable.' }); // hors public : comme si elle n'existait pas
  if (kind === 'vote' || kind === 'poll-close') {
    if (!d.poll) return res.status(400).json({ error: 'Cette publication n\'a pas de sondage.' });
    if (kind === 'vote') {
      const r = pollApplyVote(d.poll, String(me.id), String(option ?? ''));
      if (!r.ok) return res.status(400).json({ error: r.error });
      d.poll = r.poll;
    } else d.poll = { ...d.poll, closed: closed === true };
  } else if (kind === 'react') {
    d.loves = d.loves.includes(me.id) ? d.loves.filter((x: string) => x !== me.id) : [...d.loves, me.id];
  } else if (kind === 'comment') {
    const clean = String(text || '').trim().slice(0, NEWS_MAX_COMMENT);
    const cf = cleanFiles(files, me.id);
    if (!clean && !cf.length) return res.status(400).json({ error: 'Écris un commentaire ou joins un fichier.' });
    if (d.comments.length >= NEWS_MAX_COMMENTS) return res.status(400).json({ error: 'Trop de commentaires sur cette publication.' });
    // Réponse (comme Facebook) : 2 niveaux au plus. Répondre à une réponse se range sous le même commentaire de premier niveau.
    let parent: any = null;
    if (parentId !== undefined && parentId !== null && parentId !== '') {
      const target = d.comments.find((x: any) => x.id === String(parentId));
      if (!target) return res.status(404).json({ error: 'Le commentaire auquel tu réponds n\'existe plus.' });
      parent = target.parent_id ? d.comments.find((x: any) => x.id === target.parent_id) || target : target;
    }
    const replyName = String(replyToName ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
    d.comments.push({ id: `c-${Date.now()}-${randomBytes(3).toString('hex')}`, user_id: me.id, user_name: String(me.name || '').slice(0, 80), role: me.role, text: clean, ...(cf.length ? { files: cf } : {}), ...(parent ? { parent_id: parent.id, ...(replyName ? { reply_to_name: replyName } : {}) } : {}), created_at: new Date().toISOString() });
    newComment = d.comments[d.comments.length - 1]; newParent = parent;
  } else if (kind === 'comment-react') {
    if (!REACTION_EMOJIS.includes(String(emoji))) return res.status(400).json({ error: 'Réaction inconnue.' });
    const idx = d.comments.findIndex((x: any) => x.id === commentId);
    if (idx < 0) return res.status(404).json({ error: 'Commentaire introuvable.' });
    const c = { ...d.comments[idx] };
    const rx: Record<string, string[]> = {};
    for (const e of REACTION_EMOJIS) {
      const others = ((c.reactions || {})[e] || []).filter((x: string) => x !== me.id);
      const had = ((c.reactions || {})[e] || []).includes(me.id);
      const list = e === emoji ? (had ? others : [...others, me.id]) : others; // même emoji = retirer ; autre emoji = remplacer
      if (list.length) rx[e] = list.slice(0, 60);
    }
    if (Object.keys(rx).length) c.reactions = rx; else delete c.reactions;
    d.comments = d.comments.map((x: any, i: number) => (i === idx ? c : x));
  } else if (kind === 'comment-delete') {
    const c = d.comments.find((x: any) => x.id === commentId);
    if (!c) return res.status(404).json({ error: 'Commentaire introuvable.' });
    if (me.role !== 'admin' && c.user_id !== me.id) return res.status(403).json({ error: 'Tu ne peux pas supprimer ce commentaire.' });
    const gone = d.comments.filter((x: any) => x.id === commentId || x.parent_id === commentId); // un commentaire part avec ses réponses
    for (const g of gone) await dropFiles(Array.isArray(g.files) ? g.files : []);
    d.comments = d.comments.filter((x: any) => x.id !== commentId && x.parent_id !== commentId);
  } else {
    d.shares += 1;
  }
  await sb.from(T.news).upsert({ id, data: d, updated_at: new Date().toISOString() });
  if (newComment) await later(pushNewsComment(d, newComment, newParent, me));
  return res.json({ ok: true, news: viewNews(d, me) });
}

// L'employé propose une publication : elle reste « en attente » jusqu'à la décision du responsable
async function newsPolicy(): Promise<any> {
  const { data: st } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
  return cleanNewsPolicy((st?.data as any)?.news_publish);
}
async function newsSubmit(req: any, res: any, me: any) {
  if (me.role === 'admin') return res.status(403).json({ error: 'Le responsable publie directement.' });
  const mode = publishModeFor(me.role, await newsPolicy(), me.id);
  if (mode === 'off') return res.status(403).json({ error: 'Le responsable n’a pas autorisé ton rôle à publier.' });
  const b = req.body || {};
  const text = String(b.text || '').trim().slice(0, NEWS_MAX_TEXT);
  const files = cleanFiles(b.files, me.id);
  if (!text && !files.length) return res.status(400).json({ error: 'Écris un texte ou joins un fichier.' });
  if (mode === 'review') {
    const { count } = await sb.from(T.news).select('id', { count: 'exact', head: true }).eq('data->>author_id', me.id).eq('data->>status', 'pending');
    if ((count || 0) >= NEWS_MAX_PENDING) return res.status(400).json({ error: `Tu as déjà ${NEWS_MAX_PENDING} publications en attente. Attends la décision du responsable.` });
  }
  const now = new Date().toISOString();
  const id = `news-${Date.now()}-${randomBytes(3).toString('hex')}`;
  const aud = pickAudience(b.audience, b.audience_users); // audience: pickAudience( rôles entiers + personnes choisies, nettoyés avant d'être gardés
  const d = {
    id, author_id: me.id, author_name: String(me.name || '').slice(0, 80), author_role: me.role === 'employee' ? 'employee' : me.role,
    title: String(b.title || '').trim().slice(0, 120), text, created_at: now, submitted_at: now, pinned: false, status: mode === 'direct' ? 'published' : 'pending',
    ...aud,
    files, loves: [], comments: [], shares: 0,
  };
  await sb.from(T.news).upsert({ id, data: d, updated_at: now });
  await later(d.status === 'published' ? pushNewsNew(d) : pushAdmins('validations', notifyText('news_pending', { name: d.author_name }), `news_pend:${id}`.slice(0, 60), { go: 'feed', nav: `news:${id}` }));
  return res.json({ ok: true, news: viewNews(d, me) });
}

// L'auteur modifie sa publication déjà publiée (texte, titre, public) si le responsable l'a autorisé. Les fichiers, réactions et commentaires ne changent jamais ici.
async function newsEdit(req: any, res: any, me: any) {
  const { id } = req.body || {};
  if (typeof id !== 'string' || !id) return res.status(400).json({ error: 'Publication inconnue.' });
  const { data: row } = await sb.from(T.news).select('data').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: 'Publication introuvable.' });
  if (!canEditNews(row.data, me, await newsPolicy())) return res.status(403).json({ error: 'Tu ne peux pas modifier cette publication.' });
  const b = req.body || {};
  const text = String(b.text ?? row.data.text ?? '').trim().slice(0, NEWS_MAX_TEXT);
  const oldFiles: any[] = Array.isArray(row.data.files) ? row.data.files : [];
  // Fichiers : `files` absent = on garde ; sinon la liste envoyée décide. Un fichier déjà là se garde par son adresse ; un nouveau doit avoir été envoyé par la personne qui modifie. Les fichiers retirés sont supprimés pour de bon.
  let files = oldFiles;
  if (Array.isArray(b.files)) {
    const have = new Map(oldFiles.map((f: any) => [String(f?.url), f]));
    files = [];
    for (const f of b.files as any[]) {
      const old = f && have.get(String(f.url));
      if (old) { if (!files.includes(old)) files.push(old); continue; }
      files.push(...cleanFiles([f], me.id));
      if (files.length >= NEWS_MAX_FILES) break;
    }
    files = files.slice(0, NEWS_MAX_FILES);
  }
  if (!text && !files.length) return res.status(400).json({ error: 'Écris un texte ou garde un fichier.' });
  const now = new Date().toISOString();
  const keepAud = b.audience === undefined && b.audience_users === undefined;
  const aud = keepAud ? pickAudience(row.data.audience, row.data.audience_users) : pickAudience(b.audience, b.audience_users);
  const { audience: _old, audience_users: _oldU, ...rest } = row.data;
  const d: any = { ...rest, title: String(b.title ?? row.data.title ?? '').trim().slice(0, 120), text, files, edited_at: now, ...aud };
  await sb.from(T.news).upsert({ id, data: d, updated_at: now });
  const kept = new Set(files.map((f: any) => String(f?.url)));
  const gone = oldFiles.filter((f: any) => !kept.has(String(f?.url)));
  if (gone.length) await dropFiles(gone);
  return res.json({ ok: true, news: viewNews(d, me) });
}

// L'auteur supprime sa publication déjà publiée (même droit que la modification) : la publication, ses commentaires et tous ses fichiers disparaissent
async function newsDelete(req: any, res: any, me: any) {
  const { id } = req.body || {};
  if (typeof id !== 'string' || !id) return res.status(400).json({ error: 'Publication inconnue.' });
  const { data: row } = await sb.from(T.news).select('data').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: 'Publication introuvable.' });
  if (!canEditNews(row.data, me, await newsPolicy())) return res.status(403).json({ error: 'Tu ne peux pas supprimer cette publication.' });
  await dropFiles(newsFilesOf(row.data));
  await sb.from(T.news).delete().eq('id', id);
  return res.json({ ok: true, deleted: id });
}

// ===== Stories (24 h) : table df_stories, hors de T (jamais écrite par la synchro). Photo ou texte sur fond de couleur. Public : mêmes règles que les publications (canSeeNews). Seuls l'auteur et le responsable voient QUI l'a vue. =====
const STORIES = "df_stories";
const STORY_TTL_MS = 24 * 3600 * 1000;
const STORY_MAX_TEXT = 280;
const STORY_MAX_ACTIVE = 10; // stories actives par personne
const STORY_MAX_VIEWERS = 500;
const STORY_BG = ['#0f766e', '#1d4ed8', '#7c3aed', '#be123c', '#c2410c', '#15803d', '#334155', '#a16207'];
const storyView = (d: any, me: any): any => {
  if (!d || typeof d !== 'object') return null;
  if (new Date(d.expires_at).getTime() <= Date.now()) return null;
  if (!canSeeNews({ author_id: d.author_id, audience: d.audience, audience_users: d.audience_users }, me)) return null;
  const mine = d.author_id === me.id;
  const viewers = d.viewers && typeof d.viewers === 'object' ? d.viewers : {};
  return {
    id: d.id, author_id: d.author_id, author_name: d.author_name, author_role: d.author_role, kind: d.kind, text: d.text || '', bg: d.bg, file: d.file || null,
    created_at: d.created_at, expires_at: d.expires_at, seen: mine || !!viewers[me.id], audience: d.audience, audience_users: d.audience_users,
    ...(mine || me.role === 'admin' ? { viewers: Object.entries(viewers).map(([id, v]: [string, any]) => ({ id, name: String(v?.name || ''), at: String(v?.at || '') })).sort((a, b) => (a.at < b.at ? 1 : -1)) } : {}),
  };
};
async function storyPurge() {
  const { data: old } = await sb.from(STORIES).select('id,data').lt('data->>expires_at', new Date().toISOString()).limit(100);
  if (!old || !old.length) return;
  await dropFiles(old.flatMap((r: any) => (r.data?.file ? [r.data.file] : [])));
  await sb.from(STORIES).delete().in('id', old.map((r: any) => r.id));
}
async function storyList(_req: any, res: any, me: any) {
  await storyPurge().catch((e: any) => console.error('story purge:', e));
  const { data: rows } = await sb.from(STORIES).select('data').order('updated_at', { ascending: true }).limit(400);
  const stories = (rows || []).map((r: any) => storyView(r.data, me)).filter((x: any) => !!x).sort((a: any, b: any) => (a.created_at < b.created_at ? -1 : 1));
  return res.json({ ok: true, stories, can_post: canPostStory(me, await newsPolicy()) });
}
async function storyCreate(req: any, res: any, me: any) {
  if (!canPostStory(me, await newsPolicy())) return res.status(403).json({ error: 'Le responsable ne t’a pas autorisé à publier une story.' });
  const b = req.body || {};
  const kind = b.kind === 'photo' ? 'photo' : 'text';
  const text = String(b.text || '').trim().slice(0, STORY_MAX_TEXT);
  let file: any = null;
  if (kind === 'photo') {
    file = cleanFiles(b.files, me.id).find(f => f.kind === 'image') || null;
    if (!file) return res.status(400).json({ error: 'Ajoute une photo.' });
  } else if (!text) return res.status(400).json({ error: 'Écris un texte.' });
  const { count } = await sb.from(STORIES).select('id', { count: 'exact', head: true }).eq('data->>author_id', me.id).gt('data->>expires_at', new Date().toISOString());
  if ((count || 0) >= STORY_MAX_ACTIVE) return res.status(400).json({ error: `Tu as déjà ${STORY_MAX_ACTIVE} stories actives. Attends qu’elles disparaissent ou supprime-en une.` });
  const now = Date.now();
  const id = `story-${now}-${randomBytes(3).toString('hex')}`;
  const d = {
    id, author_id: me.id, author_name: String(me.name || '').slice(0, 80), author_role: me.role, kind, text, bg: STORY_BG.includes(b.bg) ? b.bg : STORY_BG[0],
    ...(file ? { file } : {}), ...pickAudience(b.audience, b.audience_users),
    created_at: new Date(now).toISOString(), expires_at: new Date(now + STORY_TTL_MS).toISOString(), viewers: {},
  };
  await sb.from(STORIES).upsert({ id, data: d, updated_at: new Date().toISOString() });
  return res.json({ ok: true, story: storyView(d, me) });
}
async function storySeen(req: any, res: any, me: any) {
  const id = String((req.body || {}).id || '');
  if (!id) return res.status(400).json({ error: 'Story inconnue.' });
  const { data: row } = await sb.from(STORIES).select('data').eq('id', id).maybeSingle();
  const d: any = row?.data;
  if (!storyView(d, me)) return res.status(404).json({ error: 'Story introuvable.' });
  const viewers = d.viewers && typeof d.viewers === 'object' ? d.viewers : {};
  if (d.author_id !== me.id && !viewers[me.id] && Object.keys(viewers).length < STORY_MAX_VIEWERS) {
    viewers[me.id] = { name: String(me.name || '').slice(0, 80), at: new Date().toISOString() };
    await sb.from(STORIES).update({ data: { ...d, viewers } }).eq('id', id);
  }
  return res.json({ ok: true });
}
async function storyDelete(req: any, res: any, me: any) {
  const id = String((req.body || {}).id || '');
  const { data: row } = await sb.from(STORIES).select('data').eq('id', id).maybeSingle();
  const d: any = row?.data;
  if (!d) return res.status(404).json({ error: 'Story introuvable.' });
  if (d.author_id !== me.id && me.role !== 'admin') return res.status(403).json({ error: 'Tu ne peux pas supprimer cette story.' });
  if (d.file) await dropFiles([d.file]);
  await sb.from(STORIES).delete().eq('id', id);
  return res.json({ ok: true, deleted: id });
}

// Le responsable valide ou refuse (motif obligatoire au refus ; les fichiers d'une publication refusée sont supprimés)
async function newsDecision(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé au responsable.' });
  const { id, decision, reason } = req.body || {};
  if (typeof id !== 'string' || !id) return res.status(400).json({ error: 'Publication inconnue.' });
  const { data: row } = await sb.from(T.news).select('data').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: 'Publication introuvable.' });
  const d: any = { ...row.data };
  if (d.status !== 'pending') return res.status(400).json({ error: 'Cette publication n’est plus en attente.' });
  const now = new Date().toISOString();
  if (decision === 'approve') {
    d.status = 'published';
    d.created_at = now; // elle remonte en haut du fil à la validation
    delete d.reject_reason;
  } else if (decision === 'reject') {
    const r = String(reason || '').trim().slice(0, 300);
    if (r.length < 3) return res.status(400).json({ error: REASON_ERR });
    d.status = 'rejected';
    d.reject_reason = r;
    d.pinned = false;
    d.files_removed = Array.isArray(d.files) ? d.files.length : 0;
    await dropFiles(Array.isArray(d.files) ? d.files : []);
    d.files = [];
  } else {
    return res.status(400).json({ error: 'Décision invalide.' });
  }
  await sb.from(T.news).upsert({ id, data: d, updated_at: now });
  await later(decision === 'approve' ? Promise.all([pushNewsNew(d), pushNewsDecision(d, true)]) : pushNewsDecision(d, false));
  return res.json({ ok: true, news: viewNews(d, me) });
}

// L'auteur retire sa publication tant qu'elle n'est pas validée (en attente ou refusée)
async function newsWithdraw(req: any, res: any, me: any) {
  const { id } = req.body || {};
  if (typeof id !== 'string' || !id) return res.status(400).json({ error: 'Publication inconnue.' });
  const { data: row } = await sb.from(T.news).select('data').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: 'Publication introuvable.' });
  if (row.data.author_id !== me.id) return res.status(403).json({ error: 'Ce n’est pas ta publication.' });
  if (row.data.status !== 'pending' && row.data.status !== 'rejected') return res.status(400).json({ error: 'Cette publication est déjà publiée.' });
  await dropFiles(newsFilesOf(row.data));
  await sb.from(T.news).delete().eq('id', id);
  return res.json({ ok: true, deleted: id });
}

// ---------- routeur ----------
// ---------- notifications push (M6.4) ----------
const PUSH_SUBS = "df_push_subs";
const PUSH_LOG = "df_push_log";
const PUSH_SUBJECT = `https://github.com/${SITE.githubRepo}`; // adresse de contact exigée par le standard VAPID (pas d'email personnel)
const PUSH_MAX_SUBS = 5;
let pushKeysCache: { pub: string; priv: string } | null = null;
const okKey = (pub: unknown, priv: unknown) => typeof pub === 'string' && typeof priv === 'string' && b64uDec(pub).length === 65 && b64uDec(priv).length === 32;
// Clés VAPID : créées la première fois, rangées dans le coffre-fort, jamais écrites dans GitHub.
async function pushKeys(): Promise<{ pub: string; priv: string } | null> {
  if (pushKeysCache) return pushKeysCache;
  const read = async () => {
    const [p, k] = await Promise.all([sb.rpc('df_push_get_secret', { secret_name: 'push_vapid_public' }), sb.rpc('df_push_get_secret', { secret_name: 'push_vapid_private' })]);
    return okKey(p.data, k.data) ? { pub: String(p.data), priv: String(k.data) } : null;
  };
  let keys = await read();
  if (!keys) {
    const g = await generateVapidKeys();
    const a = await sb.rpc('df_push_set_secret', { secret_name: 'push_vapid_private', secret_value: g.privateKey });
    const b = await sb.rpc('df_push_set_secret', { secret_name: 'push_vapid_public', secret_value: g.publicKey });
    if (a.error || b.error) { console.error('push keys vault error:', a.error || b.error); return null; }
    for (let i = 0; i < 4 && !keys; i++) { keys = await read(); if (!keys) await new Promise(r => setTimeout(r, 300)); }
  }
  if (keys) pushKeysCache = keys;
  return keys;
}
const subId = (endpoint: string) => 's_' + createHash('sha256').update(endpoint).digest('hex').slice(0, 40);

// Envoie une notification à un appareil. 'ok' | 'gone' (abonnement mort : à supprimer) | 'fail'
async function pushOne(sub: any, payload: unknown, keys: { pub: string; priv: string }, urgency: 'normal' | 'high' = 'normal'): Promise<'ok' | 'gone' | 'fail'> {
  // Un 2e essai après une courte pause si le service du téléphone est occupé (429), en panne (5xx) ou injoignable : une notification perdue pour une erreur passagère
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const body = await encryptPush(b64uDec(sub.p256dh), b64uDec(sub.auth), utf8(JSON.stringify(payload)));
      const r = await fetch(sub.endpoint, {
        method: 'POST',
        headers: { Authorization: await vapidHeader(sub.endpoint, PUSH_SUBJECT, keys.pub, keys.priv, Math.floor(Date.now() / 1000)), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: urgency },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (r.status === 404 || r.status === 410) return 'gone';
      if (r.ok) return 'ok';
      console.error('push refused:', r.status, 'try', attempt + 1, 'host', (() => { try { return new URL(sub.endpoint).host; } catch { return '?'; } })());
      if (r.status !== 429 && r.status < 500) return 'fail'; // 400/401/403… : réessayer ne change rien
    } catch (e) { console.error('push error:', String((e as any)?.message || e).slice(0, 120), 'try', attempt + 1); }
    if (attempt === 0) await new Promise(r => setTimeout(r, 700));
  }
  return 'fail';
}
// Prévient des personnes (tous leurs appareils). Rend le nombre d'envois réussis ; ne plante jamais.
async function pushTo(userIds: string[], text: PushText, tag: string, link?: DeepLink, cat?: PushCat): Promise<number> {
  try {
    const ids = [...new Set(userIds.map(String))];
    if (!ids.length) return 0;
    const keys = await pushKeys();
    if (!keys) return 0;
    const { data: rows } = await sb.from(PUSH_SUBS).select('id,data').in('data->>user_id', ids);
    const subs = ((rows || []) as any[]).filter(r => !(cat && Array.isArray(r.data?.off) && r.data.off.includes(cat))); // la catégorie coupée sur cet appareil n'y arrive pas
    const results = await Promise.all(subs.map(async (r) => ({ id: r.id, res: await pushOne(r.data, { fr: text.fr, en: text.en, url: link ? deepLinkUrl(link) : '/', tag }, keys, /^(msg|mission)/.test(tag) ? 'high' : 'normal') })));
    const dead = results.filter(x => x.res === 'gone').map(x => x.id);
    if (dead.length) await sb.from(PUSH_SUBS).delete().in('id', dead);
    return results.filter(x => x.res === 'ok').length;
  } catch (e) { console.error('pushTo error:', String((e as any)?.message || e).slice(0, 120)); return 0; }
}
// Prévient tous les responsables (leurs appareils où la catégorie n'est pas coupée)
async function pushAdmins(cat: PushCat, text: PushText, tag: string, link: DeepLink): Promise<number> {
  const { data: us } = await sb.from(T.users).select('id').eq('data->>role', 'admin');
  return await pushTo((us || []).map((r: any) => String(r.id)), text, tag, link, cat);
}
// Message reçu : le destinataire, ou tout le monde sauf l'auteur pour le groupe général (comme la cloche) ; le texte du message n'est jamais envoyé
async function pushMessage(m: any): Promise<number> {
  const group = !m.recipient_id || m.recipient_id === 'all';
  let ids: string[] = [];
  if (Array.isArray(m.visible_to) && m.visible_to.length) ids = m.visible_to.map(String).filter((x: string) => x !== String(m.sender_id)); // « visible seulement par X » : seuls ceux-là sont notifiés
  else if (group) { const { data: us } = await sb.from(T.users).select('id,data'); ids = (us || []).filter((r: any) => String(r.id) !== String(m.sender_id) && r.data?.status !== 'blocked').map((r: any) => String(r.id)); }
  else if (String(m.recipient_id) !== String(m.sender_id)) ids = [String(m.recipient_id)];
  return await pushTo(ids, notifyText('message', { name: m.sender_name, group }), `msg:${m.id}`.slice(0, 60), { go: 'chat', thread: group ? 'all' : String(m.sender_id) }, 'messages');
}
// Publications (Actualités) : le titre et le texte ne sont jamais envoyés (un push s'affiche sur l'écran verrouillé), seulement qui et quoi.
// Nouvelle publication en ligne : toutes les personnes qui ont le droit de la voir (même règle que le fil : canSeeNews), sauf l'auteur et les comptes bloqués
async function pushNewsNew(d: any): Promise<number> {
  try {
    const { data: us } = await sb.from(T.users).select('id,data');
    const ids = (us || []).filter((r: any) => String(r.id) !== String(d.author_id) && r.data?.status !== 'blocked' && canSeeNews(d, { id: String(r.id), role: r.data?.role })).map((r: any) => String(r.id));
    return await pushTo(ids, notifyText('news_new', { name: d.author_name }), `news_new:${d.id}`.slice(0, 60), { go: 'feed', nav: `news:${d.id}` }, 'news');
  } catch (e) { console.error('pushNewsNew error:', String((e as any)?.message || e).slice(0, 120)); return 0; }
}
// Décision du responsable : l'auteur apprend que sa publication est validée ou refusée (avec le motif)
async function pushNewsDecision(d: any, approved: boolean): Promise<number> {
  if (!d?.author_id) return 0;
  return await pushTo([String(d.author_id)], notifyText(approved ? 'news_ok' : 'news_no', { reason: d.reject_reason }), `news_dec:${d.id}`.slice(0, 60), { go: 'feed', nav: `news:${d.id}` }, 'news');
}
// Nouveau commentaire : celui à qui on répond reçoit « réponse » ; l'auteur de la publication reçoit « commentaire » (une seule fois, jamais pour son propre commentaire)
async function pushNewsComment(d: any, c: any, parent: any, me: any): Promise<number> {
  const link = { go: 'feed', nav: `news:${d.id}` };
  const replyTo = parent && parent.user_id && String(parent.user_id) !== String(me.id) ? String(parent.user_id) : '';
  let sent = 0;
  if (replyTo) sent += await pushTo([replyTo], notifyText('news_reply', { name: me.name }), `news_reply:${c.id}`.slice(0, 60), link, 'news');
  const author = String(d.author_id || '');
  if (author && author !== String(me.id) && author !== replyTo) sent += await pushTo([author], notifyText('news_comment', { name: me.name }), `news_comment:${c.id}`.slice(0, 60), link, 'news');
  return sent;
}
// Un résultat envoyé « en arrière-plan » quand c'est possible, pour ne pas ralentir la réponse
function later(p: Promise<unknown>): Promise<unknown> { const rt = (globalThis as any).EdgeRuntime; if (rt && typeof rt.waitUntil === 'function') { rt.waitUntil(p); return Promise.resolve(); } return p; }
// Changement de statut d'une session par le responsable → notification de l'opérateur
function pushKindFor(before: unknown, after: unknown): PushKind | null {
  if (before === 'pending_start' && after === 'active') return 'start_ok';
  if (before === 'pending_end' && after === 'completed') return 'end_ok';
  if ((before === 'pending_start' || before === 'pending_end') && after === 'rejected') return 'refused';
  return null;
}

// ===== BEGIN PREFS (copie de src/utils/prefsRules.ts) =====
const PREF_NAMES = ['theme', 'lang', 'font', 'sound', 'sidebar', 'stats_gran', 'stock_space', 'health_notif', 'watch', 'chat_hidden', 'chat_archived', 'chat_pinthreads', 'chat_seen', 'availability', 'ai_optin', 'nav_mode'];
const PREF_MAX_LEN = 6000;
const PREF_BIG: Record<string, number> = { chat_hidden: 60000, chat_seen: 20000, chat_archived: 12000 }; // listes plus longues : messages supprimés pour moi, dernières lectures, conversations cachées
/** Ne garde que les réglages connus avec une valeur texte courte ; null = effacer. Tout le reste est ignoré. */
function cleanPrefs(input: unknown): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const name of PREF_NAMES) {
    if (!Object.prototype.hasOwnProperty.call(input, name)) continue;
    const v = (input as Record<string, unknown>)[name];
    if (v === null) out[name] = null;
    else if (typeof v === 'string' && v.length <= (PREF_BIG[name] || PREF_MAX_LEN)) out[name] = v;
  }
  return out;
}
// ===== END PREFS =====
const PREFS = "df_prefs";
// Réglages du compte : lecture (chaque personne ne voit que les siens)
async function prefsGetRoute(_req: any, res: any, me: any) {
  const { data: row } = await sb.from(PREFS).select('data').eq('id', String(me.id)).maybeSingle();
  return res.json({ prefs: cleanPrefs((row as any)?.data) });
}
// Réglages du compte : écriture { changes: { nom: valeur | null } } ; fusionne avec l'existant
async function prefsSetRoute(req: any, res: any, me: any) {
  const changes = cleanPrefs(req.body?.changes);
  if (!Object.keys(changes).length) return res.json({ ok: true, prefs: {} });
  const id = String(me.id);
  const { data: row } = await sb.from(PREFS).select('data').eq('id', id).maybeSingle();
  const next: Record<string, string> = { ...(cleanPrefs((row as any)?.data) as Record<string, string>) };
  for (const [k, v] of Object.entries(changes)) { if (v === null) delete next[k]; else next[k] = v; }
  await sb.from(PREFS).upsert({ id, data: next, updated_at: new Date().toISOString() });
  return res.json({ ok: true, prefs: next });
}

async function pushKeyRoute(_req: any, res: any, _me: any) {
  const k = await pushKeys();
  if (!k) return res.status(503).json({ error: 'Notifications indisponibles pour le moment.' });
  return res.json({ key: k.pub });
}
async function pushSubscribeRoute(req: any, res: any, me: any) {
  const sub = cleanPushSubscription(req.body?.subscription);
  if (!sub) return res.status(400).json({ error: 'Abonnement invalide.' });
  const id = subId(sub.endpoint);
  const { data: mine } = await sb.from(PUSH_SUBS).select('id').eq('data->>user_id', me.id);
  if ((mine || []).filter((r: any) => r.id !== id).length >= PUSH_MAX_SUBS) return res.status(400).json({ error: `${PUSH_MAX_SUBS} appareils au maximum. Désactive les notifications sur un autre appareil.` });
  const { data: prev } = await sb.from(PUSH_SUBS).select('data').eq('id', id).maybeSingle();
  const off = cleanPushOff((prev as any)?.data?.off); // se réabonner ne remet pas les interrupteurs à zéro
  await sb.from(PUSH_SUBS).upsert({ id, data: { user_id: me.id, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, created: new Date().toISOString(), ...(off.length ? { off } : {}) }, updated_at: new Date().toISOString() });
  return res.json({ ok: true });
}
// Interrupteurs par catégorie, appareil par appareil : { endpoint, off? } ; sans « off » on lit seulement ; l'appareil doit appartenir à la personne
async function pushPrefsRoute(req: any, res: any, me: any) {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
  if (!endpoint || endpoint.length > 2000) return res.status(400).json({ error: 'Appareil invalide.' });
  const id = subId(endpoint);
  const { data: row } = await sb.from(PUSH_SUBS).select('data').eq('id', id).maybeSingle();
  if (!row || (row as any).data?.user_id !== me.id) return res.status(404).json({ error: 'Appareil inconnu.' });
  if (req.body?.off === undefined) return res.json({ ok: true, off: cleanPushOff((row as any).data?.off) });
  const off = cleanPushOff(req.body.off);
  const next = { ...(row as any).data }; delete next.off; if (off.length) next.off = off;
  await sb.from(PUSH_SUBS).upsert({ id, data: next, updated_at: new Date().toISOString() });
  return res.json({ ok: true, off });
}
async function pushUnsubscribeRoute(req: any, res: any, me: any) {
  const ep = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim().slice(0, 600) : '';
  if (!ep) return res.status(400).json({ error: 'Abonnement invalide.' });
  await sb.from(PUSH_SUBS).delete().eq('id', subId(ep)).eq('data->>user_id', me.id);
  return res.json({ ok: true });
}
async function pushTestRoute(_req: any, res: any, me: any) {
  const n = await pushTo([me.id], { fr: { title: 'Notifications actives', body: 'Tu recevras ici les validations et les échéances de tes missions.' }, en: { title: 'Notifications on', body: 'You will get mission approvals and deadlines here.' } }, 'test');
  return res.json({ ok: true, sent: n });
}
// Appelée toutes les 15 minutes par la base (pg_cron), avec un secret : rappels d'échéance, jamais deux fois.
// Missions récurrentes (M15.1) : appelée toutes les 15 min par la tâche planifiée « df-recurring-due » (même secret que push-due).
// Crée les missions dont l'heure vient de passer. L'identifiant est calculé (règle + date) : une mission déjà créée n'est jamais recréée ni écrasée. Ne supprime rien.
async function recurringDue(request: Request, res: any) {
  const given = request.headers.get('x-cron-secret') || '';
  const { data: want } = await sb.rpc('df_push_get_secret', { secret_name: 'push_cron_secret' });
  const a = Buffer.from(given), b = Buffer.from(String(want || ''));
  if (!want || a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'refusé' });
  const st: any = await getSettings();
  const rules = cleanRecurring(st?.recurring_missions);
  const due = dueOccurrences(rules, Date.now());
  if (!due.length) return res.json({ due: 0, created: 0 });
  const { data: cs, error: ce } = await sb.from(T.contracts).select('id,data');
  if (ce) return res.status(500).json({ error: 'lecture impossible' });
  const existingIds = new Set((cs || []).map((r: any) => String(r.id)));
  const used = new Set((cs || []).map((r: any) => Number(r.data?.post_number)));
  const reward = Math.round(Number(st?.price_per_mission) || 0);
  let created = 0, failed = 0;
  for (const o of due) {
    if (existingIds.has(o.id)) continue;
    let n = 1; while (used.has(n)) n++;
    const rec = buildContract(o.rule, o.date, n, reward);
    const { error } = await sb.from(T.contracts).upsert({ id: o.id, data: rec, updated_at: new Date().toISOString() }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) { failed++; continue; }
    existingIds.add(o.id); used.add(n); created++;
  }
  return res.json({ due: due.length, created, failed });
}

// Rapport automatique (M15.5). Table df_reports : absente de T (jamais écrite par la synchro), comme df_audit ; seulement ces routes.
const REPORTS = "df_reports";
// Appelée toutes les 15 min par la tâche planifiée « df-report-due » (même secret que push-due). Crée UNE fiche « en attente » pour la période finie
// (identifiant = période : une fiche déjà là n'est jamais recréée ni écrasée), prévient le responsable, puis garde les 24 plus récentes.
async function reportDue(request: Request, res: any) {
  const given = request.headers.get('x-cron-secret') || '';
  const { data: want } = await sb.rpc('df_push_get_secret', { secret_name: 'push_cron_secret' });
  const a = Buffer.from(given), b = Buffer.from(String(want || ''));
  if (!want || a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'refusé' });
  const st: any = await getSettings();
  const due = dueReport(cleanAutoReport(st?.auto_report), Date.now());
  if (!due) return res.json({ due: 0, created: 0 });
  const nowIso = new Date().toISOString();
  const checked = checkReportRecord({ id: due.id, status: 'pending', created_at: nowIso });
  if (!checked.ok) return res.status(500).json({ error: 'fiche non valide' });
  const { error } = await sb.from(REPORTS).insert({ id: due.id, data: checked.value, updated_at: nowIso });
  if (error) {
    if ((error as any).code === '23505') return res.json({ due: 1, created: 0 }); // déjà créée : rien à refaire, personne n'est prévenu deux fois
    return res.status(500).json({ error: 'écriture impossible' });
  }
  const { data: us } = await sb.from(T.users).select('id').eq('data->>role', 'admin');
  const sent = await pushTo((us || []).map((r: any) => String(r.id)), reportNotice(due), ('rep-' + due.id).slice(0, 60), { go: 'stats', tab: 'report' });
  const { data: all } = await sb.from(REPORTS).select('id');
  const old = reportsToPrune((all || []).map((r: any) => ({ id: String(r.id) })));
  if (old.length) await sb.from(REPORTS).delete().in('id', old);
  return res.json({ due: 1, created: 1, notified: sent, pruned: old.length });
}
// Liste des fiches (sans le texte, qui est gros), les plus récentes d'abord. Responsable seulement.
async function reportList(_req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const { data, error } = await sb.from(REPORTS).select('data').order('id', { ascending: false }).limit(60);
  if (error) return res.status(500).json({ error: "Les rapports ne sont pas disponibles (table df_reports absente ?)." });
  const rows = (data || []).map((r: any) => r.data).filter((d: any) => d && typeof d === 'object').map((d: any) => ({ id: d.id, kind: d.kind, start: d.start, end: d.end, status: d.status, created_at: d.created_at, frozen_at: d.frozen_at }));
  rows.sort((x: any, y: any) => String(y.end).localeCompare(String(x.end)) || String(y.id).localeCompare(String(x.id)));
  return res.json({ rows });
}
// Une fiche entière (avec son texte si elle est prête). Responsable seulement.
async function reportOpen(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const p = periodFromId(String((req.body || {}).id || ''));
  if (!p) return res.status(400).json({ error: 'Rapport inconnu.' });
  const { data, error } = await sb.from(REPORTS).select('data').eq('id', p.id).maybeSingle();
  if (error) return res.status(500).json({ error: 'Lecture impossible.' });
  if (!data) return res.status(404).json({ error: 'Rapport introuvable.' });
  return res.json({ record: data.data });
}
// Fige la copie : une fiche « en attente » devient « prête » avec le texte envoyé par le responsable. Une copie déjà figée ne change JAMAIS.
async function reportFreeze(req: any, res: any, me: any) {
  const no = adminOnly(res, me); if (no) return no;
  const b = req.body || {};
  const p = periodFromId(String(b.id || ''));
  if (!p) return res.status(400).json({ error: 'Rapport inconnu.' });
  const { data: row, error } = await sb.from(REPORTS).select('data').eq('id', p.id).maybeSingle();
  if (error) return res.status(500).json({ error: 'Lecture impossible.' });
  if (!row) return res.status(404).json({ error: 'Rapport introuvable.' });
  const cur = checkReportRecord(row.data);
  if (!cur.ok) return res.status(500).json({ error: 'Fiche illisible.' });
  if (cur.value.status === 'ready') return res.json({ record: cur.value, already: true }); // déjà figée : on rend celle qui existe
  const next = freezeReport(cur.value, b.html, new Date().toISOString());
  if (!next) return res.status(400).json({ error: 'Texte du rapport non valide.' });
  const ck = checkReportRecord(next);
  if (!ck.ok) return res.status(400).json({ error: 'Texte du rapport non valide.' });
  // Seulement si la fiche est encore « en attente » au moment de l'écriture : deux envois en même temps ne s'écrasent pas.
  const { data: saved, error: werr } = await sb.from(REPORTS).update({ data: ck.value, updated_at: ck.value.frozen_at }).eq('id', p.id).eq('data->>status', 'pending').select('data');
  if (werr) return res.status(500).json({ error: 'Écriture impossible.' });
  if (!saved || !saved.length) {
    const { data: again } = await sb.from(REPORTS).select('data').eq('id', p.id).maybeSingle();
    return res.json({ record: again?.data ?? ck.value, already: true });
  }
  return res.json({ record: ck.value, already: false });
}

// Alertes calculées (partie 2b), appelée par pushDue toutes les 15 min : stock par stockage, avance et validation en attente, factures en retard.
// Une alerte ne part qu'une fois par élément tant qu'il reste en alerte ; la clé est oubliée quand il va mieux. Les « Ignorer / Vérifié » de la Santé du site sont respectés.
async function pushAlertsJob(nowMs: number, adminIds: string[]): Promise<{ groups: number; sent: number }> {
  if (!adminIds.length) return { groups: 0, sent: 0 };
  const { data: subs } = await sb.from(PUSH_SUBS).select('id').in('data->>user_id', adminIds).limit(1);
  if (!subs || !subs.length) return { groups: 0, sent: 0 }; // aucun appareil de responsable abonné : rien à calculer
  const today = new Date(nowMs + 3 * 3600_000).toISOString().slice(0, 10); // le jour de Madagascar
  const [products, moves, st, advances, posts, invoices, cash, log] = await Promise.all([
    fetchAll((a, b) => sb.from(T.products).select('id, data').order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(T.stock).select('id, data').order('id', { ascending: true }).range(a, b)),
    sb.from(T.settings).select('data').eq('id', 'general').maybeSingle(),
    fetchAll((a, b) => sb.from(T.advances).select('id, data').eq('data->>status', 'pending').order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(T.posts).select('id, data').in('data->>status', ['pending_start', 'pending_end']).order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(T.invoices).select('id, data').eq('data->>status', 'issued').order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(T.cash).select('id, data').in('data->>kind', ['in', 'out']).not('data->>invoice_id', 'is', null).order('id', { ascending: true }).range(a, b)),
    fetchAll((a, b) => sb.from(PUSH_LOG).select('id').like('id', 'alert:%').order('id', { ascending: true }).range(a, b)),
  ]);
  const settings: any = (st as any)?.data?.data || {};
  const spaces = cleanStockSpaces(settings.stock_spaces) || [{ id: 'main', name: 'Stockage 1' }];
  const d = (r: any) => r.data;
  const plan = planAlertPush({ products: products.map(d).filter((p: any) => p && p.archived !== true), moves: moves.map(d), spaces, advances: advances.map(d), posts: posts.map(d), invoices: invoices.map(d), cash: cash.map(d) }, today, nowMs, (log || []).map((r: any) => String(r.id)), Array.isArray(settings.health_acks) ? settings.health_acks : []);
  const current = new Set(plan.current);
  const stale = (log || []).map((r: any) => String(r.id)).filter((id: string) => !current.has(id)); // l'élément va mieux : on oublie, il pourra repartir s'il retombe
  for (let i = 0; i < stale.length; i += 200) await sb.from(PUSH_LOG).delete().in('id', stale.slice(i, i + 200));
  let groups = 0, sent = 0;
  for (const s of plan.sends) {
    const n = await pushTo(adminIds, s.text, s.tag, s.link as DeepLink, s.cat);
    if (n <= 0) continue; // personne n'a pu la recevoir (catégorie coupée partout) : on réessaie au prochain passage
    const at = new Date().toISOString();
    await sb.from(PUSH_LOG).upsert(s.fresh.map(x => ({ id: x.key, data: { at, kind: s.kind }, updated_at: at })));
    groups++; sent += n;
  }
  return { groups, sent };
}

async function pushDue(request: Request, res: any) {
  const given = request.headers.get('x-cron-secret') || '';
  const { data: want } = await sb.rpc('df_push_get_secret', { secret_name: 'push_cron_secret' });
  const a = Buffer.from(given), b = Buffer.from(String(want || ''));
  if (!want || a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'refusé' });
  const nowMs = Date.now();
  const [{ data: cs }, { data: ps }, { data: us }] = await Promise.all([
    sb.from(T.contracts).select('data').not('data->>due_date', 'is', null),
    sb.from(T.posts).select('data').in('data->>status', ['active', 'pending_start']),
    sb.from(T.users).select('id,data').eq('data->>role', 'admin'),
  ]);
  const reminders = dueReminders((cs || []).map((r: any) => r.data), (ps || []).map((r: any) => r.data), nowMs);
  const adminIds = (us || []).map((r: any) => String(r.id));
  let sent = 0, done = 0;
  if (reminders.length) {
    const { data: seen } = await sb.from(PUSH_LOG).select('id').in('id', reminders.map(r => r.key));
    const seenSet = new Set((seen || []).map((r: any) => r.id));
    for (const r of reminders) {
      if (seenSet.has(r.key)) continue;
      const n = await pushTo([...r.user_ids, ...(r.admins ? adminIds : [])], pushText(r.kind, { post_number: r.post_number, title: r.title, due: r.due }), r.key.slice(0, 60), { go: 'grid', nav: `mission-${r.post_number}` }, 'missions');
      if (n > 0) { await sb.from(PUSH_LOG).upsert({ id: r.key, data: { at: new Date().toISOString(), kind: r.kind, sent: n }, updated_at: new Date().toISOString() }); sent += n; done++; }
    }
  }
  let alerts = { groups: 0, sent: 0 };
  try { alerts = await pushAlertsJob(nowMs, adminIds); } catch (e) { console.error('push-alerts', e); } // jamais bloquant : les rappels de missions sont déjà partis
  await sb.from(PUSH_LOG).delete().lt('updated_at', new Date(nowMs - 30 * 24 * 3600 * 1000).toISOString()).not('id', 'like', 'alert:%'); // le journal ne grossit pas (les clés d'alerte ne s'oublient que lorsque l'élément va mieux)
  return res.json({ ok: true, reminders: reminders.length, notified: done, sent, alerts });
}


// ===== Rappels et tâches (module 25) : table df_reminders, hors de T (jamais écrite par la synchro). Chacun ne lit et n'écrit QUE les siens (+ les éléments partagés de son équipe, en lecture). =====
// ===== BEGIN REMINDERS (copie dans supabase/functions/df-api/index.ts) =====
const REM_TZ_MS = 3 * 3600 * 1000;
const REM_DAY_MS = 86400000;
const REM_TYPES = ['task', 'appointment', 'event', 'deadline', 'payment', 'followup', 'call', 'checklist', 'important', 'simple'] as const;
type RemType = typeof REM_TYPES[number];
const REM_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
const REM_STATUSES = ['todo', 'doing', 'done', 'canceled'] as const;
const REM_MAX_FIRES = 8;
const REM_MAX_SUBTASKS = 30;
const REM_OVERDUE_DAYS = 30;
/** Types permis par rôle (le serveur l'impose). */
const REM_ROLE_TYPES: Record<string, RemType[]> = {
  admin: ['task', 'appointment', 'event', 'deadline', 'payment', 'followup', 'call', 'checklist', 'important', 'simple'],
  accountant: ['task', 'appointment', 'event', 'deadline', 'payment', 'followup', 'call', 'checklist', 'simple'],
  team_lead: ['task', 'appointment', 'event', 'followup', 'call', 'checklist', 'important', 'simple'],
  employee: ['task', 'appointment', 'event', 'call', 'simple'],
};
/** Un rappel : k = 'before' (n minutes avant), 'morning' (d jours avant, à l'heure at), 'at' (à l'heure), 'exact' (date et heure précises : iso), 'overdue' (en retard : chaque jour à at). */
interface RemFire { id: string; k: 'before' | 'morning' | 'at' | 'exact' | 'overdue'; n?: number; d?: number; at?: string; iso?: string }
interface RemSub { id: string; text: string; done: boolean }
interface RemItem {
  id: string; kind: 'item'; user_id: string; type: RemType; title: string;
  date: string; time: string; all_day: boolean; duration_min: number;
  priority: typeof REM_PRIORITIES[number]; status: typeof REM_STATUSES[number]; done_at: string;
  note: string; place: string; person: string; label: string; link: string; amount: number;
  subtasks: RemSub[]; repeat: { freq: 'none' | 'day' | 'week' | 'month' | 'year'; until: string };
  shared: boolean; fires: RemFire[]; snooze_until: number; template: string; created_ms: number;
}
const remStr = (v: unknown, n: number): string => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const remIsDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))).toISOString().slice(0, 10) === s;
const remIsTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** Instant (ms) d'une date + heure de Madagascar. */
function remMs(date: string, time: string): number {
  return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5)) - REM_TZ_MS;
}
/** Date « AAAA-MM-JJ » (Madagascar) d'un instant. */
function remDateOf(ms: number): string { return new Date(ms + REM_TZ_MS).toISOString().slice(0, 10); }
function remAddDays(date: string, n: number): string { return remDateOf(remMs(date, '12:00') + n * REM_DAY_MS); }
function remDayDiff(a: string, b: string): number { return Math.round((remMs(b, '12:00') - remMs(a, '12:00')) / REM_DAY_MS); }
function remAddMonths(date: string, n: number): string {
  const y = +date.slice(0, 4), m = +date.slice(5, 7) - 1, d = +date.slice(8, 10);
  const t = new Date(Date.UTC(y, m + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Série de rappels conseillée pour un type (l'heure de l'élément et « le matin » = morning, 8 h par défaut). */
function remSuggest(type: RemType, opts: { time?: string; all_day?: boolean; morning?: string } = {}): RemFire[] {
  const at = remIsTime(opts.morning) ? opts.morning : '08:00';
  const f = (k: RemFire['k'], extra: Partial<RemFire>, i: number): RemFire => ({ id: `s${i}`, k, ...extra });
  let l: Omit<RemFire, 'id'>[] = [];
  if (type === 'appointment' || type === 'event') {
    l = [{ k: 'morning', d: 3, at }, { k: 'morning', d: 2, at }, { k: 'morning', d: 1, at }, { k: 'morning', d: 0, at }];
    if (!opts.all_day) l.push({ k: 'before', n: 300 }, { k: 'before', n: 60 }, { k: 'at' });
  } else if (type === 'task') l = [{ k: 'morning', d: 1, at: '18:00' }, { k: 'morning', d: 0, at }, { k: 'at' }, { k: 'overdue', at }];
  else if (type === 'deadline') l = [{ k: 'morning', d: 7, at }, { k: 'morning', d: 3, at }, { k: 'morning', d: 1, at }, { k: 'morning', d: 0, at }, { k: 'overdue', at }];
  else if (type === 'payment') l = [{ k: 'morning', d: 3, at }, { k: 'morning', d: 1, at }, { k: 'morning', d: 0, at }, { k: 'overdue', at }];
  else if (type === 'followup' || type === 'call') l = [{ k: 'morning', d: 0, at }, { k: 'before', n: 60 }, { k: 'at' }];
  else if (type === 'checklist') l = [{ k: 'morning', d: 0, at }, { k: 'at' }];
  else if (type === 'important') l = [{ k: 'morning', d: 7, at }, { k: 'morning', d: 1, at }, { k: 'morning', d: 0, at }];
  else l = [{ k: 'at' }];
  if (opts.all_day) l = l.filter(x => x.k !== 'before' && x.k !== 'at');
  return l.slice(0, REM_MAX_FIRES).map((x, i) => f(x.k, x as Partial<RemFire>, i));
}

function remCleanFire(x: unknown, i: number): RemFire | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const k = o.k;
  const id = remStr(o.id, 12) || `r${i}`;
  if (k === 'at') return { id, k };
  if (k === 'before') { const n = Math.round(Number(o.n)); return Number.isFinite(n) && n >= 1 && n <= 60 * 24 * 60 ? { id, k, n } : null; }
  if (k === 'morning') { const d = Math.round(Number(o.d)); return Number.isFinite(d) && d >= 0 && d <= 365 && remIsTime(o.at) ? { id, k, d, at: o.at as string } : null; }
  if (k === 'overdue') return remIsTime(o.at) ? { id, k, at: o.at as string } : null;
  if (k === 'exact') { const t = typeof o.iso === 'string' ? Date.parse(o.iso) : NaN; return Number.isFinite(t) ? { id, k, iso: new Date(t).toISOString() } : null; }
  return null;
}

/** Nettoie ce que le téléphone envoie : types permis par rôle, textes courts, au plus 8 rappels. Rend null si le titre, le type ou la date manquent. */
function remClean(input: unknown, role: string, userId: string, nowMs: number): RemItem | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const type = REM_TYPES.find(t => t === o.type);
  if (!type || !(REM_ROLE_TYPES[role] || REM_ROLE_TYPES.employee).includes(type)) return null;
  const title = remStr(o.title, 120);
  if (!title || !remIsDate(o.date)) return null;
  const all_day = o.all_day === true;
  const time = remIsTime(o.time) ? o.time : '09:00';
  const rawFires = Array.isArray(o.fires) ? o.fires : [];
  const fires = rawFires.map(remCleanFire).filter((x): x is RemFire => !!x).slice(0, REM_MAX_FIRES);
  const subs = (Array.isArray(o.subtasks) ? o.subtasks : []).slice(0, REM_MAX_SUBTASKS).map((s: any, i: number) => ({ id: remStr(s?.id, 12) || `t${i}`, text: remStr(s?.text, 120), done: s?.done === true })).filter(s => s.text);
  const rp = (o.repeat && typeof o.repeat === 'object' ? o.repeat : {}) as Record<string, unknown>;
  const freq = (['day', 'week', 'month', 'year'] as const).find(x => x === rp.freq) || 'none';
  const priority = REM_PRIORITIES.find(p => p === o.priority) || 'normal';
  const status = REM_STATUSES.find(p => p === o.status) || 'todo';
  const amount = Number(o.amount);
  return {
    id: remStr(o.id, 40) || `rem_${nowMs}_${Math.floor(Math.random() * 1e6)}`, kind: 'item', user_id: userId, type, title, date: o.date, time, all_day,
    duration_min: Math.max(0, Math.min(1440, Math.round(Number(o.duration_min)) || 0)), priority, status, done_at: status === 'done' ? remStr(o.done_at, 30) : '',
    note: remStr(o.note, 1000), place: remStr(o.place, 120), person: remStr(o.person, 120), label: remStr(o.label, 20), link: /^[a-z][a-z-]{0,29}$/.test(String(o.link)) ? String(o.link) : '',
    amount: Number.isFinite(amount) && amount >= 0 ? Math.round(amount) : 0, subtasks: subs,
    repeat: { freq, until: freq !== 'none' && remIsDate(rp.until) ? rp.until : '' }, shared: o.shared === true, fires,
    snooze_until: Number.isFinite(Number(o.snooze_until)) ? Math.max(0, Math.round(Number(o.snooze_until))) : 0, template: remStr(o.template, 40), created_ms: Number.isFinite(Number(o.created_ms)) && Number(o.created_ms) > 0 ? Math.round(Number(o.created_ms)) : nowMs,
  };
}

/** Début (ms) de chaque occurrence entre deux dates (incluses). Sans répétition : une seule. */
function remOccurrences(it: Pick<RemItem, 'date' | 'time' | 'all_day' | 'repeat'>, fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  const { freq, until } = it.repeat;
  if (freq === 'none') return it.date >= fromDate && it.date <= toDate ? [it.date] : [];
  for (let i = 0; i < 4000; i++) {
    const d = freq === 'day' ? remAddDays(it.date, i) : freq === 'week' ? remAddDays(it.date, 7 * i) : freq === 'month' ? remAddMonths(it.date, i) : remAddMonths(it.date, 12 * i);
    if (d > toDate || (until && d > until)) break;
    if (d >= fromDate) out.push(d);
  }
  return out;
}
const remStart = (it: Pick<RemItem, 'time' | 'all_day'>, date: string): number => remMs(date, it.all_day ? '00:00' : it.time);

/** Moments (ms) où un rappel doit partir pour UNE occurrence, avec la clé unique de chaque envoi. */
function remFiresOf(it: RemItem, occDate: string, quiet?: { from: string; to: string } | null): { at: number; key: string; fire: RemFire; occ: string }[] {
  const start = remStart(it, occDate);
  const out: { at: number; key: string; fire: RemFire; occ: string }[] = [];
  for (const f of it.fires) {
    let ats: number[] = [];
    if (f.k === 'at') ats = [start];
    else if (f.k === 'before') ats = [start - (f.n || 0) * 60000];
    else if (f.k === 'morning') ats = [remMs(remAddDays(occDate, -(f.d || 0)), f.at || '08:00')];
    else if (f.k === 'exact') ats = it.repeat.freq === 'none' ? [Date.parse(f.iso || '')] : [];
    else if (f.k === 'overdue') { for (let d = 1; d <= REM_OVERDUE_DAYS; d++) ats.push(remMs(remAddDays(occDate, d), f.at || '08:00')); }
    for (const a of ats) {
      if (!Number.isFinite(a) || a < it.created_ms - 60000) continue; // un rappel déjà passé à la création est ignoré
      out.push({ at: quiet ? remQuietShift(a, quiet) : a, key: `rem:${it.id}:${occDate}:${f.id}:${f.k === 'overdue' ? remDateOf(a) : ''}`.slice(0, 120), fire: f, occ: occDate });
    }
  }
  return out;
}
/** Heures calmes : un rappel qui tombe dans la plage est repoussé à la fin de la plage. */
function remQuietShift(at: number, q: { from: string; to: string }): number {
  if (!remIsTime(q.from) || !remIsTime(q.to) || q.from === q.to) return at;
  const day = remDateOf(at);
  const mins = Math.round((at + REM_TZ_MS) / 60000) % 1440;
  const f = +q.from.slice(0, 2) * 60 + +q.from.slice(3), t = +q.to.slice(0, 2) * 60 + +q.to.slice(3);
  const inside = f < t ? mins >= f && mins < t : mins >= f || mins < t;
  if (!inside) return at;
  const endDay = f < t || mins < t ? day : remAddDays(day, 1);
  return remMs(endDay, q.to);
}

/** Rappels qui doivent partir dans la fenêtre (fromMs, toMs]. Un élément fait ou annulé ne rappelle plus ; l'attente (snooze) est un envoi de plus. */
function remDue(it: RemItem, fromMs: number, toMs: number, quiet?: { from: string; to: string } | null): { at: number; key: string; fire: RemFire; occ: string }[] {
  if (it.status === 'done' || it.status === 'canceled') return [];
  const out: { at: number; key: string; fire: RemFire; occ: string }[] = [];
  const dTo = remAddDays(remDateOf(toMs), 366);
  const occs = it.repeat.freq === 'none' ? [it.date] : remOccurrences(it, remAddDays(remDateOf(fromMs), -REM_OVERDUE_DAYS - 2), dTo);
  for (const occ of occs) for (const x of remFiresOf(it, occ, quiet)) if (x.at > fromMs && x.at <= toMs) out.push(x);
  if (it.snooze_until > fromMs && it.snooze_until <= toMs) out.push({ at: it.snooze_until, key: `rem:${it.id}:snooze:${it.snooze_until}`, fire: { id: 'snooze', k: 'at' }, occ: it.date });
  return out;
}

/** Texte du compte à rebours (« dans 3 jours (J-3) », « demain », « aujourd'hui à 15:00 », « dans 5 heures », « c'est maintenant »). */
function remCountdown(lang: 'fr' | 'en', it: Pick<RemItem, 'time' | 'all_day'>, occDate: string, atMs: number, snoozed = false): string {
  const fr = lang !== 'en';
  const start = remStart(it, occDate);
  const diffMin = Math.round((start - atMs) / 60000);
  const days = remDayDiff(remDateOf(atMs), occDate);
  const hhmm = it.all_day ? '' : it.time;
  if (snoozed && diffMin < -1) return fr ? 'Rappel reporté' : 'Snoozed reminder';
  if (diffMin < -59 && days < 0) return fr ? `En retard de ${-days} jour${-days > 1 ? 's' : ''}` : `${-days} day${-days > 1 ? 's' : ''} overdue`;
  if (diffMin < -1) return fr ? 'En retard' : 'Overdue';
  if (diffMin <= 1 && !it.all_day) return fr ? "C'est maintenant" : 'It is now';
  if (days >= 2) return fr ? `Dans ${days} jours (J-${days})${hhmm ? ` à ${hhmm}` : ''}` : `In ${days} days (D-${days})${hhmm ? ` at ${hhmm}` : ''}`;
  if (days === 1) return fr ? `Demain${hhmm ? ` à ${hhmm}` : ''} (J-1)` : `Tomorrow${hhmm ? ` at ${hhmm}` : ''} (D-1)`;
  if (diffMin >= 120 && days === 0 && !it.all_day) { const h = Math.round(diffMin / 60); return fr ? `Dans ${h} heures (aujourd'hui à ${hhmm})` : `In ${h} hours (today at ${hhmm})`; }
  if (diffMin >= 60 && days === 0 && !it.all_day) return fr ? `Dans 1 heure (à ${hhmm})` : `In 1 hour (at ${hhmm})`;
  if (diffMin > 1 && days === 0 && !it.all_day) return fr ? `Dans ${diffMin} minutes` : `In ${diffMin} minutes`;
  return fr ? `Aujourd'hui${hhmm ? ` à ${hhmm}` : ''}` : `Today${hhmm ? ` at ${hhmm}` : ''}`;
}
const REM_TYPE_LABEL: Record<RemType, { fr: string; en: string }> = {
  task: { fr: 'Tâche', en: 'Task' }, appointment: { fr: 'Rendez-vous', en: 'Appointment' }, event: { fr: 'Événement', en: 'Event' }, deadline: { fr: 'Échéance', en: 'Deadline' },
  payment: { fr: 'Paiement', en: 'Payment' }, followup: { fr: 'Relance', en: 'Follow-up' }, call: { fr: 'Appel', en: 'Call' }, checklist: { fr: 'Contrôle', en: 'Checklist' },
  important: { fr: 'Date importante', en: 'Important date' }, simple: { fr: 'Rappel', en: 'Reminder' },
};
/** Notification : titre = le titre de l'élément (ou le type si « masquer le titre »), texte = compte à rebours. */
function remText(it: RemItem, occDate: string, atMs: number, hideTitle: boolean, snoozed = false): { fr: { title: string; body: string }; en: { title: string; body: string } } {
  const lab = REM_TYPE_LABEL[it.type];
  const mk = (lang: 'fr' | 'en') => ({ title: hideTitle ? lab[lang] : remStr(it.title, 80), body: `${hideTitle ? '' : `${lab[lang]} · `}${remCountdown(lang, it, occDate, atMs, snoozed)}`.slice(0, 160) });
  return { fr: mk('fr'), en: mk('en') };
}
/** Reporter : 10 min, 1 h, ou demain à l'heure du matin. */
function remSnoozeUntil(choice: '10m' | '1h' | 'tomorrow', nowMs: number, morning = '08:00'): number {
  if (choice === '10m') return nowMs + 10 * 60000;
  if (choice === '1h') return nowMs + 3600000;
  return remMs(remAddDays(remDateOf(nowMs), 1), remIsTime(morning) ? morning : '08:00');
}
// ===== END REMINDERS =====
const REMINDERS = "df_reminders";
const REM_TPL_MAX = 30;
function remCleanCfg(input: unknown): { templates: any[]; morning: string; hide_title: boolean; quiet_from: string; quiet_to: string; mail: boolean } {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const tpls = (Array.isArray(o.templates) ? o.templates : []).slice(0, REM_TPL_MAX).map((t: any, i: number) => ({
    id: remStr(t?.id, 20) || `m${i}`, name: remStr(t?.name, 40), color: remStr(t?.color, 12), base: REM_TYPES.find(x => x === t?.base) || 'task',
    fires: (Array.isArray(t?.fires) ? t.fires : []).map(remCleanFire).filter((x: any) => !!x).slice(0, REM_MAX_FIRES),
    fields: (Array.isArray(t?.fields) ? t.fields : []).map((f: unknown) => remStr(f, 20)).filter((f: string) => ['place', 'person', 'note', 'amount', 'subtasks', 'link', 'duration'].includes(f)).slice(0, 7),
  })).filter((t: any) => t.name);
  return { templates: tpls, morning: remIsTime(o.morning) ? o.morning : '08:00', hide_title: o.hide_title === true, quiet_from: remIsTime(o.quiet_from) ? o.quiet_from : '', quiet_to: remIsTime(o.quiet_to) ? o.quiet_to : '', mail: o.mail === true };
}
async function remLoadCfg(uid: string) {
  const { data: row } = await sb.from(REMINDERS).select('data').eq('id', `cfg:${uid}`).maybeSingle();
  return remCleanCfg((row as any)?.data);
}
// Liste : mes éléments + ceux que mon équipe a partagés
async function remListRoute(_req: any, res: any, me: any) {
  const uid = String(me.id);
  const { data: mine } = await sb.from(REMINDERS).select('data').eq('data->>kind', 'item').eq('data->>user_id', uid);
  let shared: any[] = [];
  const team = String(me.team || '').trim();
  if (team) {
    const { data: sh } = await sb.from(REMINDERS).select('data').eq('data->>kind', 'item').eq('data->>shared', 'true').neq('data->>user_id', uid);
    const owners = [...new Set((sh || []).map((r: any) => String(r.data?.user_id)))];
    if (owners.length) {
      const { data: us } = await sb.from(T.users).select('id,data').in('id', owners);
      const same = new Set((us || []).filter((u: any) => String(u.data?.team || '').trim() === team).map((u: any) => String(u.id)));
      shared = (sh || []).filter((r: any) => same.has(String(r.data?.user_id))).map((r: any) => ({ ...r.data, from_team: true }));
    }
  }
  return res.json({ items: [...(mine || []).map((r: any) => r.data), ...shared], cfg: await remLoadCfg(uid), now: Date.now() });
}
async function remSaveRoute(req: any, res: any, me: any) {
  const uid = String(me.id);
  const nowMs = Date.now();
  const it = remClean(req.body?.item, String(me.role), uid, nowMs);
  if (!it) return res.status(400).json({ error: 'Rappel non valable (titre, type ou date manquants, ou type non permis pour ton rôle).' });
  const { data: old } = await sb.from(REMINDERS).select('data').eq('id', it.id).maybeSingle();
  if (old && String((old as any).data?.user_id) !== uid) return res.status(403).json({ error: 'Ce rappel n\'est pas à toi.' });
  if (old) { it.created_ms = Number((old as any).data?.created_ms) || it.created_ms; if (!it.snooze_until) it.snooze_until = 0; }
  else {
    const { count } = await sb.from(REMINDERS).select('id', { count: 'exact', head: true }).eq('data->>kind', 'item').eq('data->>user_id', uid);
    if ((count || 0) >= 2000) return res.status(400).json({ error: 'Trop de rappels (2000 au plus). Supprime les anciens.' });
  }
  if (it.status === 'done' && !it.done_at) it.done_at = new Date(nowMs).toISOString();
  const { error } = await sb.from(REMINDERS).upsert({ id: it.id, data: it, updated_at: new Date(nowMs).toISOString() });
  if (error) return res.status(500).json({ error: 'Enregistrement impossible.' });
  return res.json({ ok: true, item: it });
}
async function remDeleteRoute(req: any, res: any, me: any) {
  const id = remStr(req.body?.id, 40);
  const { data: old } = await sb.from(REMINDERS).select('data').eq('id', id).maybeSingle();
  if (!old) return res.json({ ok: true });
  if (String((old as any).data?.user_id) !== String(me.id)) return res.status(403).json({ error: 'Ce rappel n\'est pas à toi.' });
  await sb.from(REMINDERS).delete().eq('id', id);
  return res.json({ ok: true });
}
async function remSnoozeRoute(req: any, res: any, me: any) {
  const id = remStr(req.body?.id, 40);
  const choice = ['10m', '1h', 'tomorrow'].includes(req.body?.choice) ? req.body.choice : '';
  if (!choice) return res.status(400).json({ error: 'Choix de report inconnu.' });
  const { data: old } = await sb.from(REMINDERS).select('data').eq('id', id).maybeSingle();
  if (!old || String((old as any).data?.user_id) !== String(me.id)) return res.status(403).json({ error: 'Ce rappel n\'est pas à toi.' });
  const cfg = await remLoadCfg(String(me.id));
  const until = remSnoozeUntil(choice, Date.now(), cfg.morning);
  const it = { ...(old as any).data, snooze_until: until };
  await sb.from(REMINDERS).upsert({ id, data: it, updated_at: new Date().toISOString() });
  return res.json({ ok: true, snooze_until: until });
}
async function remCfgSetRoute(req: any, res: any, me: any) {
  const cfg = remCleanCfg(req.body?.cfg);
  await sb.from(REMINDERS).upsert({ id: `cfg:${String(me.id)}`, data: { kind: 'cfg', ...cfg }, updated_at: new Date().toISOString() });
  return res.json({ ok: true, cfg });
}

// ===== Mémoire de l'assistant (AI_STUDIO v75) : ADMIN seulement ; notes de la personne dans UNE ligne de df_reminders (id `mem:<compte>`, kind 'mem'),
// jamais lue par les rappels (ils filtrent kind = 'item'). Chacun ne lit et n'écrit que SA ligne. Mêmes limites que src/utils/assistantMemory.ts.
const MEM_MAX_NOTES = 100;
const MEM_MAX_CHARS = 500;
function memCleanText(v: unknown): string {
  return String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MEM_MAX_CHARS);
}
async function memLoad(uid: string): Promise<{ id: string; text: string; at: number }[]> {
  const { data: row } = await sb.from(REMINDERS).select('data').eq('id', `mem:${uid}`).maybeSingle();
  const raw = (row as any)?.data?.notes;
  return (Array.isArray(raw) ? raw : []).map((n: any) => ({ id: remStr(n?.id, 40), text: memCleanText(n?.text), at: Number(n?.at) || 0 })).filter((n: any) => n.id && n.text).sort((a: any, b: any) => a.at - b.at).slice(0, MEM_MAX_NOTES);
}
async function memListRoute(_req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé au responsable.' });
  return res.json({ notes: await memLoad(String(me.id)) });
}
async function memSaveRoute(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé au responsable.' });
  const uid = String(me.id);
  const text = memCleanText(req.body?.note?.text);
  if (!text) return res.status(400).json({ error: 'La note est vide.' });
  const id = remStr(req.body?.note?.id, 40);
  const notes = await memLoad(uid);
  const old = id ? notes.find(n => n.id === id) : undefined;
  if (id && !old) return res.status(404).json({ error: 'Cette note n\'existe plus.' });
  if (!old && notes.length >= MEM_MAX_NOTES) return res.status(400).json({ error: `Ma mémoire est pleine (${MEM_MAX_NOTES} notes au plus).` });
  const note = { id: old?.id || `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, at: old?.at || Date.now() };
  const next = [...notes.filter(n => n.id !== note.id), note].sort((a, b) => a.at - b.at);
  const { error } = await sb.from(REMINDERS).upsert({ id: `mem:${uid}`, data: { kind: 'mem', user_id: uid, notes: next }, updated_at: new Date().toISOString() });
  if (error) return res.status(500).json({ error: 'Enregistrement impossible.' });
  return res.json({ ok: true, note });
}
async function memDeleteRoute(req: any, res: any, me: any) {
  if (me.role !== 'admin') return res.status(403).json({ error: 'Réservé au responsable.' });
  const uid = String(me.id);
  const id = remStr(req.body?.id, 40);
  const notes = await memLoad(uid);
  if (!notes.some(n => n.id === id)) return res.json({ ok: true });
  const { error } = await sb.from(REMINDERS).upsert({ id: `mem:${uid}`, data: { kind: 'mem', user_id: uid, notes: notes.filter(n => n.id !== id) }, updated_at: new Date().toISOString() });
  if (error) return res.status(500).json({ error: 'Suppression impossible.' });
  return res.json({ ok: true });
}

// Mail (M25.5) : seulement pour un ADMIN qui l'a activé, et seulement si le secret RESEND_API_KEY et l'adresse REMINDER_MAIL_TO existent dans les secrets du serveur (Resend n'écrit qu'à l'adresse du propriétaire du compte). Sinon : rien n'est envoyé, sans erreur.
async function remSendMail(text: { fr: { title: string; body: string } }): Promise<boolean> {
  try {
    const key = Deno.env.get("RESEND_API_KEY") || "", to = Deno.env.get("REMINDER_MAIL_TO") || "";
    if (!key || !to) return false;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: Deno.env.get("REMINDER_MAIL_FROM") || "Gestion Pro <onboarding@resend.dev>", to: [to], subject: `Rappel : ${remStr(text.fr.title, 80)}`, text: `${text.fr.title}\n${text.fr.body}` }),
    });
    return r.ok;
  } catch { return false; }
}
// Tâche planifiée « df-reminders-due » : toutes les minutes. Envoie les rappels dont l'heure vient de passer (fenêtre de 20 min si la tâche a pris du retard) ;
// chaque envoi a une clé unique rangée dans df_push_log : jamais deux fois. Le téléphone hors ligne reçoit la notification au retour du réseau (gardée 24 h par le service de notification).
// Messages programmés (messagerie S4) : à l'heure, le message devient normal (heure d'envoi = maintenant, notification). Un message supprimé ne part pas.
async function releaseScheduledMessages(): Promise<number> {
  try {
    const { data: rows } = await sb.from(T.messages).select('id,data').not('data->>send_at', 'is', null);
    const nowMs = Date.now();
    let n = 0;
    for (const r of rows || []) {
      const d: any = r.data;
      if (!d || Number(d.send_at) > nowMs) continue;
      const { send_at: _s, ...rest } = d;
      const ts = new Date(nowMs + 3 * 3600000).toISOString();
      const out: any = { ...rest, sent_ms: nowMs, timestamp: `${ts.slice(0, 10)} ${ts.slice(11, 19)}` };
      if (EPHEMERAL_CHOICES.includes(Number(out.ephemeral_ms))) out.expires_ms = nowMs + Number(out.ephemeral_ms);
      const { error } = await sb.from(T.messages).upsert({ id: r.id, data: out, updated_at: new Date().toISOString() }, { onConflict: 'id' });
      if (error) continue;
      n++;
      if (!d.deleted_at) await pushMessage(out);
    }
    return n;
  } catch { return 0; }
}
// M27.4 : rappel « feuille du jour pas saisie » (responsable : tous ; chef d'équipe : son équipe). Jamais deux fois le même jour pour la même personne ; jamais le contenu des lignes.
async function sheetReminderRun(nowMs: number): Promise<number> {
  try {
    const { data: srow } = await sb.from(T.settings).select('data').eq('id', 'general').maybeSingle();
    const settings = (srow as any)?.data || {};
    const loc = srLocal(nowMs);
    const w = (settings.company && settings.company.work) || {};
    if (w.sheet_reminder === 'off') return 0;
    const wh = Number(w.sheet_reminder_hour);
    if (loc.hour < (Number.isInteger(wh) && wh >= 12 && wh <= 21 ? wh : 18)) return 0; // trop tôt : on ne lit rien
    const { data: urows } = await sb.from(T.users).select('id,data');
    const users: SrUser[] = (urows || []).map((r: any) => ({ id: String(r.id), role: r.data?.role, status: r.data?.status, team: r.data?.team }));
    const { data: prows } = await sb.from(T.posts).select('id,data->>status').or(srDates(loc.date).map(d => `id.like.we-${d}-*`).join(','));
    const lines: SrLine[] = (prows || []).map((r: any) => ({ id: r.id, status: r.status }));
    const plan = sheetReminderPlan(users, lines, settings, nowMs);
    if (plan.notices.length === 0) return 0;
    const keys = plan.notices.map(n => `sheet-${plan.date}-${n.to}`);
    const { data: seen } = await sb.from(PUSH_LOG).select('id').in('id', keys);
    const seenSet = new Set((seen || []).map((r: any) => r.id));
    let sent = 0;
    for (const n of plan.notices) {
      const key = `sheet-${plan.date}-${n.to}`;
      if (seenSet.has(key)) continue;
      const k = await pushTo([n.to], notifyText('sheet_missing', { count: n.count }), `sheet-${plan.date}`, { go: 'worksheet' }, 'validations');
      await sb.from(PUSH_LOG).upsert({ id: key, data: { at: new Date(nowMs).toISOString(), kind: 'sheet', sent: k }, updated_at: new Date(nowMs).toISOString() }); // même sans appareil : pas de nouvel essai toute la soirée
      sent += k;
    }
    return sent;
  } catch (e) { console.error('sheetReminderRun error:', String((e as any)?.message || e).slice(0, 120)); return 0; }
}
async function remindersDue(request: Request, res: any) {
  const given = request.headers.get('x-cron-secret') || '';
  const { data: want } = await sb.rpc('df_push_get_secret', { secret_name: 'push_cron_secret' });
  const a = Buffer.from(given), b = Buffer.from(String(want || ''));
  if (!want || a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'refusé' });
  await releaseScheduledMessages();
  await sweepExpiredMessages();
  const nowMs = Date.now();
  const sheetSent = await sheetReminderRun(nowMs);
  const { data: rows } = await sb.from(REMINDERS).select('data').eq('data->>kind', 'item').in('data->>status', ['todo', 'doing']);
  const items = (rows || []).map((r: any) => r.data as RemItem);
  const cfgCache = new Map<string, Awaited<ReturnType<typeof remLoadCfg>>>();
  const queue: { it: RemItem; x: ReturnType<typeof remDue>[number]; cfg: Awaited<ReturnType<typeof remLoadCfg>> }[] = [];
  for (const it of items) {
    let cfg = cfgCache.get(it.user_id);
    if (!cfg) { cfg = await remLoadCfg(it.user_id); cfgCache.set(it.user_id, cfg); }
    const quiet = cfg.quiet_from && cfg.quiet_to ? { from: cfg.quiet_from, to: cfg.quiet_to } : null;
    for (const x of remDue(it, nowMs - 20 * 60000, nowMs, quiet)) queue.push({ it, x, cfg });
  }
  let sent = 0, done = 0;
  if (queue.length) {
    const { data: seen } = await sb.from(PUSH_LOG).select('id').in('id', queue.map(q => q.x.key));
    const seenSet = new Set((seen || []).map((r: any) => r.id));
    // plusieurs rappels proches de la même personne = UNE notification (le plus récent)
    const byUser = new Map<string, typeof queue>();
    for (const q of queue) { if (seenSet.has(q.x.key)) continue; const l = byUser.get(q.it.user_id) || []; l.push(q); byUser.set(q.it.user_id, l); }
    for (const [uid, list] of byUser) {
      list.sort((p, q) => q.x.at - p.x.at);
      const lead = list[0];
      const text = list.length === 1
        ? remText(lead.it, lead.x.occ, lead.x.at, lead.cfg.hide_title, lead.x.fire.id === 'snooze')
        : { fr: { title: `${list.length} rappels`, body: lead.cfg.hide_title ? 'Ouvre l\'appli pour les voir.' : list.slice(0, 3).map(q => remStr(q.it.title, 30)).join(' · ') }, en: { title: `${list.length} reminders`, body: lead.cfg.hide_title ? 'Open the app to see them.' : list.slice(0, 3).map(q => remStr(q.it.title, 30)).join(' · ') } };
      const n = await pushTo([uid], text, `rem-${lead.it.id}`.slice(0, 60), { go: 'calendar', nav: `rem-${lead.it.id}`.slice(0, 80) });
      let mailed = false;
      if (lead.cfg.mail && !seenSet.has(lead.x.key)) { const { data: u } = await sb.from(T.users).select('data').eq('id', uid).maybeSingle(); if ((u as any)?.data?.role === 'admin') mailed = await remSendMail(text); }
      if (n > 0 || mailed) {
        for (const q of list) await sb.from(PUSH_LOG).upsert({ id: q.x.key, data: { at: new Date(nowMs).toISOString(), kind: 'reminder', sent: n }, updated_at: new Date(nowMs).toISOString() });
        sent += n; done += list.length;
      }
    }
  }
  return res.json({ ok: true, due: queue.length, notified: done, sent, sheet: sheetSent });
}

// ===== BEGIN SHEETREMINDER (M27.4 : copie exacte de src/utils/sheetReminder.ts ; contrôlée par scripts/check-sheet-reminder.ts) =====
const SR_MADA_OFFSET_MS = 3 * 3600 * 1000; // Madagascar : UTC+3, sans heure d'été
const SR_WINDOW_H = 3; // le rappel peut partir jusqu'à 3 heures après l'heure réglée (si la tâche planifiée a manqué un passage)
const SR_USE_DAYS = 14; // la feuille est « utilisée » si une ligne existe dans les 14 derniers jours
const srHour = (v: unknown): number => { const n = Number(v); return Number.isInteger(n) && n >= 12 && n <= 21 ? n : 18; };
const srDayOffset = (date: string, delta: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + delta * 86400000).toISOString().slice(0, 10);
const srLocal = (nowMs: number): { date: string; hour: number; weekday: number } => { const d = new Date(nowMs + SR_MADA_OFFSET_MS); return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours(), weekday: d.getUTCDay() }; };
/** Les identifiants à lire côté serveur : les lignes des 14 derniers jours. */
const srDates = (today: string): string[] => Array.from({ length: SR_USE_DAYS }, (_, i) => srDayOffset(today, -i));
interface SrUser { id: string; role?: string; status?: string; team?: string }
interface SrLine { id?: unknown; status?: string }
/** `users` : tous les comptes ; `lines` : les lignes « we-… » des 14 derniers jours ; `settings` : réglages du site. Rend la liste des personnes à prévenir (vide : rien à envoyer). */
function sheetReminderPlan(users: SrUser[], lines: SrLine[], settings: any, nowMs: number): { date: string; notices: { to: string; count: number }[] } {
  const loc = srLocal(nowMs);
  const none = { date: loc.date, notices: [] as { to: string; count: number }[] };
  const work = (settings && settings.company && settings.company.work) || {};
  if (work.sheet_reminder === "off") return none;
  const h = srHour(work.sheet_reminder_hour);
  if (loc.hour < h || loc.hour >= h + SR_WINDOW_H) return none;
  const wd = Array.isArray(settings && settings.work_days) ? [...new Set((settings.work_days as unknown[]).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))] : [];
  if (!(wd.length ? wd : [1, 2, 3, 4, 5, 6]).includes(loc.weekday)) return none; // jour de repos
  const counted = (p: SrLine) => (p.status === "completed" || p.status === "pending_end") && typeof p.id === "string" && p.id.startsWith("we-");
  const since = srDayOffset(loc.date, -(SR_USE_DAYS - 1));
  const inUse = lines.some(p => counted(p) && (p.id as string).slice(3, 13) >= since && (p.id as string).slice(3, 13) <= loc.date);
  if (!inUse) return none; // la feuille du jour n'est pas utilisée : jamais de rappel
  const cleanTeam = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).toLowerCase();
  const missing = users.filter(u => u && u.role === "employee" && u.status !== "blocked" && !lines.some(p => counted(p) && (p.id as string).startsWith(`we-${loc.date}-${u.id}-`)));
  if (missing.length === 0) return none;
  const notices: { to: string; count: number }[] = [];
  for (const u of users) {
    if (!u || u.status === "blocked") continue;
    if (u.role === "admin") notices.push({ to: u.id, count: missing.length });
    else if (u.role === "team_lead") { const t = cleanTeam(u.team); const n = t ? missing.filter(m => cleanTeam(m.team) === t).length : 0; if (n > 0) notices.push({ to: u.id, count: n }); }
  }
  return { date: loc.date, notices };
}
// ===== END SHEETREMINDER =====

// ----- M13.7 : actions numérotées (une seule exécution par numéro) -----
// ===== BEGIN OFFLINE_ACTIONS (M13.7 : copie exacte de src/utils/offlineServer.ts ; ce bloc est contrôlé par scripts/check-offline-server.ts) =====
const ONCE_ROUTES: readonly string[] = ['news-vote', 'news-react', 'news-comment', 'news-comment-delete', 'news-comment-react', 'news-share', 'news-submit', 'post-decide', 'work-entry', 'report-error'];
const ACTION_RUNNING_MS = 120_000; // un appel « en cours » depuis plus longtemps est considéré comme tombé en panne : il peut être refait
const ACTION_KEEP_DAYS = 30; // les fiches plus anciennes sont effacées
const ACTION_BODY_MAX = 16_000; // réponse gardée : 16 000 caractères au plus (au-delà : seulement le code)

interface ActionRecord {
  state: 'running' | 'done';
  route: string;
  started_at: string; // heure du serveur au début
  received_at: string; // heure de réception par le serveur
  device_time: string | null; // heure du téléphone quand l'action a été faite (nettoyée, sinon null)
  skew_s: number | null; // écart serveur - téléphone en secondes (négatif : le téléphone est en avance)
  status?: number;
  body?: string;
  body_cut?: boolean;
}
interface ActionStore {
  claim(key: string, rec: ActionRecord): Promise<boolean>; // crée la fiche ; faux si elle existe déjà (jamais deux fois)
  read(key: string): Promise<ActionRecord | null>;
  update(key: string, rec: ActionRecord): Promise<void>;
  takeover(key: string, old: ActionRecord, rec: ActionRecord): Promise<boolean>; // remplace une fiche « en cours » tombée en panne, seulement si personne ne l'a changée entre-temps
  drop(key: string): Promise<void>;
}
type OnceOutcome = { kind: 'fresh' | 'replay'; status: number; body: string; record: ActionRecord } | { kind: 'busy'; status: 409; body: string };

/** Numéro d'action accepté : 8 à 64 caractères (lettres, chiffres, - _ . :). Sinon null (l'appel est refusé avec une raison claire). */
function cleanActionId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return /^[A-Za-z0-9._:-]{8,64}$/.test(s) ? s : null;
}
/** Heure du téléphone : acceptée si c'est une vraie date entre 2020 et demain ; sinon null (on l'ignore, on ne refuse pas l'action pour ça). */
function cleanDeviceTime(v: unknown, nowMs: number): { iso: string | null; skew_s: number | null } {
  if (typeof v !== 'string' || v.length > 40) return { iso: null, skew_s: null };
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < Date.UTC(2020, 0, 1) || t > nowMs + 24 * 3600 * 1000) return { iso: null, skew_s: null };
  return { iso: new Date(t).toISOString(), skew_s: Math.round((nowMs - t) / 1000) };
}
/** Clé de la fiche : propre à la personne (une autre personne ne peut ni rejouer ni deviner la réponse). `anon` : appel sans connexion (rapport d'erreur). */
function actionKey(userId: string | null, actionId: string): string { return `${userId || 'anon'}:${actionId}`; }

const iso = (ms: number) => new Date(ms).toISOString();
const BUSY_BODY = JSON.stringify({ error: 'Cette action est déjà en cours d\'envoi : patiente quelques secondes, puis réessaie.', code: 'in_progress' });

/**
 * Exécute `exec` UNE seule fois pour ce numéro d'action.
 * - première fois : la fiche est créée (« en cours »), l'action est faite, la réponse est gardée (sauf erreur serveur 5xx : la fiche est effacée pour permettre un nouvel essai) ;
 * - déjà faite : on rend la même réponse, sans refaire ;
 * - en cours (appel simultané) : 409 « déjà en cours » ; si l'appel est tombé en panne depuis plus de 2 minutes, il est refait ;
 * - si `exec` lève une erreur, la fiche « en cours » est effacée puis l'erreur remonte (le téléphone pourra réessayer).
 */
async function runOnce(store: ActionStore, key: string, route: string, deviceTimeRaw: unknown, nowMs: number, exec: () => Promise<{ status: number; body: string }>): Promise<OnceOutcome> {
  const dt = cleanDeviceTime(deviceTimeRaw, nowMs);
  const mine: ActionRecord = { state: 'running', route, started_at: iso(nowMs), received_at: iso(nowMs), device_time: dt.iso, skew_s: dt.skew_s };
  let owner = await store.claim(key, mine);
  if (!owner) {
    const old = await store.read(key);
    if (old && old.state === 'done') return { kind: 'replay', status: old.status ?? 200, body: old.body ?? JSON.stringify({ ok: (old.status ?? 200) < 400, replayed: true, note: 'Action déjà faite : la réponse d\'origine était trop longue pour être gardée.' }), record: old };
    if (old && old.state === 'running' && nowMs - Date.parse(old.started_at) < ACTION_RUNNING_MS) return { kind: 'busy', status: 409, body: BUSY_BODY };
    owner = old ? await store.takeover(key, old, mine) : await store.claim(key, mine); // fiche tombée en panne (ou disparue entre-temps)
    if (!owner) return { kind: 'busy', status: 409, body: BUSY_BODY };
  }
  let out: { status: number; body: string };
  try { out = await exec(); } catch (e) { await store.drop(key); throw e; }
  if (out.status >= 500) { await store.drop(key); return { kind: 'fresh', status: out.status, body: out.body, record: { ...mine, status: out.status } }; }
  const cut = out.body.length > ACTION_BODY_MAX;
  const done: ActionRecord = { ...mine, state: 'done', status: out.status, ...(cut ? { body_cut: true } : { body: out.body }) };
  await store.update(key, done);
  return { kind: 'fresh', status: out.status, body: out.body, record: done };
}
// ===== END OFFLINE_ACTIONS =====

// ---- Appels envoyés après une coupure (M13.7) : une même action (même numéro) n'est faite qu'UNE fois. Règles pures dans le bloc ci-dessus ; ici : la table df_actions.
const ACTIONS = "df_actions";
const actionStore: ActionStore = {
  async claim(key, rec) {
    const { data, error } = await sb.from(ACTIONS).upsert({ id: key, data: rec, updated_at: new Date().toISOString() }, { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  },
  async read(key) {
    const { data } = await sb.from(ACTIONS).select("data").eq("id", key).maybeSingle();
    return data ? (data.data as ActionRecord) : null;
  },
  async update(key, rec) { await sb.from(ACTIONS).update({ data: rec, updated_at: new Date().toISOString() }).eq("id", key); },
  async takeover(key, old, rec) {
    const { data } = await sb.from(ACTIONS).update({ data: rec, updated_at: new Date().toISOString() }).eq("id", key).eq("data->>state", "running").eq("data->>started_at", old.started_at).select("id");
    return Array.isArray(data) && data.length > 0;
  },
  async drop(key) { await sb.from(ACTIONS).delete().eq("id", key); },
};
async function callOnce(action: string, req: any, res: any, me: any): Promise<Response> {
  if (action === "report-error") return await reportError(req, res);
  if (action === "post-decide") return await postDecide(req, res, me);
  if (action === "work-entry") return await workEntryRoute(req, res, me);
  if (action === "news-vote") return await newsAction('vote', req, res, me);
  if (action === "news-react") return await newsAction('react', req, res, me);
  if (action === "news-comment") return await newsAction('comment', req, res, me);
  if (action === "news-comment-delete") return await newsAction('comment-delete', req, res, me);
  if (action === "news-comment-react") return await newsAction('comment-react', req, res, me);
  if (action === "news-share") return await newsAction('share', req, res, me);
  return await newsSubmit(req, res, me); // news-submit
}
async function onceRoute(action: string, req: any, res: any, me: any): Promise<Response> {
  const id = cleanActionId(req.headers.actionId);
  if (!id) return res.status(400).json({ error: "Numéro d'action invalide (8 à 64 caractères : lettres, chiffres, - _ . :).", code: "bad_action_id" });
  const nowMs = Date.now();
  const out = await runOnce(actionStore, actionKey(me ? me.id : null, id), action, req.headers.deviceTime, nowMs, async () => {
    const r: Response = await callOnce(action, req, res, me);
    return { status: r.status, body: await r.text() };
  });
  if (Math.random() < 0.02) void sb.from(ACTIONS).delete().lt("updated_at", new Date(nowMs - ACTION_KEEP_DAYS * 86400000).toISOString()); // la table ne grossit pas
  return new Response(out.body, { status: out.status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", ...(out.kind === "replay" ? { "x-df-replayed": "1" } : {}) } });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(request.url);
  const action = url.pathname.split("/").filter(Boolean).pop() || "";
  const res: any = {
    _s: 200,
    status(n: number) { this._s = n; return this; },
    json(b: unknown) {
      return new Response(JSON.stringify(b), {
        status: this._s,
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    },
  };
  let body: any = {};
  if (request.method === "POST") { try { body = await request.json(); } catch { body = {}; } }
  const req: any = {
    method: request.method,
    body,
    query: { since: url.searchParams.get("since") || "", day: url.searchParams.get("day") || "", status: url.searchParams.get("status") || "", storage: url.searchParams.get("storage") || "" }, // `storage` : sans lui, pos-plan répondait toujours « Demande invalide » (400)
    headers: {
      authorization: request.headers.get("authorization") || "",
      ip: (request.headers.get("x-forwarded-for") || "").split(",")[0].trim(),
      actionId: request.headers.get("x-df-action-id") || "", // numéro d'action (appels envoyés après une coupure)
      deviceTime: request.headers.get("x-df-device-time") || "", // heure du téléphone quand l'action a été faite
    },
  };
  try {
    if (action === "login" && req.method === "POST") return await login(req, res);
    if (action === "forgot" && req.method === "POST") return await forgot(req, res);
    if (action === "access-request" && req.method === "POST") return await accessRequest(req, res);
    if (action === "signup" && req.method === "POST") return await signup(req, res);
    if (action === "signup-info" && req.method === "GET") return await signupInfo(res);
    if (action === "report-error" && req.method === "POST" && req.headers.actionId) return await onceRoute(action, req, res, null);
    if (action === "report-error" && req.method === "POST") return await reportError(req, res);
    if (action === "push-due" && req.method === "POST") return await pushDue(request, res);
    if (action === "recurring-due" && req.method === "POST") return await recurringDue(request, res);
    if (action === "reminders-due" && req.method === "POST") return await remindersDue(request, res);
    if (action === "report-due" && req.method === "POST") return await reportDue(request, res);
    let me = await authenticate(req);
    if (!me) return res.status(401).json({ error: "Session expirée. Reconnectez-vous." });
    if (isSuperUser(me) && !action.startsWith("super-") && action !== "logout" && action !== "set-password") me = { ...me, role: "admin", super: true }; // Maître de contrôle : tous les droits d'un responsable sur toutes les pages (sa vraie fiche n'est jamais réécrite : logout et set-password gardent le vrai rôle)
    else if (!isSuperUser(me) && action !== "logout") { // page fermée par le Maître de contrôle
      const ac = await superAccess();
      const shut = (me.role === "seller" && ac.seller === false) || (me.role === "cashier" && ac.gestion === false) || (["employee", "accountant", "team_lead"].includes(me.role) && ac.site === false) || (ac.gestion === false && action.startsWith("pos-"));
      if (shut) return res.status(403).json({ error: "Page fermée par le contrôle.", code: "closed" });
    }
    if ((me.role === "seller" || me.role === "cashier") && !canRoute(me.role, action)) return res.status(403).json({ error: "Ce compte ne peut faire que la Caisse.", code: "forbidden" }); // Vendeur : seulement SELLER_ROUTES (state, pos-*, logout) ; tout le reste est refusé ici, avant toute route
    if (action !== "logout" && !impBy.has(me)) { // un compte emprunté par un admin n'est arrêté ni par la maintenance, ni par une déconnexion forcée, ni par les horaires : c'est l'admin qui agit
      const mm = await maintenanceMessage(me);
      if (mm) return res.status(503).json({ error: mm, code: 'maintenance' });
      if (forcePassed(me)) {
        const { force_logout_at: _f, access_until: _a, ...rest } = me;
        await sb.from(T.users).upsert({ id: me.id, data: rest, updated_at: new Date().toISOString() });
        return res.status(401).json({ error: "Le responsable t'a déconnecté. Tu peux te reconnecter pendant tes horaires de travail.", code: 'forced' });
      }
      const acc = await shiftAccess(me);
      if (!acc.ok) return res.status(401).json({ error: acc.message, code: 'shift' });
    }
    if (req.method === "POST" && req.headers.actionId && ONCE_ROUTES.includes(action)) return await onceRoute(action, req, res, me); // même numéro = même réponse, jamais deux fois
    if (action === "state" && req.method === "GET") return await state(req, res, me);
    if (action === "attendance" && req.method === "GET") return await attendanceRoute(req, res, me);
    if (action.startsWith("super-") && !isSuperUser(me)) return res.status(404).json({ error: "Introuvable." }); // ni l'admin ni personne d'autre : la route n'existe pas pour eux
    if (action === "super-accounts" && req.method === "GET") return await superAccounts(res);
    if (action === "super-account-save" && req.method === "POST") return await superAccountSave(req, res, me);
    if (action === "super-password" && req.method === "POST") return await superPassword(req, res, me);
    if (action === "super-backups" && req.method === "GET") return await backupsList(req, res, { ...me, role: "admin" });
    if (action === "super-backup-get" && req.method === "GET") return await backupGet(req, res, { ...me, role: "admin" });
    if (action === "super-backup-now" && req.method === "POST") return await backupNow(req, res, { ...me, role: "admin" });
    if (action === "super-errors" && req.method === "GET") return await errorsList(req, res, { ...me, role: "admin" });
    if (action === "super-error-update" && req.method === "POST") return await errorUpdate(req, res, { ...me, role: "admin" });
    if (action === "super-audit" && req.method === "GET") return await auditList(req, res, { ...me, role: "admin" });
    if (action === "super-health" && req.method === "GET") return await superHealth(res);
    if (action === "super-access" && req.method === "GET") return res.json({ access: await superAccess() });
    if (action === "super-access-save" && req.method === "POST") return await superAccessSave(req, res, me);
    if (action === "errors" && req.method === "GET") return await errorsList(req, res, me);
    if (action === "error-update" && req.method === "POST") return await errorUpdate(req, res, me);
    if (action === "backups" && req.method === "GET") return await backupsList(req, res, me);
    if (action === "backup-get" && req.method === "GET") return await backupGet(req, res, me);
    if (action === "backup-import" && req.method === "POST") return await backupImport(req, res, me);
    if (action === "backup-now" && req.method === "POST") return await backupNow(req, res, me);
    if (action === "stock-space-delete" && req.method === "POST") return await stockSpaceDelete(req, res, me);
    if (action === "audit-list" && req.method === "GET") return await auditList(req, res, me);
    if (action === "switch-account" && req.method === "POST") return await switchAccountRoute(req, res, me);
    if (action === "report-list" && req.method === "POST") return await reportList(req, res, me);
    if (action === "report-open" && req.method === "POST") return await reportOpen(req, res, me);
    if (action === "report-freeze" && req.method === "POST") return await reportFreeze(req, res, me);
    if (action === "post-decide" && req.method === "POST") return await postDecide(req, res, me);
    if (action === "work-entry" && req.method === "POST") return await workEntryRoute(req, res, me);
    if (action === "work-line-cancel" && req.method === "POST") return await workCancelRoute(req, res, me);
    if (action === "chat-mark" && req.method === "POST") return await chatMarkRoute(req, res, me);
    if (action === "chat-ephemeral" && req.method === "POST") return await chatEphemeralRoute(req, res, me);
    if (action === "sync" && req.method === "POST") return await sync(req, res, me);
    if (action === "prefs" && req.method === "GET") return await prefsGetRoute(req, res, me);
    if (action === "prefs-set" && req.method === "POST") return await prefsSetRoute(req, res, me);
    if (action === "reminders" && req.method === "GET") return await remListRoute(req, res, me);
    if (action === "reminder-save" && req.method === "POST") return await remSaveRoute(req, res, me);
    if (action === "reminder-delete" && req.method === "POST") return await remDeleteRoute(req, res, me);
    if (action === "reminder-snooze" && req.method === "POST") return await remSnoozeRoute(req, res, me);
    if (action === "reminder-cfg" && req.method === "POST") return await remCfgSetRoute(req, res, me);
    if (action === "assistant-memory" && req.method === "GET") return await memListRoute(req, res, me);
    if (action === "assistant-memory-save" && req.method === "POST") return await memSaveRoute(req, res, me);
    if (action === "assistant-memory-delete" && req.method === "POST") return await memDeleteRoute(req, res, me);
    if (action === "push-key" && req.method === "GET") return await pushKeyRoute(req, res, me);
    if (action === "push-subscribe" && req.method === "POST") return await pushSubscribeRoute(req, res, me);
    if (action === "push-prefs" && req.method === "POST") return await pushPrefsRoute(req, res, me);
    if (action === "push-unsubscribe" && req.method === "POST") return await pushUnsubscribeRoute(req, res, me);
    if (action === "push-test" && req.method === "POST") return await pushTestRoute(req, res, me);
    if (action === "news-vote" && req.method === "POST") return await newsAction('vote', req, res, me);
    if (action === "news-poll-close" && req.method === "POST") return await newsAction('poll-close', req, res, me);
    if (action === "news-react" && req.method === "POST") return await newsAction('react', req, res, me);
    if (action === "news-comment" && req.method === "POST") return await newsAction('comment', req, res, me);
    if (action === "news-comment-delete" && req.method === "POST") return await newsAction('comment-delete', req, res, me);
    if (action === "news-comment-react" && req.method === "POST") return await newsAction('comment-react', req, res, me);
    if (action === "typing" && req.method === "POST") return await typingPing(req, res, me);
    if (action === "typing" && req.method === "GET") return await typingList(req, res, me);
    if (action === "news-share" && req.method === "POST") return await newsAction('share', req, res, me);
    if (action === "news-submit" && req.method === "POST") return await newsSubmit(req, res, me);
    if (action === "news-decision" && req.method === "POST") return await newsDecision(req, res, me);
    if (action === "news-withdraw" && req.method === "POST") return await newsWithdraw(req, res, me);
    if (action === "news-edit" && req.method === "POST") return await newsEdit(req, res, me);
    if (action === "news-delete" && req.method === "POST") return await newsDelete(req, res, me);
    if (action === "story-list" && req.method === "GET") return await storyList(req, res, me);
    if (action === "story-create" && req.method === "POST") return await storyCreate(req, res, me);
    if (action === "story-seen" && req.method === "POST") return await storySeen(req, res, me);
    if (action === "story-delete" && req.method === "POST") return await storyDelete(req, res, me);
    if (action === "create-user" && req.method === "POST") return await createUser(req, res, me);
    if (action === "give-account" && req.method === "POST") return await giveAccount(req, res, me);
    if (action === "set-password" && req.method === "POST") return await setPassword(req, res, me);
    if (action === "totp-status" && req.method === "GET") return await totpStatus(req, res, me);
    if (action === "totp-start" && req.method === "POST") return await totpStart(req, res, me);
    if (action === "totp-enable" && req.method === "POST") return await totpEnable(req, res, me);
    if (action === "totp-disable" && req.method === "POST") return await totpDisable(req, res, me);
    if (action === "totp-new-backup" && req.method === "POST") return await totpNewBackup(req, res, me);
    if (action === "totp-reset" && req.method === "POST") return await totpReset(req, res, me);
    if (action === "logout" && req.method === "POST") return await logout(req, res, me);
    if (action === "reset-decision" && req.method === "POST") return await resetDecision(req, res, me);
    if (action === "access-decide" && req.method === "POST") return await accessDecide(req, res, me);
    if (action === "force-logout" && req.method === "POST") return await forceLogout(req, res, me);
    if (action === "signup-decision" && req.method === "POST") return await signupDecision(req, res, me);
    if (action === "invoice-issue" && req.method === "POST") return await invoiceIssue(req, res, me);
    if (action === "invoice-cancel" && req.method === "POST") return await invoiceCancel(req, res, me);
    if (action === "invoice-pay" && req.method === "POST") return await invoicePay(req, res, me);
    if (action === "invoice-void-payment" && req.method === "POST") return await invoiceVoidPayment(req, res, me);
    if (action === "pos-products" && req.method === "GET") return await posProductsRoute(req, res, me);
    if (action === "pos-sales" && req.method === "GET") return await posSalesRoute(req, res, me);
    if (action === "pos-plan" && req.method === "GET") return await posPlanRoute(req, res, me);
    if (action === "pos-plan-save" && req.method === "POST") return await posPlanSaveRoute(req, res, me);
    if (action === "pos-zone-assign" && req.method === "POST") return await posZoneAssignRoute(req, res, me);
    if (action === "pos-sale" && req.method === "POST") return await posSaleRoute(req, res, me);
    if (action === "pos-space-request" && req.method === "POST") return await posSpaceRequestRoute(req, res, me);
    if (action === "pos-product-add" && req.method === "POST") return await posProductAddRoute(req, res, me);
    if (action === "pos-upload" && req.method === "POST") return await posUploadRoute(req, res, me);
    if (action === "pos-space-decision" && req.method === "POST") return await posSpaceDecisionRoute(req, res, me);
    if (action === "pos-return" && req.method === "POST") return await posReturnRoute(req, res, me);
    if (action === "pos-exchange" && req.method === "POST") return await posExchangeRoute(req, res, me);
    if (action === "accounting-sync" && req.method === "POST") return await accountingSync(req, res, me);
    if (action === "accounting-post" && req.method === "POST") return await accountingPost(req, res, me);
    if (action === "accounting-reverse" && req.method === "POST") return await accountingReverse(req, res, me);
    if (action === "accounting-close" && req.method === "POST") return await accountingClose(req, res, me);
    if (action === "payroll-period" && req.method === "POST") return await payrollPeriod(req, res, me);
    if (action === "payroll-close" && req.method === "POST") return await payrollClose(req, res, me);
    if (action === "payroll-reopen" && req.method === "POST") return await payrollReopen(req, res, me);
    if (action === "payroll-pay" && req.method === "POST") return await payrollPay(req, res, me);
    if (action === "payroll-bonus" && req.method === "POST") return await payrollBonus(req, res, me);
    if (action === "payroll-bonus-delete" && req.method === "POST") return await payrollBonusDelete(req, res, me);
    if (action === "payroll-mine" && req.method === "POST") return await payrollMine(req, res, me);
    if (action === "chat-read" && req.method === "POST") return await chatRead(req, res, me);
    if (action === "queue" && req.method === "POST") return await queueRoute(req, res, me);
    if (action === "upload" && req.method === "POST") return await upload(req, res, me);
    if (action === "profile-request" && req.method === "POST") return await profileRequest(req, res, me);
    if (action === "profile-decision" && req.method === "POST") return await profileDecision(req, res, me);
    return res.status(404).json({ error: "Route inconnue." });
  } catch (e) {
    console.error("API error:", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});
