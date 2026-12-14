// Contrôle : champ de montant avec espacement des milliers. Lancer : npm run check:money-input
import fs from 'node:fs';
import { cleanMoney } from '../src/components/MoneyInput';
import { groupDigits } from '../src/utils/formatUtils';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) fails++; console.log(`${c ? 'OK  ' : 'ECHEC'} ${m}`); };
ok(cleanMoney('12 500') === '12500' && cleanMoney('12 500') === '12500' && cleanMoney('1a2b') === '12', 'les espaces et les lettres sont retirés : la valeur gardée reste des chiffres simples');
ok(cleanMoney('1 250,5', true) === '1250.5' && cleanMoney('1.2.3', true) === '1.23', 'en mode décimal : une seule virgule/point, convertie en point');
ok(groupDigits('1250000') === '1 250 000' && groupDigits('999') === '999' && groupDigits('') === '', 'l\'affichage met un espace tous les 3 chiffres');
const src = (p: string) => fs.readFileSync(p, 'utf8');
for (const [f, tag] of [
  ['src/views/admin/StockTab.tsx', 'df-product-price'], ['src/views/admin/StockTab.tsx', 'value={pEdit.buy}'], ['src/views/admin/StockTab.tsx', 'value={mEdit.cost}'],
  ['src/views/admin/PurchaseOrdersSection.tsx', 'value={l.cost}'], ['src/views/admin/BudgetsCard.tsx', 'value={editor[c]'], ['src/views/admin/InvoicesView.tsx', 'value={l.price}'],
  ['src/views/admin/InvoicesView.tsx', 'value={pay.amount}'], ['src/views/admin/PlanVsActualCard.tsx', 'value={rev}'], ['src/views/admin/FinanceTab.tsx', 'value={editor.amount}'],
  ['src/components/PosSettingsSection.tsx', 'value={retMax}'], ['src/components/pos/PosSellerReturnSheet.tsx', 'value={paidText}'],
] as const) ok(new RegExp(`<MoneyInput[^\\n]*${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|<MoneyInput[^\\n]*\\n[^\\n]*${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(src(f)), `${f.split('/').pop()} : « ${tag} » utilise le champ de montant`);
ok(/data-pf-sell/.test(src('src/views/admin/StockTab.tsx')) && /<MoneyInput[^\n]*data-pf-sell|<MoneyInput[^\n]*name="df-product-price"/.test(src('src/views/admin/StockTab.tsx')), 'fiche produit : le prix de vente garde son repère data-pf-sell');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.');
process.exit(fails ? 1 : 0);
