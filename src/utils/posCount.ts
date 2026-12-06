// Caisse C11.6 : fond de caisse et espèces comptées, sans écriture serveur ni argent. Règles pures et stockage local protégé.
import { parseAmount, MAX_AMOUNT } from './finance';

export const COUNT_PREFIX = 'delta_pos_count_';
export const COUNT_RETENTION_DAYS = 30;
export interface PosCount { fond: number | null; counted: number | null }
export type CountStatus = 'empty' | 'invalid' | 'exact' | 'short' | 'over';

export const parseCount = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = parseAmount(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) return null;
  return Math.round(n);
};

export const expectedCashWithFund = (fond: number | null, expectedSalesCash: number): number | null => {
  if (fond === null || !Number.isFinite(fond) || fond < 0) return null;
  const e = Number(expectedSalesCash);
  return Number.isFinite(e) ? Math.round(fond) + Math.round(e) : null;
};

export const countDifference = (counted: number | null, expected: number | null): { status: CountStatus; delta: number | null } => {
  if (counted === null && expected === null) return { status: 'empty', delta: null };
  if (counted === null || expected === null) return { status: 'invalid', delta: null };
  const delta = Math.round(counted - expected);
  return { status: delta === 0 ? 'exact' : delta < 0 ? 'short' : 'over', delta };
};

export const countStorageKey = (date: string): string => `${COUNT_PREFIX}${date}`;
const validDate = (date: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(`${date}T00:00:00Z`).getTime());
const dayAge = (date: string, today: string): number => Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);

export const purgePosCounts = (storage: Storage | null | undefined, today: string): void => {
  if (!storage || !validDate(today)) return;
  try {
    const remove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(COUNT_PREFIX)) continue;
      const date = key.slice(COUNT_PREFIX.length);
      if (!validDate(date) || dayAge(date, today) > COUNT_RETENTION_DAYS || dayAge(date, today) < 0) remove.push(key);
    }
    remove.forEach(key => storage.removeItem(key));
  } catch { /* stockage indisponible : le comptage reste seulement à l'écran */ }
};

export const readPosCount = (storage: Storage | null | undefined, date: string): PosCount | null => {
  if (!storage || !validDate(date)) return null;
  try {
    const raw = storage.getItem(countStorageKey(date));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<PosCount>;
    const fond = parseCount(v.fond), counted = parseCount(v.counted);
    return fond === null && counted === null ? null : { fond, counted };
  } catch { return null; }
};

export const savePosCount = (storage: Storage | null | undefined, date: string, value: PosCount, today = date): void => {
  if (!storage || !validDate(date)) return;
  try {
    purgePosCounts(storage, today);
    if (value.fond === null && value.counted === null) storage.removeItem(countStorageKey(date));
    else storage.setItem(countStorageKey(date), JSON.stringify({ fond: value.fond, counted: value.counted }));
  } catch { /* stockage indisponible : aucune erreur visible ne doit casser la Caisse */ }
};

export const countSummary = (fond: number | null, expected: number | null, counted: number | null, fr: boolean): string => {
  const d = countDifference(counted, expected);
  if (d.status === 'empty' || d.status === 'invalid') return fr ? 'Comptage incomplet' : 'Counting incomplete';
  const money = Math.abs(d.delta ?? 0).toLocaleString(fr ? 'fr-FR' : 'en-US');
  if (d.status === 'exact') return fr ? 'Compte juste' : 'Exact count';
  if (d.status === 'short') return fr ? `Il manque ${money} Ar` : `${money} Ar missing`;
  return fr ? `En trop ${money} Ar` : `${money} Ar extra`;
};
