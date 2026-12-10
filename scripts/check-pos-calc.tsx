// Contrôle de la calculatrice de la Caisse : résultat EN DIRECT (sans « = »), un seul champ fusionné (plus de ligne vide), historique EFFACÉ après 1 h (règles + magasin avec horloge et minuterie simulées).
// Lancer : npm run check:pos-calc. L'essai avec de vrais clics et le temps qui passe : npm run test:dom:pos-calc (scripts/manual/pos-calc-dom.tsx).
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { calcInitial, calcPress, type CalcKey } from '../src/utils/pos';
import { calcEditAtCaret, calcSetCaret, calcFinish, calcLive, calcLiveAmount, calcPressX, calcRecall, tailExpr, type CalcXState } from '../src/utils/posCalc';
import { HISTORY_MAX, HISTORY_TTL_MS, addEntry, createHistoryStore, minutesLeft, parseHistory, pruneHistory, serializeHistory, type HistoryEntry } from '../src/utils/posCalcHistory';
import { PosCalculator } from '../src/components/pos/PosCalculator';
import { calcSession, createCalcSession } from '../src/utils/posCalcSession';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '+', '-', '×', '÷', '%', '=', 'C', '⌫']);
const run = (keys: string): CalcXState => [...keys].reduce((st, k) => calcPressX(st, k as CalcKey), calcInitial() as CalcXState);
const live = (keys: string) => calcLive(run(keys));
const MIN = 60_000;

// ---------- 1) Résultat en direct et expression ----------
let l = live('2+3');
ok(l.expr === '2 + 3' && l.value === '5' && l.preview, '2 + 3 : le résultat 5 est déjà affiché, sans « = »');
l = live('2+3×4');
ok(l.expr === '2 + 3 × 4' && l.value === '20' && l.preview, '2 + 3 × 4 : expression complète, résultat 20 en direct (même règle que « = »)');
l = live('2+');
ok(l.expr === '2 +' && l.value === '2' && !l.preview, 'opérateur tout juste tapé : on garde le nombre, pas de faux résultat');
l = live('12');
ok(l.expr === '' && l.value === '12' && !l.preview, 'un seul nombre : pas d\'expression, pas d\'aperçu');
l = live('');
ok(l.expr === '' && l.value === '0' && !l.preview && !l.error, 'calculatrice neuve : 0');
ok(live('2+×3').expr === '2 × 3' && live('2+×3').value === '6', 'on change d\'avis sur l\'opérateur : « 2 + × 3 » devient « 2 × 3 » = 6');
ok(live('1,5+2,5').expr === '1,5 + 2,5' && live('1,5+2,5').value === '4', 'virgules : 1,5 + 2,5 = 4');
ok(live('200+10%').value === '220' && live('200+10%').expr === '200 + 20', '200 + 10 % : 220 en direct (le % devient 20)');
ok(live('50%').value === '0,5' && live('50%').expr === '', '50 % seul : 0,5');
ok(live('3-5').value === '-2' && live('3-5').expr === '3 - 5'.replace('-', '−'), '3 − 5 : -2 en direct, le signe moins est écrit « − »');
ok(live('0,1+0,2').value === '0,3', 'pas d\'erreur d\'arrondi : 0,1 + 0,2 = 0,3');
l = live('5÷0');
ok(!l.error && !l.preview && l.value === '0', 'division par zéro EN COURS de frappe : pas d\'erreur affichée (on peut encore taper 0,5)');
ok(live('5÷0,5').value === '10' && live('5÷0,5').preview, '5 ÷ 0,5 = 10 en direct');
l = live('5÷0=');
ok(l.error && l.value === 'Erreur' && l.expr === '', 'division par zéro validée avec « = » : « Erreur »');
l = live('5÷0×');
ok(l.error, 'division par zéro avec l\'opérateur suivant : « Erreur »');
ok(!live('5÷0=7').error && live('5÷0=7').value === '7' && live('5÷0=7').expr === '', 'après une erreur, la touche suivante repart de zéro');
ok(live('2+3=').expr === '' && live('2+3=').value === '5' && !live('2+3=').preview, 'après « = » : le résultat 5, plus d\'expression ni d\'aperçu');
ok(live('2+3=×4').expr === '5 × 4' && live('2+3=×4').value === '20', 'on enchaîne depuis un résultat : 5 × 4 = 20');
ok(live('9C').value === '0' && live('2+3C').expr === '', '« C » efface tout, expression comprise');
ok(live('2+35⌫').value === '5' && live('2+35⌫').expr === '2 + 3'.slice(0, 0) + '2 + 3', 'effacer un chiffre : « 2 + 3 » et 5 en direct');
const frozen = run('2+3'); const snap = JSON.stringify(frozen); calcPressX(frozen, '×'); calcPressX(frozen, '='); calcPressX(frozen, '7');
ok(JSON.stringify(frozen) === snap, 'calcPressX ne modifie jamais l\'ancien état');
ok(calcLive({ ...calcInitial(), display: '42', acc: 2, op: '+', fresh: false } as CalcXState).value === '42', 'un ancien état sans expression marche (pas de plantage, pas d\'aperçu)');

