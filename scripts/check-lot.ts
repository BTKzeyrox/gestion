// Prix du lot, moyenne pondérée, raison des pertes.
import { lotCost, weightedBuyPrice, lossNote, lossReasonOf } from '../src/utils/stock';
let ok = 0, bad = 0;
const eq = (n: string, a: unknown, b: unknown) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.error('KO', n, JSON.stringify(a), '!=', JSON.stringify(b)); } };
// 5 cartons × 24 à 30 000 + transport 10 000, 10 cassées : total 160 000, 110 vendables, 1 455 Ar
eq('lot', lotCost({ cartons: 5, perCarton: 24, cartonPrice: 30000, transport: 10000, broken: 10 }), { ok: true, pieces: 120, sellable: 110, total: 160000, unit: 1455 });
eq('lot sans casse', lotCost({ cartons: '2', perCarton: '10', cartonPrice: '5 000' }), { ok: true, pieces: 20, sellable: 20, total: 10000, unit: 500 });
eq('cartons 0', lotCost({ cartons: 0, perCarton: 10, cartonPrice: 100 }), { ok: false, error: 'cartons' });
eq('prix 0', lotCost({ cartons: 1, perCarton: 10, cartonPrice: 0 }), { ok: false, error: 'price' });
eq('tout cassé', lotCost({ cartons: 1, perCarton: 10, cartonPrice: 100, broken: 10 }), { ok: false, error: 'broken' });
eq('transport <0', lotCost({ cartons: 1, perCarton: 10, cartonPrice: 100, transport: -5 }), { ok: false, error: 'transport' });
eq('pondérée', weightedBuyPrice(10, 100, 10, 200), 150);
eq('pondérée stock 0', weightedBuyPrice(0, 100, 10, 200), 200);
eq('pondérée stock <0', weightedBuyPrice(-3, 100, 10, 200), 200);
eq('pondérée ancien prix 0', weightedBuyPrice(10, 0, 10, 200), 200);
eq('pondérée sans prix', weightedBuyPrice(10, 100, 10, 0), 100);
eq('note', lossNote('Vol', ' 2 assiettes '), 'Perte : Vol — 2 assiettes');
eq('raison', lossReasonOf('Perte : Casse — x'), 'Casse');
eq('raison autre note', lossReasonOf('Vente #1'), null);
console.log(`${ok} OK, ${bad} KO`); if (bad) process.exit(1);
