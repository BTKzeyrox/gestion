// Contrôle du paiement en ESPÈCES de la Caisse : les vraies coupures de l'Ariary qui s'additionnent, le « reçu » et le « à rendre » seulement. Reprend les exemples de BTK.
// Lancer : npm run check:pos-cash. Les vrais clics : npm run test:dom:pos-cash (scripts/manual/pos-cash-dom.tsx).
import { readFileSync } from 'node:fs';
import { MG_NOTES, addNote, cashStatus, quickCashAmounts, receivedAmount } from '../src/utils/posCash';
import { changeDue } from '../src/utils/pos';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
/** Suite de billets touchés pour un total à payer : le reçu et ce que l'écran montre à chaque appui. */
const run = (due: number, notes: number[]) => { let r = ''; const steps: { received: number; status: ReturnType<typeof cashStatus> }[] = []; for (const x of notes) { r = addNote(r, x); steps.push({ received: receivedAmount(r), status: cashStatus(due, r) }); } return { r, steps, last: steps[steps.length - 1] }; };

// --- les coupures qui existent ---
ok(JSON.stringify([...MG_NOTES]) === '[100,200,500,1000,2000,5000,10000,20000]', 'les 8 coupures de l\'Ariary : 100, 200, 500, 1 000, 2 000, 5 000, 10 000, 20 000');
ok(!(MG_NOTES as readonly number[]).includes(50000) && !(MG_NOTES as readonly number[]).includes(100000) && !(MG_NOTES as readonly number[]).includes(1), 'pas de billet de 50 000 ni de 100 000 (le plus gros est 20 000)');

// --- les exemples de BTK ---
let x = run(38500, [20000, 20000]);
ok(x.r === '40000' && x.last.status.kind === 'ok' && (x.last.status as any).change === 1500, '38 500 : 20 000 + 20 000 = 40 000 reçus, à rendre 1 500');
ok(x.steps[0].status.kind === 'short' && (x.steps[0].status as any).missing === 18500, '38 500 : après le premier 20 000, « il manque 18 500 »');
x = run(38500, [20000, 10000, 5000, 2000, 2000]);
ok(x.r === '39000' && (x.last.status as any).change === 500, '38 500 : 20 000 + 10 000 + 5 000 + 2 000 + 2 000 = 39 000 reçus, à rendre 500');
ok(cashStatus(38500, '39000').kind === 'ok' && (cashStatus(38500, '39000') as any).change === 500, '38 500 : je tape 39 000 au clavier, à rendre 500');
x = run(38500, [20000]);
ok(x.last.status.kind === 'short' && (x.last.status as any).missing === 18500, '38 500 : seulement 20 000 → « il manque 18 500 »');
ok((cashStatus(38500, '38500') as any).change === 0 && cashStatus(38500, '38500').kind === 'ok', '38 500 : le compte juste (Exact) → à rendre 0');
x = run(67300, [20000, 20000, 20000, 5000, 2000, 500]);
ok(x.steps.map(s => s.received).join() === '20000,40000,60000,65000,67000,67500', '67 300 : le reçu grandit à chaque billet (20 000, 40 000, 60 000, 65 000, 67 000, 67 500)');
ok(x.steps[0].status.kind === 'short' && (x.steps[0].status as any).missing === 47300 && (x.steps[2].status as any).missing === 7300 && (x.steps[4].status as any).missing === 300, '67 300 : il manque 47 300, puis 7 300, puis 300 pendant qu\'on touche');
ok(x.last.status.kind === 'ok' && (x.last.status as any).change === 200, '67 300 : au dernier billet (500) : reçu 67 500, à rendre 200');
x = run(12700, [10000, 2000, 1000]); ok(x.r === '13000' && (x.last.status as any).change === 300, '12 700 : 10 000 + 2 000 + 1 000 = 13 000, à rendre 300');
x = run(24900, [20000, 5000]); ok(x.r === '25000' && (x.last.status as any).change === 100, '24 900 : 20 000 + 5 000, à rendre 100');
x = run(3600, [2000, 1000, 500, 200]); ok(x.r === '3700' && (x.last.status as any).change === 100, '3 600 : 2 000 + 1 000 + 500 + 200 = 3 700, à rendre 100');
x = run(138500, Array(7).fill(20000)); ok(x.r === '140000' && (x.last.status as any).change === 1500, '138 500 : 20 000 touché 7 fois = 140 000, à rendre 1 500');
x = run(4700, [5000]); ok((x.last.status as any).change === 300, '4 700 : 5 000 → à rendre 300');

