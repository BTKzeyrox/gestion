// Caisse C9 : moyens de paiement d'une vente (espèces, mobile money, carte, mixte). Règle PURE : aucun écran, aucun réseau, aucune horloge.
// Une vente reste UNE seule ligne d'argent « Ventes » (le total) : le moyen est écrit dans `payment_method` de cette ligne (« espèces », « mobile money », « carte » ou « mixte »),
// et pour « mixte » les parts sont écrites dans la note (« payé : espèces 5000, mobile money 9150 ») ; une référence facultative (« réf … ») peut suivre.
// N'importe PAS utils/pos.ts (pos.ts importe ce fichier). Utilisé par : utils/pos.ts (buildSale), utils/posClosing.ts, components/pos/PosPaySheet.tsx. Contrôle : npm run check:pos-pay.
// Interrupteur : Réglages > Conditions > Caisse > « Moyens de paiement » (payments), éteint au départ.
export type PayMethod = 'cash' | 'mobile' | 'card' | 'mixed';
/** Parts d'un paiement, en Ar entiers. `cash` = ce qui est payé en espèces (peut être 0). */
export interface PayParts { cash: number; mobile: number; card: number }
export interface SalePay { method: PayMethod; mobile?: number; card?: number; ref?: string }

/** Ce qui est écrit dans `payment_method` (français, stable : sert à classer les lignes plus tard). */
export const PAY_STORED: Record<PayMethod, string> = { cash: 'espèces', mobile: 'mobile money', card: 'carte', mixed: 'mixte' };
export const PAY_LABEL: Record<PayMethod, { fr: string; en: string }> = {
  cash: { fr: 'Espèces', en: 'Cash' }, mobile: { fr: 'Mobile money', en: 'Mobile money' }, card: { fr: 'Carte', en: 'Card' }, mixed: { fr: 'Mixte', en: 'Mixed' },
};
export const PAY_REF_MAX = 30;

export type PayError = 'parts' | 'ref';
export type SplitResult = { ok: true; parts: PayParts } | { ok: false; error: PayError };

const wholeAr = (n: unknown): number => { const x = Number(n); return Number.isFinite(x) && x >= 0 ? Math.round(x) : NaN; };
/** Référence facultative (ex. numéro de transaction mobile) : 1 à 30 signes parmi lettres, chiffres, espace, . _ / - ; vide = aucune. */
export const cleanRef = (r: unknown): string | null => { const s = String(r ?? '').trim(); return s === '' ? '' : /^[A-Za-z0-9 ._\/-]{1,30}$/.test(s) ? s : null; };

/** Répartition d'un total selon le moyen choisi. Espèces / mobile / carte : tout le total. Mixte : mobile + carte donnés, le reste en espèces ; refus si mobile + carte dépasse le total ou si un montant est illisible. */
export function splitPay(total: number, pay: SalePay | undefined): SplitResult {
  if (!pay || pay.method === 'cash') return { ok: true, parts: { cash: total, mobile: 0, card: 0 } };
  if (cleanRef(pay.ref) === null) return { ok: false, error: 'ref' };
  if (pay.method === 'mobile') return { ok: true, parts: { cash: 0, mobile: total, card: 0 } };
  if (pay.method === 'card') return { ok: true, parts: { cash: 0, mobile: 0, card: total } };
  const mobile = wholeAr(pay.mobile ?? 0), card = wholeAr(pay.card ?? 0);
  if (Number.isNaN(mobile) || Number.isNaN(card) || mobile + card > total) return { ok: false, error: 'parts' };
  return { ok: true, parts: { cash: total - mobile - card, mobile, card } };
}

/** Le moyen écrit dans `payment_method` : un mixte dont une seule part reste non nulle s'écrit comme ce moyen seul. */
export function storedMethod(pay: SalePay | undefined, parts: PayParts): string {
  if (!pay || pay.method === 'cash') return PAY_STORED.cash;
  if (pay.method === 'mixed') {
    const used = (['cash', 'mobile', 'card'] as const).filter(k => parts[k] > 0);
    if (used.length === 1) return PAY_STORED[used[0]];
    return PAY_STORED.mixed;
  }
  return PAY_STORED[pay.method];
}

/** Fin de la note de la ligne d'argent : « payé : espèces 5000, mobile money 9150 » (seulement pour un mixte) puis « réf … ». Vide pour les espèces seules sans référence. */
export function payNote(pay: SalePay | undefined, parts: PayParts): string {
  const out: string[] = [];
  if (pay && pay.method === 'mixed' && storedMethod(pay, parts) === PAY_STORED.mixed) {
    const list: string[] = [];
    if (parts.cash > 0) list.push(`${PAY_STORED.cash} ${parts.cash}`);
    if (parts.mobile > 0) list.push(`${PAY_STORED.mobile} ${parts.mobile}`);
    if (parts.card > 0) list.push(`${PAY_STORED.card} ${parts.card}`);
    out.push(`payé : ${list.join(', ')}`);
  } else if (pay && pay.method !== 'cash') out.push(storedMethod(pay, parts));
  const ref = cleanRef(pay?.ref);
  if (ref) out.push(`réf ${ref}`);
  return out.join(' · ');
}

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export type PayClass = 'cash' | 'mobile' | 'card' | 'mixed' | 'other';
/** Classe un `payment_method` écrit par la caisse ou à la main (« Espèces », « Mobile Money », « MVola », « Carte »…). Vide = espèces (comme avant). */
export function classifyMethod(label: unknown): PayClass {
  const s = fold(String(label ?? ''));
  if (s === '' || s.startsWith('esp') || s === 'cash') return 'cash';
  if (s === 'mixte' || s === 'mixed') return 'mixed';
  if (/mobile|mvola|orange|airtel|money/.test(s)) return 'mobile';
  if (/carte|card|visa|master/.test(s)) return 'card';
  return 'other';
}

/** Les parts d'une ligne d'argent (méthode + note). Un mixte dont la note ne se lit pas compte tout en « other » : jamais de montant perdu ni inventé. */
export function partsOfEntry(entry: { amount_ar: number; payment_method?: string; note?: string }): PayParts & { other: number } {
  const total = entry.amount_ar;
  const c = classifyMethod(entry.payment_method);
  if (c === 'cash') return { cash: total, mobile: 0, card: 0, other: 0 };
  if (c === 'mobile') return { cash: 0, mobile: total, card: 0, other: 0 };
  if (c === 'card') return { cash: 0, mobile: 0, card: total, other: 0 };
  if (c === 'mixed') {
    const m = /payé : ([^·]+)/.exec(String(entry.note ?? ''));
    if (m) {
      const parts: PayParts = { cash: 0, mobile: 0, card: 0 };
      let sum = 0, bad = false;
      for (const piece of m[1].split(',')) {
        const p = /^\s*(espèces|mobile money|carte) (\d+)\s*$/.exec(piece);
        if (!p) { bad = true; break; }
        const k = p[1] === 'espèces' ? 'cash' : p[1] === 'mobile money' ? 'mobile' : 'card';
        parts[k] += Number(p[2]); sum += Number(p[2]);
      }
      if (!bad && sum === total) return { ...parts, other: 0 };
    }
  }
  return { cash: 0, mobile: 0, card: 0, other: total };
}
