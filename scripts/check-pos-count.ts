// Contrôle C11.6 : comptage des espèces, écart et stockage local sans écriture financière.
import fs from 'node:fs';
import { countDifference, countStorageKey, countSummary, expectedCashWithFund, parseCount, purgePosCounts, readPosCount, savePosCount } from '../src/utils/posCount';

let n = 0, failures = 0;
const ok = (condition: boolean, message: string) => { n++; if (!condition) { failures++; console.log(`ECHEC ${message}`); } else console.log(`OK    ${message}`); };
class FakeStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

ok(parseCount('1 500') === 1500 && parseCount('1500,5') === 1501, 'montants malgaches lus et arrondis à l’Ar');
ok(parseCount('') === null && parseCount('-1') === null && parseCount('abc') === null && parseCount(1e15) === null, 'montants vides, négatifs, illisibles ou trop grands refusés');
ok(expectedCashWithFund(10000, 7100) === 17100 && expectedCashWithFund(null, 7100) === null, 'attendu = fond + espèces nettes');
ok(countDifference(17100, 17100).status === 'exact' && countDifference(16000, 17100).delta === -1100, 'compte juste et écart négatif');
ok(countDifference(18000, 17100).status === 'over' && countDifference(18000, 17100).delta === 900, 'écart positif');
ok(countDifference(null, 17100).status === 'invalid' && countDifference(null, null).status === 'empty', 'comptage incomplet signalé');
ok(countSummary(10000, 17100, 16000, true).includes('Il manque'), 'message français « Il manque »');
ok(countSummary(10000, 17100, 18000, false).includes('extra'), 'message anglais « extra »');

const s = new FakeStorage();
s.setItem(countStorageKey('2026-10-01'), JSON.stringify({ fond: 1, counted: 2 }));
s.setItem(countStorageKey('2026-11-15'), JSON.stringify({ fond: 3, counted: 4 }));
s.setItem('delta_pos_count_bad', '{');
purgePosCounts(s, '2026-12-06');
ok(s.getItem(countStorageKey('2026-10-01')) === null && s.getItem(countStorageKey('2026-11-15')) !== null && s.getItem('delta_pos_count_bad') === null, 'purge après 30 jours et suppression des clés invalides');
savePosCount(s, '2026-12-06', { fond: 5000, counted: 12100 });
ok(JSON.stringify(readPosCount(s, '2026-12-06')) === JSON.stringify({ fond: 5000, counted: 12100 }), 'fond et comptage conservés par jour');
savePosCount(s, '2026-12-06', { fond: null, counted: null });
ok(readPosCount(s, '2026-12-06') === null, 'ligne vide supprimée');

const sales = fs.readFileSync('src/components/pos/PosSales.tsx', 'utf8');
const page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/data-pos-count-fond/.test(sales) && /data-pos-count-counted/.test(sales) && /data-pos-count-result/.test(sales), 'écran responsable : deux champs et résultat');
ok(/expectedCashWithFund/.test(sales) && /savePosCount/.test(sales) && /Copier le récapitulatif/.test(sales), 'écran : attendu avec fond, sauvegarde locale et résumé');
ok(/<PosSales/.test(page) && !/PosSales|data-pos-cash-count|PosCount/.test(seller), 'clôture réservée à l’écran responsable');

console.log(`${n - failures}/${n} contrôles réussis`);
if (failures) process.exit(1);
