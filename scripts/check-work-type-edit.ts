// E8 : changer le lien avec le stock d'un type de travail déjà créé. Seul le lien change ; le reste du type et les autres types ne bougent pas. Lancer : npm run check:work-type-edit
import { readFileSync } from 'node:fs';
import { withStockLink } from '../src/utils/workTypeStockEdit';
import { cwValidate } from '../src/utils/customWorkTypes';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));

const mk = (x: any) => { const v = cwValidate(x); if (!v.ok) throw new Error('fixture : ' + v.error); return v.value; };
const bottles = mk({ id: 'c-bouteilles', name: { fr: 'Bouteilles', en: 'Bottles' }, measure: 'quantity', pay: 'piece', entry: ['admin', 'team_lead'], unit: { fr: 'bouteille', en: 'bottle' } });
const sold = mk({ id: 'c-ventes', name: { fr: 'Ventes', en: 'Sales' }, measure: 'sales', pay: 'commission', entry: ['admin'] });
const linked = mk({ id: 'c-sacs', name: { fr: 'Sacs', en: 'Bags' }, measure: 'quantity', pay: 'piece', entry: ['admin'], unit: { fr: 'sac', en: 'bag' }, stock: { mode: 'in', product_id: 'prod-abc1', per_unit: 2 } });
const list = [bottles, sold, linked];

// ajouter un lien à un type qui n'en a pas
let r = withStockLink(list, 'c-bouteilles', { mode: 'in', product_id: 'prod-abc9', per_unit: 1 });
ok(r.ok && (r.type as any).stock.product_id === 'prod-abc9' && (r.type as any).stock.mode === 'in', 'ajouter un lien « la production fait monter le stock »');
if (r.ok) {
  const { stock: _s, ...rest } = r.type; void _s; const { stock: _t, ...before } = bottles as any; void _t;
  eq(rest, before, 'le nom, la mesure, la paie, qui saisit et l\'unité restent exactement les mêmes');
  eq(r.list.filter(t => t.id !== 'c-bouteilles'), [sold, linked], 'les autres types ne bougent pas');
  eq(r.list.map(t => t.id), ['c-bouteilles', 'c-ventes', 'c-sacs'], 'même ordre dans la liste');
}
// changer le produit et la quantité
r = withStockLink(list, 'c-sacs', { mode: 'out', product_id: 'prod-abc2', per_unit: 0.5 });
ok(r.ok && (r.type as any).stock.mode === 'out' && (r.type as any).stock.per_unit === 0.5 && (r.type as any).stock.product_id === 'prod-abc2', 'changer le produit, le sens (le travail consomme) et la quantité par unité');
// signal seulement
r = withStockLink(list, 'c-bouteilles', { mode: 'gap' });
ok(r.ok && JSON.stringify((r.type as any).stock) === JSON.stringify({ mode: 'gap' }), 'seulement un signal d\'écart');
// retirer le lien
r = withStockLink(list, 'c-sacs', undefined);
ok(r.ok && !('stock' in (r.type as any)), 'retirer le lien : la clé « stock » disparaît');
// refus
eq(withStockLink(list, 'c-ventes', { mode: 'in', product_id: 'prod-abc1', per_unit: 1 }), { ok: false, error: 'stock' }, 'un type « ventes » ne peut pas avoir de lien avec le stock (refus, comme à la création)');
eq(withStockLink(list, 'c-bouteilles', { mode: 'in', product_id: '', per_unit: 1 }), { ok: false, error: 'stock' }, 'produit vide : refusé');
eq(withStockLink(list, 'c-bouteilles', { mode: 'in', product_id: 'prod-abc1', per_unit: 0 }), { ok: false, error: 'stock' }, 'quantité 0 : refusée');
eq(withStockLink(list, 'c-bouteilles', { mode: 'in', product_id: 'prod-abc1', per_unit: -3 }), { ok: false, error: 'stock' }, 'quantité négative : refusée');
eq(withStockLink(list, 'introuvable', undefined), { ok: false, error: 'missing' }, 'type introuvable : refusé');
ok(JSON.stringify(list) === JSON.stringify([bottles, sold, linked]), 'la liste d\'origine n\'est jamais modifiée');
eq(withStockLink(list, 'c-ventes', undefined).ok, true, 'retirer le lien d\'un type sans lien : accepté, rien ne change');

// le magasin et l'écran
const st = readFileSync('src/db/parts/settings.ts', 'utf8');
ok(/setCustomWorkTypeStock[\s\S]{0,220}if \(this\.currentUser\?\.role !== 'admin'\) return/.test(st), 'magasin : changer le lien = responsable seul');
ok(/withStockLink\(this\.getCustomWorkTypes\(\), id, stock\)[\s\S]*updateSettings\(\{ work_types: r\.list \}\)/.test(st), 'magasin : enregistre la liste des types comme à la création (aucune route serveur nouvelle)');
const c = readFileSync('src/components/CustomWorkTypes.tsx', 'utf8');
ok(/data-cwt-edit-stock/.test(c) && /x\.measure === 'quantity' && editId !== x\.id/.test(c), 'écran : bouton « Changer le lien avec le stock », seulement pour les types « quantité »');
ok(/db\.setCustomWorkTypeStock\(editId, stock\)/.test(c) && /data-cwt-edit-save/.test(c), 'écran : « Enregistrer le lien » appelle le magasin');
ok(/Ne change que les prochaines validations/.test(c), 'écran : dit que les lignes déjà validées ne bougent pas');
const cw = readFileSync('src/utils/customWorkTypes.ts', 'utf8');
ok(!/withStockLink|workTypeStockEdit/.test(cw), 'utils/customWorkTypes.ts non modifié (copie exacte dans le serveur)');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