// --- le champ « Reçu » ---
ok(addNote('', 5000) === '5000' && addNote('   ', 200) === '200', 'champ vide : la coupure devient le reçu');
ok(addNote('39 000', 1000) === '40000' && addNote('39000', 1000) === '40000' && addNote('1500,6', 500) === '2001', 'un montant tapé au clavier (avec espace, virgule) : la coupure s\'y ajoute');
ok(addNote('abc', 500) === '500' && addNote('-300', 500) === '500', 'texte ou nombre négatif dans le champ : repart de 0 (jamais NaN)');
ok(addNote('1000', 50000) === '1000' && addNote('1000', 1) === '1000' && addNote('1000', NaN) === '1000', 'une coupure qui n\'existe pas (50 000, 1, NaN) : le montant ne change pas');
ok(addNote('999999999999', 20000) === '999999999999', 'au-delà du maximum accepté : refusé, le montant ne change pas');
ok(receivedAmount('') === 0 && receivedAmount('x') === 0 && receivedAmount('12 500') === 12500, 'montant lu : vide ou faux = 0, « 12 500 » = 12500');

// --- reçu / pas assez / à rendre ---
ok(cashStatus(1000, '').kind === 'empty' && cashStatus(1000, '   ').kind === 'empty', 'rien reçu : « — »');
ok(cashStatus(1000, 'abc').kind === 'invalid' && cashStatus(1000, '-5').kind === 'invalid' && cashStatus(1000, '1e99').kind === 'invalid', 'texte, négatif, énorme : « montant invalide »');
ok((cashStatus(1000, '999') as any).missing === 1 && (cashStatus(1000, '1000') as any).change === 0 && (cashStatus(1000, '1001') as any).change === 1, 'à une unité près : il manque 1 / compte juste / à rendre 1');
ok((cashStatus(1000, '999,6') as any).change === 0, '999,6 arrondi à 1 000 : compte juste');
// accord avec la règle qui valide la vente
let agree = true;
for (const due of [100, 4700, 38500, 67300]) for (const r of ['', '0', '50', '4700', '5000', '38500', '40000', '67500', 'abc']) {
  const a = cashStatus(due, r), b = changeDue(due, r);
  if (r !== '' && ((a.kind === 'ok') !== b.ok)) agree = false;
  if (a.kind === 'ok' && b.ok && a.change !== b.change) agree = false;
}
ok(agree, 'cashStatus (ce qu\'on voit) et changeDue (ce qui valide la vente) sont toujours d\'accord : 36 combinaisons');

// --- montants rapides : le bouton remplit le total reçu, il n'ajoute pas une coupure ---
ok(JSON.stringify(quickCashAmounts(7500)) === '[7500,10000,20000]', '7 500 : Exact, 10 000 et 20 000 proposés');
ok(JSON.stringify(quickCashAmounts(1700)) === '[1700,2000,5000,10000]', '1 700 : Exact, 2 000, 5 000 et 10 000 proposés');
ok(JSON.stringify(quickCashAmounts(23000)) === '[23000,25000,30000,40000]', '23 000 : montants totaux composables proposés');
ok(JSON.stringify(quickCashAmounts(5000)) === '[5000,6000,10000,20000]', '5 000 : Exact, 6 000, 10 000 et 20 000 proposés');
ok(quickCashAmounts(0).length === 0 && quickCashAmounts(-1).length === 0, 'total nul ou négatif : aucun montant rapide');

// --- câblage dans la fenêtre de paiement ---
const sh = readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8').replace(/\s+/g, ' ');
ok(/quickCashAmounts\(cashDue\)/.test(sh) && /setReceived\(String\(amount\)\)/.test(sh) && /data-pos-quick-amount/.test(sh), 'fenêtre de paiement : les boutons remplissent directement le montant total reçu');
ok(/data-pos-exact/.test(sh) && /amount === cashDue/.test(sh) && /data-pos-clear/.test(sh) && /setReceived\(''\)/.test(sh), '« Exact » (le total en espèces) et « Effacer » (repart à 0)');
ok(/Touchez le montant total/.test(sh) && !/MG_NOTES\.map/.test(sh) && !/data-pos-note=/.test(sh), 'aucun bouton par billet et explication claire du montant total');
ok(/Il manque/.test(sh) && /data-pos-missing/.test(sh) && /data-pos-change/.test(sh) && /cashStatus\(cashDue, received\)/.test(sh), '« Il manque … » quand c\'est trop peu, « À rendre … » sinon');
ok(!/ \+ \$\{|détail|répartition|=\s*1 000 \+ 500/i.test(sh), 'aucun détail des billets : seulement le reçu et le à rendre');
ok(/aria-label=\{`\$\{amount === cashDue \? t\('Montant exact', 'Exact amount'\) : t\('Montant reçu', 'Amount received'\)\} \$\{amount\.toLocaleString\('fr-FR'\)\} Ar`\}/.test(sh) && /min-h-\[48px\]/.test(sh), 'boutons lisibles par un lecteur d\'écran (« Montant reçu 20 000 Ar ») et assez grands (48 px)');
ok(/MAX_AMOUNT/.test(readFileSync('src/utils/posCash.ts', 'utf8')) && !/\bdb\b/.test(readFileSync('src/utils/posCash.ts', 'utf8').replace(/\/\/[^\n]*/g, '')), 'règles pures : plafond de montant respecté, aucun accès à la base');
console.log(`\n${n - fails}/${n} contrôles OK`);
process.exit(fails ? 1 : 0);
