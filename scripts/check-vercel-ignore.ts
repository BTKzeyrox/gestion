// Contrôle du réglage « ignorer les commits de texte » de Vercel (vercel.json, clé ignoreCommand), sans réseau : la VRAIE commande est jouée dans de vrais dépôts git temporaires.
// Règle de Vercel : code de sortie 0 = on SAUTE le déploiement, autre code = on construit. Dans le doute, on construit.
// Lancer : npm run check:vercel-ignore
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const cfg = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
const cmd: string = cfg.ignoreCommand;
ok(typeof cmd === 'string' && Object.keys(cfg).join() === 'ignoreCommand', 'vercel.json : une seule clé, ignoreCommand (aucun autre réglage du site n\'est touché : ni framework, ni routes, ni dossier de sortie)');
ok(/VERCEL_GIT_PREVIOUS_SHA/.test(cmd) && !/HEAD\^/.test(cmd), 'la comparaison se fait avec le DERNIER DÉPLOIEMENT RÉUSSI (VERCEL_GIT_PREVIOUS_SHA), pas avec le commit d\'avant (un push de deux commits ne perd rien)');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vig-'));
const git = (...a: string[]): string => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
const write = (f: string, c: string) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); };
const commit = (msg: string): string => { git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', msg); return git('rev-parse', 'HEAD'); };
const run = (prev: string | undefined): number => { const env: NodeJS.ProcessEnv = { ...process.env }; if (prev === undefined) delete env.VERCEL_GIT_PREVIOUS_SHA; else env.VERCEL_GIT_PREVIOUS_SHA = prev; return spawnSync('sh', ['-c', cmd], { cwd: dir, env }).status ?? -1; };

git('init', '-q', '-b', 'main');
write('src/app.ts', 'a'); write('README.md', 'x'); write('PLAN_IMPORTANT.md', 'x'); write('package.json', '{}'); write('supabase/functions/df-api/index.ts', 's'); write('scripts/check.ts', 'c'); write('public/logo.svg', '<svg/>');
const base = commit('base');
const SKIP = 0;

write('PLAN_IMPORTANT.md', 'y'); write('docs/notes.md', 'n'); commit('texte');
ok(run(base) === SKIP, 'commit de texte seulement (PLAN_IMPORTANT.md, docs/notes.md) : déploiement SAUTÉ');
const afterText = git('rev-parse', 'HEAD');

write('src/app.ts', 'b'); const code = commit('code');
ok(run(afterText) !== SKIP, 'commit qui change le code du site (src) : on construit');
write('PLAN_IMPORTANT.md', 'z'); const tipText = commit('texte après le code');
ok(run(afterText) !== SKIP && run(code) === SKIP, 'DEUX commits dans un même push (code puis texte) : le dernier est du texte, mais le code est déployé quand même (comparé au dernier déploiement réussi) ; une fois déployé, le texte seul est sauté');
ok(run(tipText) === SKIP, 'rien de changé depuis le dernier déploiement réussi : sauté');

for (const [label, file] of [['package.json', 'package.json'], ['vercel.json', 'vercel.json'], ['une image du site', 'public/logo.svg'], ['index.html', 'index.html'], ['la config du site', 'site.config.json'], ['vite.config.ts', 'vite.config.ts']] as const) {
  const before = git('rev-parse', 'HEAD'); write(file, `v${Math.random()}`); commit(`change ${file}`);
  ok(run(before) !== SKIP, `changement de ${label} : on construit`);
}
{ const before = git('rev-parse', 'HEAD'); write('supabase/functions/df-api/index.ts', 'serveur'); write('supabase/migrations/20261201_x.sql', 'select 1;'); write('scripts/check-new.ts', 'c'); commit('serveur, migration, contrôles'); ok(run(before) === SKIP, 'serveur, migrations et contrôles seulement (ils ne font pas partie du site) : sauté'); }
{ const before = git('rev-parse', 'HEAD'); write('PLAN_IMPORTANT.md', 'm'); write('src/app.ts', 'mixte'); commit('mixte'); ok(run(before) !== SKIP, 'texte ET code dans le même commit : on construit'); }
{ const before = git('rev-parse', 'HEAD'); fs.unlinkSync(path.join(dir, 'README.md')); commit('suppression d\'un texte'); ok(run(before) === SKIP, 'suppression d\'un fichier de texte : sauté'); }
{ const before = git('rev-parse', 'HEAD'); git('mv', 'src/app.ts', 'src/main.ts'); commit('renomme du code'); ok(run(before) !== SKIP, 'un fichier de code renommé : on construit'); }
{ const before = git('rev-parse', 'HEAD'); const empty = commit('commit vide'); ok(run(before) === SKIP && empty !== before, 'commit vide : sauté (pour forcer un déploiement, utiliser « Redeploy » dans Vercel)'); }
// fusion
{ git('checkout', '-q', '-b', 'autre'); write('src/autre.ts', 'x'); commit('code sur une branche'); git('checkout', '-q', 'main'); const before = git('rev-parse', 'HEAD'); write('PLAN_IMPORTANT.md', 'avant fusion'); commit('texte sur main'); const pre = git('rev-parse', 'HEAD'); git('merge', '-q', '--no-ff', 'autre', '-m', 'fusion'); ok(run(pre) !== SKIP && run(before) !== SKIP, 'fusion qui apporte du code : on construit'); }
// dans le doute : on construit
ok(run(undefined) !== SKIP && run('') !== SKIP, 'aucun déploiement précédent connu (premier déploiement) : on construit');
ok(run('0123456789012345678901234567890123456789') !== SKIP && run('pas-un-sha') !== SKIP, 'commit précédent introuvable (clone court, mauvaise valeur) : on construit, jamais de saut par erreur');
fs.rmSync(dir, { recursive: true, force: true });

console.log(`\n${n - fails}/${n} contrôles OK`);
process.exit(fails ? 1 : 0);