// ---------- 2) Montant utilisé ----------
ok(calcLiveAmount(run('2500+500')) === '3000', '« Utiliser ce résultat » prend le résultat EN DIRECT (2500 + 500 = 3000) sans « = »');
ok(calcLiveAmount(run('12,5+0')) === '13' && calcLiveAmount(run('12,5')) === '13', 'montant arrondi à l\'Ar entier (12,5 → 13)');
ok(calcLiveAmount(run('3-5')) === null && calcLiveAmount(run('5÷0=')) === null, 'résultat négatif ou erreur : pas de montant');
ok(calcLiveAmount(run('2500')) === '2500', 'un seul nombre : ce nombre');

// ---------- 3) Propriétés sur 3000 suites de touches au hasard ----------
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const all = [...KEYS] as CalcKey[];
let bad = '';
for (let i = 0; i < 3000 && !bad; i++) {
  let x = calcInitial() as CalcXState, y = calcInitial();
  const seq: string[] = [];
  const len = 1 + Math.floor(rnd() * 14);
  for (let j = 0; j < len && !bad; j++) {
    const k = all[Math.floor(rnd() * all.length)]; seq.push(k);
    const nx = calcPressX(x, k); const ny = calcPress(y, k);
    const same = nx.display === ny.display && nx.acc === ny.acc && nx.op === ny.op && nx.fresh === ny.fresh && nx.error === ny.error;
    if (!same) bad = `le moteur diverge après ${seq.join(' ')}`;
    const lv = calcLive(nx);
    if (!bad && /NaN|undefined|Infinity|\[object/.test(`${lv.expr}|${lv.value}`)) bad = `texte faux après ${seq.join(' ')} : ${lv.expr} | ${lv.value}`;
    if (!bad && lv.preview && calcPress(nx, '=').display !== lv.value) bad = `aperçu différent de « = » après ${seq.join(' ')}`;
    const fin = calcFinish(x, k, nx);
    if (!bad && fin && (fin.result !== nx.display || !fin.expr)) bad = `historique faux après ${seq.join(' ')}`;
    if (!bad && k === '=' && x.op && x.acc !== null && !x.error && !nx.error && !fin) bad = `calcul terminé non gardé après ${seq.join(' ')}`;
    x = nx; y = ny;
  }
}
ok(!bad, `3000 suites au hasard : le moteur reste identique à calcPress, aucun NaN, aperçu = résultat de « = », historique cohérent (${bad || 'rien d\'anormal'})`);
// l'aperçu égale vraiment le résultat final sur des cas concrets
for (const seq of ['2+3×4', '100-30÷2', '7×8', '1,5×4', '9÷3']) {
  const before = calcLive(run(seq)); const after = run(`${seq}=`).display;
  if (before.value !== after) { ok(false, `aperçu ${before.value} ≠ résultat ${after} pour ${seq}`); break; }
}
ok(true, 'cas concrets : le résultat affiché avant « = » est exactement celui d\'après (2+3×4, 100−30÷2, 7×8, 1,5×4, 9÷3)');

// ---------- 4) Fin de calcul, reprise, expression longue ----------
ok(JSON.stringify(calcFinish(run('2+3×4'), '=', run('2+3×4='))) === JSON.stringify({ expr: '2 + 3 × 4', result: '20' }), 'calcul terminé : « 2 + 3 × 4 » = 20 va dans l\'historique');
ok(calcFinish(run('5'), '=', run('5=')) === null && calcFinish(run('2+3'), '×', run('2+3×')) === null && calcFinish(run('5÷0'), '=', run('5÷0=')) === null && calcFinish(run('5÷0='), '=', run('5÷0==')) === null, 'rien à garder : pas d\'opérateur, autre touche, erreur');
const rc = calcRecall('20');
ok(rc.display === '20' && rc.fresh && rc.op === null && rc.acc === null && calcLive(rc).value === '20' && calcLive(calcPressX(rc, '×')).expr === '20 ×', 'reprendre 20 depuis l\'historique : c\'est le nombre de départ, on enchaîne avec ×');
ok(tailExpr('2 + 3') === '2 + 3' && tailExpr('1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10', 24).startsWith('…') && tailExpr('1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10', 24).length <= 25 && tailExpr('1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10', 24).endsWith('10'), 'expression trop longue : on garde la FIN (la plus récente) avec « … »');

// ---------- 5) Historique : règles ----------
const T = 1_700_000_000_000;
const E = (age: number, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({ id: `e${age}`, expr: '1 + 1', result: '2', at: T - age, ...extra });
const kept = pruneHistory([E(0), E(59 * MIN + 59_999), E(60 * MIN), E(61 * MIN), E(2 * 60 * MIN)], T);
ok(kept.length === 2 && kept[0].id === 'e0' && kept[1].id === `e${59 * MIN + 59_999}`, 'à 59 min 59 s la ligne reste ; à 60 min pile, elle part (1 h)');
ok(HISTORY_TTL_MS === 3_600_000, 'durée de vie : 1 heure exactement');
ok(pruneHistory([E(-30_000)], T).length === 1 && pruneHistory([E(-2 * MIN)], T).length === 0, 'horloge un peu en avance (30 s) : tolérée ; 2 min dans le futur : refusée');
ok(pruneHistory([E(0, { at: NaN }), E(0, { at: Infinity }), E(0, { at: undefined as any })], T).length === 0, 'heure fausse (NaN, Infinity, absente) : ligne retirée');
ok(pruneHistory([E(5 * MIN), E(1 * MIN), E(3 * MIN)], T).map(e => e.id).join() === `e${MIN},e${3 * MIN},e${5 * MIN}`, 'la plus récente d\'abord');
let h: HistoryEntry[] = [];
for (let i = 0; i < 40; i++) h = addEntry(h, { expr: `${i} + 1`, result: String(i + 1) }, T + i * 5000, `id${i}`);
ok(h.length === HISTORY_MAX && h[0].expr === '39 + 1', 'au plus 30 lignes, les plus récentes gardées');
ok(addEntry([], { expr: '1 + 1', result: 'abc' }, T).length === 0 && addEntry([], { expr: '', result: '2' }, T).length === 0 && addEntry([], { expr: '1 + 1', result: 'Erreur' }, T).length === 0, 'résultat qui n\'est pas un nombre, ou expression vide : refusés');
const d1 = addEntry([], { expr: '1 + 1', result: '2' }, T, 'a');
ok(addEntry(d1, { expr: '1 + 1', result: '2' }, T + 1500, 'b').length === 1 && addEntry(d1, { expr: '1 + 1', result: '2' }, T + 2500, 'c').length === 2, 'double toucher sur « = » (moins de 2 s) : une seule ligne ; plus tard : deux');
ok(addEntry([], { expr: 'x'.repeat(200), result: '2' }, T)[0].expr.length === 80, 'expression énorme : coupée à 80 caractères');
ok(addEntry([], { expr: '3 − 5', result: '-2' }, T).length === 1 && addEntry([], { expr: '1 ÷ 3', result: '0,333333333333' }, T).length === 1, 'résultats négatifs et décimaux acceptés');
ok(minutesLeft(E(0), T) === 60 && minutesLeft(E(59 * MIN + 1), T) === 1 && minutesLeft(E(70 * MIN), T) === 0, 'minutes restantes : 60, puis 1 jusqu\'au bout, 0 si périmé');
ok(parseHistory(serializeHistory([E(0), E(MIN)]), T).length === 2, 'écrire puis relire : les deux lignes reviennent');
const rawMixed = JSON.stringify([E(0), { id: 5, expr: 'x', result: '2', at: T }, { id: 'z', expr: '1', result: 'abc', at: T }, null, 'texte', { id: 'q', expr: '', result: '2', at: T }, E(90 * MIN)]);
ok(parseHistory(rawMixed, T).length === 1, 'texte enregistré mélangé : seules les lignes valides et non périmées reviennent');
ok(['', 'pas du json', '{}', '"x"', 'null', '[1,2]', '{"a":1}'].every(r => parseHistory(r, T).length === 0) && parseHistory(undefined, T).length === 0 && parseHistory(12, T).length === 0, 'texte cassé, absent ou pas du bon type : liste vide, jamais d\'erreur');

// ---------- 6) Magasin : effacement automatique après 1 h ----------
const mem = new Map<string, string>();
const storage = () => ({ getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } });
let clock = T, tickFn: (() => void) | null = null, intervals = 0, cleared = 0, visibleFn: (() => void) | null = null;
const mk = (extra: object = {}) => createHistoryStore({ storage, now: () => clock, key: 'k', tickMs: 30_000, setIntervalFn: (fn) => { tickFn = fn; intervals++; return 1; }, clearIntervalFn: () => { cleared++; }, onVisible: (fn) => { visibleFn = fn; return () => { visibleFn = null; }; }, ...extra });
let st = mk(); let calls = 0;
const off = st.subscribe(() => { calls++; });
ok(intervals === 1 && st._debug().timer && st._debug().subs === 1, 'abonné : la minuterie de nettoyage démarre (une seule)');
st.add({ expr: '2 + 3', result: '5' });
ok(st.getSnapshot().length === 1 && calls === 1 && JSON.parse(mem.get('k')!)[0].result === '5', 'un calcul ajouté : visible, abonné prévenu, retenu dans le stockage');
st.add({ expr: '2 + 3', result: '5' });
ok(st.getSnapshot().length === 1 && calls === 1, 'doublon immédiat : rien ne change, personne n\'est dérangé');
clock += 30 * MIN; st.add({ expr: '7 × 8', result: '56' });
ok(st.getSnapshot().length === 2 && st.getSnapshot()[0].result === '56', 'un second calcul 30 minutes plus tard');
const before = st.getSnapshot();
clock = T + 59 * MIN; tickFn!();
ok(st.getSnapshot().length === 2 && st.getSnapshot() === before, 'à 59 minutes : les deux lignes sont encore là (et la liste n\'a pas changé de référence)');
clock = T + 61 * MIN; const c0 = calls; tickFn!();
ok(st.getSnapshot().length === 1 && st.getSnapshot()[0].result === '56' && calls === c0 + 1, 'à 61 minutes : le premier calcul s\'efface tout seul, l\'écran est prévenu');
ok(JSON.parse(mem.get('k')!).length === 1, 'le stockage aussi est nettoyé (pas seulement l\'écran)');
clock = T + 91 * MIN; tickFn!();
ok(st.getSnapshot().length === 0 && !mem.has('k') && st.getSnapshot() === st.getServerSnapshot(), 'à 91 minutes : tout est effacé, la clé de stockage est supprimée');
const c1 = calls; tickFn!();
ok(calls === c1, 'rien à effacer : personne n\'est dérangé inutilement');
st.add({ expr: '1 + 1', result: '2' });
clock += 65 * MIN; visibleFn!();
ok(st.getSnapshot().length === 0, 'retour sur l\'onglet après longtemps (minuterie endormie) : le périmé part tout de suite');
off();
ok(cleared === 1 && !st._debug().timer && visibleFn === null && st._debug().subs === 0, 'plus aucun abonné : la minuterie est arrêtée (pas de fuite)');
const a1 = st.subscribe(() => {}), a2 = st.subscribe(() => {});
ok(intervals === 2 && st._debug().subs === 2, 'deux abonnés (panneau et fenêtre « Encaisser ») : une seule minuterie');
a1(); ok(st._debug().timer, 'un abonné parti : la minuterie continue'); a2(); ok(!st._debug().timer, 'le dernier parti : minuterie arrêtée');

// fermé puis rouvert
mem.clear(); clock = T; st = mk(); st.add({ expr: '9 × 9', result: '81' });
const stored = mem.get('k')!;
clock = T + 30 * MIN; let st2 = mk();
ok(st2.getSnapshot().length === 1 && st2.getSnapshot()[0].result === '81', 'site fermé puis rouvert 30 minutes plus tard : l\'historique est retrouvé');
clock = T + 2 * 60 * MIN; mem.set('k', stored); st2 = mk();
ok(st2.getSnapshot().length === 0 && !mem.has('k'), 'site fermé puis rouvert 2 h plus tard : l\'historique est vide ET effacé du stockage');
mem.set('k', 'pas du json'); st2 = mk();
ok(st2.getSnapshot().length === 0, 'stockage cassé : liste vide, pas d\'erreur');
// effacer
mem.clear(); clock = T; st = mk(); let cl = 0; st.subscribe(() => { cl++; });
st.add({ expr: '1 + 2', result: '3' }); st.add({ expr: '4 × 5', result: '20' }); const cl0 = cl;
st.clear();
ok(st.getSnapshot().length === 0 && !mem.has('k') && cl === cl0 + 1, '« Vider l\'historique » : liste vide, stockage supprimé, écran prévenu');
st.clear(); ok(cl === cl0 + 1, 'vider une liste déjà vide : personne n\'est dérangé');
// stockage qui refuse
const bad1 = createHistoryStore({ storage: () => ({ getItem: () => { throw new Error('refus'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('refus'); } }), now: () => clock, setIntervalFn: () => 1, clearIntervalFn: () => {}, onVisible: () => () => {} });
let threw = false; try { bad1.add({ expr: '1 + 1', result: '2' }); bad1.clear(); bad1.add({ expr: '2 + 2', result: '4' }); } catch { threw = true; }
ok(!threw && bad1.getSnapshot().length === 1, 'stockage qui refuse (lecture et écriture) : l\'historique marche quand même en mémoire');
const none = createHistoryStore({ storage: () => null, now: () => clock, setIntervalFn: () => 1, clearIntervalFn: () => {}, onVisible: () => () => {} });
none.add({ expr: '1 + 1', result: '2' });
ok(none.getSnapshot().length === 1, 'sans stockage du tout : marche en mémoire');
ok(st.getSnapshot() === st.getSnapshot(), 'la liste ne change pas de référence tant que rien ne change (nécessaire à React)');

// ---------- 6bis) État partagé de la calculatrice (hors de la page) ----------
{
  const sess = createCalcSession();
  let hits = 0; const un = sess.subscribe(() => { hits++; });
  ok(JSON.stringify(sess.get()) === JSON.stringify(calcInitial()) && sess.getServer() === sess.getServer(), 'session neuve : calculatrice à 0 ; instantané serveur stable');
  const s1 = calcPressX(sess.get() as CalcXState, '7' as CalcKey);
  sess.set(s1); ok(sess.get() === s1 && hits === 1, 'écrire un état : lu tout de suite, abonnés prévenus une fois');
  sess.set(s1); ok(hits === 1, 'écrire le MÊME état : personne n\'est dérangé');
  ok(sess.get() === sess.get(), 'la référence ne change pas tant que rien ne change (nécessaire à React)');
  sess.reset(); ok(JSON.stringify(sess.get()) === JSON.stringify(calcInitial()) && hits === 2, 'remise à zéro : prévient une fois');
  sess.reset(); ok(hits === 2, 'remise à zéro d\'une session déjà à 0 : personne n\'est dérangé');
  const second = createCalcSession(); let hits2 = 0; second.subscribe(() => { hits2++; });
  sess.set(s1); ok(hits2 === 0 && JSON.stringify(second.get()) === JSON.stringify(calcInitial()), 'deux sessions sont indépendantes');
  un(); sess.set(calcInitial()); ok(hits === 3 && sess._subs() === 0, 'après désabonnement : plus de notification, plus d\'abonné');
  ok(calcSession.get() === calcSession.get() && typeof calcSession.subscribe === 'function', 'la session partagée du site existe');
  // simulation de 40 touches : seuls les abonnés sont prévenus, une fois par touche qui change quelque chose
  const s3 = createCalcSession(); let rend = 0; s3.subscribe(() => { rend++; });
  let cur = s3.get() as CalcXState; for (const k of '12+34×5=C') { cur = calcPressX(s3.get() as CalcXState, k as CalcKey); s3.set(cur); }
  ok(rend > 0 && rend <= 9, `9 touches : au plus 9 notifications (${rend}), toutes pour la calculatrice seule`);
}

// ---------- 7) Écran : un seul champ fusionné ----------
const tFr = (fr: string, _en: string) => fr, tEn = (_fr: string, en: string) => en;
const strip = (html: string) => html.replace(/<!-- -->/g, '');
const noop = () => {};
const disp = (h: string): string | null => { const m = /data-pos-calc-display="true"[^>]*>(.*?)<\/span><\/div>/s.exec(h); return m ? m[1].replace(/<[^>]+>/g, '').replace(/\u202f/g, '') : null; }; // le texte du gros chiffre (sans les balises ni les espaces de milliers)
const initial = strip(renderToString(<PosCalculator state={calcInitial()} onChange={noop} t={tFr} />));
ok((initial.match(/data-pos-calc-field/g) || []).length === 1, 'UN seul champ d\'affichage (expression et résultat fusionnés)');
ok(!initial.includes('min-h-[16px]'), 'plus de ligne vide au-dessus du résultat (l\'ancienne zone inutile)');
ok(/data-pos-calc-expr="true"[^>]*>\u00a0<\/div>/.test(initial) && disp(initial) === '0', 'calculatrice neuve : expression vide au-dessus du 0');
ok(initial.indexOf('data-pos-calc-expr') < initial.indexOf('data-pos-calc-display'), 'expression en haut, chiffre tapé en gros dessous');
const withExpr = strip(renderToString(<PosCalculator state={run('2+3×4')} onChange={noop} t={tFr} />));
ok(disp(withExpr) === '4' && /data-pos-calc-preview="true"[^>]*><span[^>]*>=[^<]*<\/span>20<\/div>/.test(withExpr), 'écran : le 4 tapé est en gros, « = 20 » en petit dessous');
ok(/aria-live="polite"[^>]*data-pos-calc-result/.test(withExpr), 'le résultat est annoncé aux lecteurs d\'écran (aria-live)');
const done = strip(renderToString(<PosCalculator state={run('2+3=')} onChange={noop} t={tFr} />));
ok(disp(done) === '5' && !/aria-hidden="true">=<\/span>/.test(done), 'après « = » : 5, sans le petit « = »');
const err = strip(renderToString(<PosCalculator state={run('5÷0=')} onChange={noop} t={tFr} />));
ok(disp(err) === 'Erreur' && /#dc2626/.test(err), '« Erreur » en rouge');
const big = strip(renderToString(<PosCalculator state={run('123456789012345')} onChange={noop} t={tFr} />));
ok(/data-pos-calc-result="true"/.test(big) && /class="[^"]*text-2xl[^"]*"[^>]*aria-live="polite"[^>]*data-pos-calc-result/.test(big) && /class="[^"]*text-5xl[^"]*"[^>]*aria-live="polite"[^>]*data-pos-calc-result/.test(initial), 'un grand nombre (15 chiffres) rétrécit pour tenir ; un petit reste gros');
const fr = strip(renderToString(<PosCalculator state={calcInitial()} onChange={noop} onUse={noop} t={tFr} />)), en = strip(renderToString(<PosCalculator state={calcInitial()} onChange={noop} t={tEn} />));
ok(fr.includes('data-pos-calc-history-toggle') && fr.includes('Historique') && en.includes('History') && !en.includes('Historique') && !/Effacer|Calculatrice|Reprendre/.test(en), 'bouton « Historique » (FR) / « History » (EN), fermé au départ, sans mélange de langues');
ok(!fr.includes('data-pos-calc-history>') && !fr.includes('data-pos-calc-history-item'), 'liste d\'historique fermée au départ');
ok((fr.match(/<button/g) || []).length === 22 && (en.match(/<button/g) || []).length === 21, '20 touches (dont 00) + Historique (+ « Utiliser » dans la fenêtre Encaisser)');
ok(/Utiliser ce résultat \(3.000 Ar\)/.test(strip(renderToString(<PosCalculator state={run('2500+500')} onChange={noop} onUse={noop} t={tFr} />))), '« Utiliser ce résultat (3 000 Ar) » dès « 2500 + 500 », sans « = »');
ok(!/NaN|undefined|\[object/.test(fr + en + withExpr + err + big), 'aucun NaN ni undefined');

// ---------- 8) Câblage ----------
const src = fs.readFileSync('src/components/pos/PosCalculator.tsx', 'utf8'), page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8'), pay = fs.readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8');
ok(/calcPressX\(/.test(src) && /calcLive\(/.test(src) && /calcLiveAmount\(/.test(src) && /calcFinish\(/.test(src) && /calcHistory\.add\(/.test(src) && /useSyncExternalStore\(/.test(src), 'calculatrice : expression, direct, montant en direct, fin de calcul et historique branchés');
ok(/<PosCalculator t=\{t\} history=\{false\} \/>/.test(page) && /<PosCalculator state=\{calc\} onChange=\{onCalc\}/.test(pay) && !/PosPaySheet[^\n]*calc=\{calc\}/.test(page), 'la page et la fenêtre « Encaisser » utilisent la même calculatrice (même historique, même état partagé)');
ok(!/useState<CalcState>|calcInitial|setCalc\b/.test(page) && /calcSession\.reset\(\)/.test(page), 'PosPage ne garde plus l\'état de la calculatrice (chaque touche ne refait plus la page entière) ; quitter la Caisse le remet à 0');
const seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/<PosCalculator t=\{t\} history=\{false\} \/>/.test(seller) && !/useState<CalcState>|calcInitial|setCalc\b/.test(seller) && /calcSession\.reset\(\)/.test(seller) && !/PosPaySheet[^\n]*calc=\{calc\}/.test(seller), 'écran vendeur : même correction (l\'état de la calculatrice hors de la page, remis à 0 en quittant)');
ok(/useSyncExternalStore\(calcSession\.subscribe/.test(src) && /calcSession\.get\(\)/.test(src) && /controlled/.test(src), 'calculatrice : lit et écrit l\'état partagé, toujours à partir de la valeur la plus récente');
ok(!/state\.acc !== null && state\.op \? /.test(src), 'l\'ancienne ligne « acc op » (souvent vide) n\'existe plus');
// ---- Touche 00, nombres avec espaces, fond jaune, poignée et Fermer rouge ----
{
  const { spaced } = await import('../src/components/pos/PosCalculator');
  ok(spaced('500000') === '500\u202f000' && spaced('1234567,25') === '1\u202f234\u202f567,25' && spaced('999') === '999' && spaced('12 × 3000') === '12 × 3\u202f000', 'espaces : 500 000, 1 234 567,25, petits nombres inchangés');
  ok(/data-pos-calc-key-00|aria-label="Double zéro"/.test(fr) && /#fde68a/.test(fr), 'touche 00 présente, fond jaune doux (couleur fixe)');
  const pan = fs.readFileSync('src/components/pos/PosFloatingPanel.tsx', 'utf8');
  ok(/data-pos-float-grip/.test(pan) && /bg-red-600[^"]*"[^>]*><X/.test(pan) && /sr-only/.test(pan), 'panneau : poignée à points visible, Fermer rouge, titre caché');
}

// ---------- Curseur dans le nombre tapé (toucher un chiffre) ----------
const at = (keys: string, caret: number): CalcXState => calcSetCaret(run(keys), caret);
let cs = at('12345', 2);
ok(cs.caret === 2, 'toucher entre le 2 et le 3 de 12345 : curseur en place 2');
ok(calcEditAtCaret(cs, '9')?.display === '129345' && calcEditAtCaret(cs, '9')?.caret === 3, 'taper 9 au curseur : 129345, le curseur avance');
ok(calcEditAtCaret(cs, '⌫')?.display === '1345' && calcEditAtCaret(cs, '⌫')?.caret === 1, '⌫ au curseur : efface le 2 (avant le curseur) : 1345');
ok(calcEditAtCaret(at('12345', 0), '⌫')?.display === '12345', '⌫ tout au début : rien à effacer');
ok(calcEditAtCaret(at('12345', 0), '7')?.display === '712345', 'taper 7 tout au début : 712345');
ok(calcEditAtCaret(at('105', 1), '⌫')?.display === '5' && calcEditAtCaret(at('105', 1), '⌫')?.caret === 0, 'effacer le 1 de 105 : « 05 » devient 5 (pas de zéro inutile devant)');
ok(calcEditAtCaret(at('12,5', 1), ',')?.display === '12,5', 'une seule virgule : la 2e est refusée');
ok(calcEditAtCaret(at('125', 1), ',')?.display === '1,25', 'virgule au curseur : 1,25');
ok(calcEditAtCaret(at('125', 0), ',')?.display === '0,125', 'virgule tout au début : 0,125');
ok(calcEditAtCaret(at('123456789012345', 3), '9')?.display === '123456789012345', '15 chiffres au plus, même au curseur');
ok(calcEditAtCaret(run('7'), '1') === null && calcEditAtCaret(at('12345', 2), '+') === null, 'sans curseur ou avec un opérateur : le moteur normal décide (null)');
ok(calcSetCaret(run('2+'), 1).caret === undefined, 'juste après un opérateur, le nombre affiché n\'est pas une saisie : pas de curseur');
ok(calcSetCaret(run('5÷0='), 0).caret === undefined, 'après une erreur : pas de curseur');
const afterOp = calcPressX(cs, '+');
ok(afterOp.display === '12345' && afterOp.op === '+' && afterOp.acc === 12345, 'un opérateur après avoir édité au curseur : calcul normal avec le nombre édité');
const edited = calcEditAtCaret(at('12345', 2), '9') as CalcXState;
const cur = strip(renderToString(<PosCalculator state={edited} onChange={noop} t={tFr} />));
ok(disp(cur) === '129345' && /data-pos-caret/.test(cur) && (cur.match(/data-ci=/g) || []).length === 6, 'écran : 129 345 en caractères touchables, avec le curseur qui clignote');
ok(!/data-pos-caret/.test(strip(renderToString(<PosCalculator state={run('12345')} onChange={noop} t={tFr} />))), 'sans curseur posé : aucun curseur affiché');
ok(/12\u202f345/.test((/data-pos-calc-display="true"[^>]*>(.*?)<\/span><\/div>/s.exec(strip(renderToString(<PosCalculator state={run('12345')} onChange={noop} t={tFr} />))) || ['', ''])[1].replace(/<[^>]+>/g, '')), '12345 est écrit « 12 345 » (espace de milliers)');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
