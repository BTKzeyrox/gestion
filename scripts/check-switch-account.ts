// Contrôle « Changer de compte » (admin) : le VRAI code serveur (bloc SWITCH, route, authenticate, logout) joué avec une fausse base ; les règles du site comparées à celles du serveur ;
// le VRAI magasin de données avec un faux serveur (passer sur un compte, revenir, refus, connexion empruntée qui expire, déconnexion). Lancer : npm run check:switch-account
import fs from 'node:fs';
import { transformSync } from 'esbuild';
const mem: Record<string, string> = {}, ses: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => (k in mem ? mem[k] : null), setItem: (k: string, v: string) => { if (g.__quota) throw new Error('Quota'); mem[k] = String(v); }, removeItem: (k: string) => { delete mem[k]; } };
g.sessionStorage = { getItem: (k: string) => (k in ses ? ses[k] : null), setItem: (k: string, v: string) => { ses[k] = String(v); }, removeItem: (k: string) => { delete ses[k]; } };
const S = await import('../src/utils/switchAccount');
const { AppStore } = await import('../src/db/store');
const { memoryKV } = await import('../src/utils/offlineVault');
const { AUDIT_ACTIONS } = await import('../src/utils/auditRules');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const src = fs.readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const grab = (a: string, b: string): string => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error(`bloc introuvable : ${a}`); return src.slice(i, j); };
const mkFn = (code: string, names: string, ...deps: [string, unknown][]) => { const js = transformSync(`${code}\nreturn { ${names} };`, { loader: 'ts', target: 'es2022' }).code; return new Function(...deps.map(d => d[0]), js)(...deps.map(d => d[1])); };

// ============ 1) Règles : serveur = site ============
const block = grab('// ===== BEGIN SWITCH', '// ===== END SWITCH');
const route = grab('// ---------- Changer de compte (admin)', "// ---------- Journal d'audit : écriture");
const users: Record<string, any> = {
  adm: { id: 'adm', role: 'admin', name: 'Chef', username: 'chef', status: 'active' }, adm2: { id: 'adm2', role: 'admin', name: 'Chef 2', username: 'chef2', status: 'active' },
  v1: { id: 'v1', role: 'seller', name: 'Rina', username: 'rina', status: 'active' }, e1: { id: 'e1', role: 'employee', name: 'Jo', username: 'jo', status: 'active' },
  tl: { id: 'tl', role: 'team_lead', name: 'Lead', username: 'lead', status: 'active' }, ac: { id: 'ac', role: 'accountant', name: 'Compta', username: 'compta', status: 'active' },
  bl: { id: 'bl', role: 'seller', name: 'Bloque', username: 'bloque', status: 'blocked' }, eo: { id: 'eo', role: 'employee', name: 'Saisie', username: 'saisie', status: 'active', entry_only: true },
};
const auditCalls: any[] = []; const signed: any[] = [];
const impBy = new WeakMap<object, string>();
const srv = mkFn(`${block}\n${route}`, 'switchRefusal, switchAccountRoute, SWITCH_TTL_MS', ['impBy', impBy], ['getUserRow', async (id: string) => users[id] ?? null], ['SECRET', 'secret'],
  ['sign', (p: any) => { signed.push(p); return 'TOKEN-' + p.uid; }], ['auditLog', async (...a: any[]) => { auditCalls.push(a); }]);
const res = () => { const r: any = { code: 200, body: null, status(c: number) { r.code = c; return r; }, json(b: any) { r.body = b; return r; } }; return r; };
const matrix = ['adm', 'adm2', 'v1', 'e1', 'tl', 'ac', 'bl', 'eo'].flatMap(a => [...['adm', 'adm2', 'v1', 'e1', 'tl', 'ac', 'bl', 'eo', 'zz'].map(b => [a, b])]);
ok(matrix.every(([a, b]) => JSON.stringify(S.switchRefusal(users[b], users[a])) === JSON.stringify(srv.switchRefusal(users[b], users[a]))) && JSON.stringify(S.switchRefusal(null, null)) === JSON.stringify(srv.switchRefusal(null, null)), `switchRefusal (site) = switchRefusal (serveur) sur ${matrix.length + 1} cas`);
ok(S.SWITCH_TTL_MS === srv.SWITCH_TTL_MS && S.SWITCH_TTL_MS === 12 * 3600_000, 'durée du passage : 12 h des deux côtés');
const refus = (a: string, b: string) => srv.switchRefusal(users[b], users[a])?.code ?? null;
ok(refus('adm', 'v1') === null && refus('adm', 'e1') === null && refus('adm', 'tl') === null && refus('adm', 'ac') === null, 'un admin peut passer sur un vendeur, un opérateur, un chef d\'équipe, un comptable');
ok(refus('adm', 'adm2') === 'admin' && refus('adm', 'adm') === 'same' && refus('adm', 'bl') === 'blocked' && refus('adm', 'eo') === 'entry_only' && refus('adm', 'zz') === 'not_found', 'refus : autre admin, soi-même, compte bloqué, compte suivi par saisie, compte inconnu');
ok(['v1', 'e1', 'tl', 'ac'].every(a => refus(a, 'e1') === 'forbidden' || a === 'e1' ? refus(a, 'v1') === 'forbidden' : true) && refus('v1', 'e1') === 'forbidden' && refus('e1', 'v1') === 'forbidden', 'JAMAIS pour un non-admin (vendeur, opérateur, chef d\'équipe, comptable)');
ok(S.switchableUsers(Object.values(users) as any, users.adm).map(u => u.id).join() === 'v1,e1,tl,ac' && S.switchableUsers(Object.values(users) as any, users.v1).length === 0 && S.switchableUsers(Object.values(users) as any, null).length === 0, 'liste proposée : vendeurs, opérateurs, chefs d\'équipe, comptables (ni admin, ni bloqué, ni saisie, ni soi) ; vide pour un non-admin');

// ============ 2) Route serveur ============
let r = res(); await srv.switchAccountRoute({ body: { user_id: 'v1' } }, r, users.adm);
const t0 = Date.now();
ok(r.code === 200 && r.body.token === 'TOKEN-v1' && r.body.user.id === 'v1' && r.body.by === 'adm' && signed[0].uid === 'v1' && signed[0].by === 'adm' && signed[0].exp > t0 + 11.9 * 3600_000 && signed[0].exp < t0 + 12.1 * 3600_000, 'passage accepté : jeton pour le compte demandé, marqué « par l\'admin », valable 12 h');
ok(auditCalls.length === 1 && auditCalls[0][1] === 'account_switch' && auditCalls[0][0].id === 'adm' && auditCalls[0][2].id === 'v1' && /vendeur|seller/.test(auditCalls[0][3]), 'chaque passage est écrit dans le journal d\'audit (qui, vers qui)');
for (const [label, me, body, code] of [['non-admin', users.e1, { user_id: 'v1' }, 403], ['autre admin', users.adm, { user_id: 'adm2' }, 403], ['bloqué', users.adm, { user_id: 'bl' }, 403], ['inconnu', users.adm, { user_id: 'zz' }, 404], ['soi-même', users.adm, { user_id: 'adm' }, 400], ['sans compte', users.adm, {}, 404], ['id absurde', users.adm, { user_id: { x: 1 } }, 404]] as const) {
  const before = signed.length, a0 = auditCalls.length; r = res(); await srv.switchAccountRoute({ body }, r, me);
  ok(r.code === code && signed.length === before && auditCalls.length === a0 && !r.body.token, `refus (${label}) : ${code}, aucun jeton créé, rien dans l'audit`);
}
const emprunt = { ...users.v1 }; impBy.set(emprunt, 'adm'); r = res(); await srv.switchAccountRoute({ body: { user_id: 'e1' } }, r, emprunt);
ok(r.code === 403 && r.body.code === 'nested', 'jamais de passage de compte en compte (il faut revenir à l\'admin d\'abord)');
const empruntAdmin = { ...users.adm }; impBy.set(empruntAdmin, 'adm2'); r = res(); await srv.switchAccountRoute({ body: { user_id: 'v1' } }, r, empruntAdmin);
ok(r.code === 403, 'même un compte admin marqué « emprunté » ne peut pas enchaîner');

// ============ 3) authenticate : un jeton emprunté ne vaut que si l'admin est toujours admin ============
const authCode = grab('// Changement de compte (admin) : un jeton « emprunté » porte `by`', '// ---------- accès selon l\'heure du shift');
let payload: any = null;
const auth = mkFn(authCode, 'authenticate, impBy', ['verify', () => payload], ['getUserRow', async (id: string) => (users[id] ? { ...users[id] } : null)]); // une copie à chaque lecture, comme la base
const req = { headers: { authorization: 'Bearer x' } };
payload = { uid: 'v1', exp: Date.now() + 1000 }; let me = await auth.authenticate(req);
ok(me?.id === 'v1' && !auth.impBy.has(me), 'jeton normal : compte reconnu, pas « emprunté »');
payload = { uid: 'v1', by: 'adm', exp: Date.now() + 1000 }; me = await auth.authenticate(req);
ok(me?.id === 'v1' && auth.impBy.get(me) === 'adm', 'jeton emprunté : compte reconnu et marqué « par adm »');
users.adm.role = 'employee'; payload = { uid: 'v1', by: 'adm', exp: Date.now() + 1000 }; ok(await auth.authenticate(req) === null, 'l\'admin n\'est plus admin : le jeton emprunté ne vaut plus');
users.adm.role = 'admin'; users.adm.status = 'blocked'; ok(await auth.authenticate(req) === null, 'l\'admin est bloqué : le jeton emprunté ne vaut plus');
users.adm.status = 'active'; payload = { uid: 'v1', by: 'fantome', exp: Date.now() + 1000 }; ok(await auth.authenticate(req) === null, 'l\'admin n\'existe plus : le jeton emprunté ne vaut plus');
payload = { uid: 'bl', by: 'adm', exp: Date.now() + 1000 }; ok(await auth.authenticate(req) === null, 'le compte emprunté est bloqué entre-temps : refusé');
payload = null; ok(await auth.authenticate(req) === null, 'jeton invalide : refusé');
payload = { uid: 'v1', by: 5, exp: Date.now() + 1000 }; me = await auth.authenticate(req); ok(me?.id === 'v1' && !auth.impBy.has(me), 'un `by` qui n\'est pas un texte est ignoré (jeton normal)');

// ============ 4) Présence, déconnexion, horaires : jamais pour un compte emprunté ============
const logoutCode = grab('async function logout(_req: any, res: any, me: any) {', 'const isBucketUrl');
let writes = 0;
const sbFake: any = { from: () => ({ upsert: async () => { writes++; return {}; }, update: () => ({ eq: async () => { writes++; return {}; } }) }) };
const lo = mkFn(logoutCode, 'logout', ['impBy', impBy], ['sb', sbFake], ['T', { users: 'df_users' }], ['PRESENCE', 'p'], ['closeAttendanceSession', async () => { writes++; }]);
const imp2 = { ...users.v1 }; impBy.set(imp2, 'adm'); r = res(); await lo.logout({}, r, imp2);
ok(r.body?.ok === true && writes === 0 && imp2.is_online === undefined, 'déconnexion d\'un compte emprunté : la personne n\'est PAS marquée « hors ligne » et son départ n\'est pas noté');
r = res(); await lo.logout({}, r, { ...users.e1 }); ok(writes === 3, 'déconnexion normale : inchangée (hors ligne, présence, fin de session)');
ok(/async function touchPresence\(me: any\) \{\n  if \(impBy\.has\(me\)\) return;/.test(src), 'présence : jamais d\'arrivée, de départ ni de « en ligne » pour un compte emprunté');
ok(/if \(action !== "logout" && !impBy\.has\(me\)\) \{[^\n]*\n      const mm = await maintenanceMessage\(me\);/.test(src), 'maintenance, déconnexion forcée et horaires : pas appliqués à un compte emprunté (c\'est l\'admin qui agit)');
ok(/if \(action === "switch-account" && req\.method === "POST"\) return await switchAccountRoute\(req, res, me\);/.test(src), 'la route `switch-account` est branchée (POST)');
ok(/"force_logout", "account_switch", "chat_mark", "chat_ephemeral"\]/.test(src) && (AUDIT_ACTIONS as readonly string[]).includes('account_switch'), 'journal d\'audit : « account_switch » connu du serveur et du site');
ok(!/impBy\.set\(user, [^)]*\);[\s\S]{0,80}upsert/.test(src) && !/\.\.\.me, _by|me\._by|me\.imp\b/.test(src), 'la marque « emprunté » n\'est jamais écrite dans la fiche du compte');

// ============ 5) Magasin de données avec un faux serveur ============
const adminUser = { id: 'adm', name: 'Chef', username: 'chef', role: 'admin', status: 'active', shift: 'day' };
const sellerUser = { id: 'v1', name: 'Rina', username: 'rina', role: 'seller', status: 'active', shift: 'day' };
const empUser = { id: 'e1', name: 'Jo', username: 'jo', role: 'employee', status: 'active', shift: 'day' };
const net = { online: true, switchStatus: 200, switchCode: '', actingToken: 'TOK-ACT', adminToken: 'TOK-ADM', expireActing: false, calls: [] as { route: string; auth: string }[], logouts: [] as string[], deleteAdmin: false };
const whoOf = (tok: string) => (tok === net.adminToken ? adminUser : tok === net.actingToken ? sellerUser : null);
g.fetch = async (url: string, init?: any) => {
  if (!net.online) throw new TypeError('down');
  const route = (String(url).split('/df-api/')[1] || '').split('?')[0];
  const auth = String(init?.headers?.Authorization || '').replace('Bearer ', '');
  net.calls.push({ route, auth });
  const json = (status: number, data: any) => ({ ok: status < 400, status, json: async () => data });
  if (route === 'login') return json(200, { token: net.adminToken, user: adminUser });
  if (route === 'logout') { net.logouts.push(auth); return json(200, { ok: true }); }
  if (route === 'switch-account') {
    if (net.switchStatus !== 200) return json(net.switchStatus, { error: 'Refusé.', code: net.switchCode });
    if (auth !== net.adminToken) return json(403, { error: 'Réservé.', code: 'forbidden' });
    return json(200, { token: net.actingToken, user: JSON.parse(init.body).user_id === 'e1' ? empUser : sellerUser, by: 'adm', expires_ms: 12 * 3600_000 });
  }
  if (route === 'state') {
    if (auth === net.actingToken && net.expireActing) return json(401, { error: 'Session expirée.' });
    const who = whoOf(auth); if (!who) return json(401, { error: 'Session expirée.' });
    return json(200, { collections: who.role === 'admin' ? { users: { changed: [adminUser, sellerUser, empUser], ids: ['adm', 'v1', 'e1'] } } : {}, serverTime: new Date().toISOString(), me: who });
  }
  return json(404, { error: 'inconnu' });
};
const live: InstanceType<typeof AppStore>[] = [];
const open = async () => { const s = new AppStore({ offlineKV: memoryKV() }); live.push(s); await s.whenReady(); return s; };
const killAll = () => { for (const x of live.splice(0)) x.__dispose(); };
const reset = () => { for (const k of Object.keys(mem)) delete mem[k]; for (const k of Object.keys(ses)) delete ses[k]; Object.assign(net, { online: true, switchStatus: 200, switchCode: '', expireActing: false, calls: [], logouts: [] }); g.__quota = false; };
const tick = (ms = 40) => new Promise(r2 => setTimeout(r2, ms));
const lastAuth = (route: string) => [...net.calls].reverse().find(c => c.route === route)?.auth;

reset(); let db = await open(); await db.login('chef', 'x'); await tick();
ok(db.getCurrentUser()?.role === 'admin' && db.getActing() === null && S.switchableUsers(db.getUsers(), db.getCurrentUser()).map(u => u.id).join() === 'v1,e1', 'admin connecté : pas de passage en cours, comptes proposés = vendeur et opérateur');
let sw = await db.switchAccount('v1'); await tick();
ok(sw.ok && db.getCurrentUser()?.id === 'v1' && db.getCurrentUser()?.role === 'seller', 'passage sur le vendeur : le compte courant est le vendeur, sans mot de passe ni déconnexion');
ok(mem['df_token'] === 'TOK-ACT' || Object.values(mem).includes('TOK-ACT'), 'la connexion de l\'appareil est maintenant celle du vendeur');
ok(db.getActing()?.asName === 'Rina' && db.getActing()?.adminName === 'Chef' && db.getActing()?.asRole === 'seller', 'getActing : « sur le compte de Rina », retour vers « Chef »');
ok(lastAuth('state') === 'TOK-ACT', 'les lectures suivantes se font avec la connexion du vendeur');
ok(net.logouts.length === 0, 'aucune déconnexion envoyée au serveur pendant le passage');
const again = await db.switchAccount('e1'); ok(!again.ok && again.code === 'forbidden' && db.getCurrentUser()?.id === 'v1', 'sur un compte emprunté : pas de nouveau passage (il faut revenir d\'abord)');
const back = await db.returnToAdmin(); await tick();
ok(back && db.getCurrentUser()?.id === 'adm' && db.getActing() === null && (Object.values(mem).includes('TOK-ADM')) && !Object.values(mem).includes('TOK-ACT'), 'retour : l\'admin est de nouveau là (sans mot de passe), la connexion du vendeur est retirée de l\'appareil');
ok(lastAuth('state') === 'TOK-ADM' && net.logouts.length === 0, 'après le retour : lectures avec la connexion de l\'admin, aucune déconnexion envoyée');
ok(!Object.keys(mem).some(k => /df_pos_seller_me/.test(k)), 'l\'identité « vendeur » gardée pour rouvrir sans réseau est effacée au retour');

// refus du serveur : rien ne change
net.switchStatus = 403; net.switchCode = 'blocked'; sw = await db.switchAccount('v1');
ok(!sw.ok && sw.code === 'blocked' && db.getCurrentUser()?.id === 'adm' && db.getActing() === null && lastAuth('state') !== 'TOK-ACT', 'le serveur refuse : rien ne change, on reste admin, aucun retour gardé');
net.switchStatus = 200;
net.online = false; sw = await db.switchAccount('v1'); net.online = true;
ok(!sw.ok && sw.status === 0 && db.getCurrentUser()?.id === 'adm' && db.getActing() === null, 'pas de réseau : refusé proprement, on reste admin');
g.__quota = true; sw = await db.switchAccount('v1'); g.__quota = false;
ok(!sw.ok && sw.code === 'storage' && db.getCurrentUser()?.id === 'adm' && db.getActing() === null && !Object.values(mem).includes('TOK-ACT'), 'l\'appareil ne peut pas garder le retour : on NE passe PAS (sans moyen de revenir, rien ne change)');

// la connexion empruntée expire : retour automatique à l'admin
sw = await db.switchAccount('v1'); await tick();
net.expireActing = true; await db.pull(true); await tick(80);
ok(db.getCurrentUser()?.id === 'adm' && db.getActing() === null && Object.values(mem).includes('TOK-ADM'), 'la connexion empruntée est refusée (12 h passées, compte bloqué…) : retour automatique à l\'admin, pas de déconnexion générale');
net.expireActing = false;

// déconnexion pendant un passage : on quitte VRAIMENT le compte admin
sw = await db.switchAccount('v1'); await tick();
db.logout(); await tick();
ok(net.logouts[net.logouts.length - 1] === 'TOK-ADM' && db.getCurrentUser() === null && db.getActing() === null && !Object.values(mem).includes('TOK-ADM') && !Object.values(mem).includes('TOK-ACT'), 'déconnexion pendant un passage : le serveur reçoit la déconnexion de l\'ADMIN, tout est effacé, retour à la page de connexion');

// une vraie connexion efface un ancien retour
killAll(); reset(); db = await open(); await db.login('chef', 'x'); await tick(); await db.switchAccount('v1'); await tick();
killAll(); db = await open();
ok(db.getActing()?.asName === 'Rina' && db.getCurrentUser()?.id === 'v1', 'page rechargée pendant un passage : on est toujours sur le compte emprunté, avec son retour');
await db.login('chef', 'x'); await tick();
ok(db.getActing() === null, 'une vraie connexion efface tout ancien retour (pas de barre « emprunt » à tort)');
killAll();

// ============ 6) Écrans : garde-fous du code ============
const card = fs.readFileSync('src/components/SwitchAccountCard.tsx', 'utf8'), settings = fs.readFileSync('src/views/admin/SettingsView.tsx', 'utf8'), bar = fs.readFileSync('src/components/ActingBar.tsx', 'utf8');
ok(/tab === 'general' && !personalOnly && <SwitchAccountCard \/>/.test(settings) && /me\.role !== 'admin' \|\| db\.getActing\(\)\) return null/.test(card), 'la carte « Changer de compte » : onglet Général des Réglages, admin seulement, cachée pendant un passage');
ok(/askConfirm\(/.test(card) && /journal d\\'audit/.test(card) && /db\.switchAccount\(id\)/.test(card), 'un passage demande une confirmation qui dit « vous agissez vraiment au nom de ce compte » et « écrit dans le journal d\'audit »');
ok(/data-acting-return/.test(bar) && /db\.returnToAdmin\(\)/.test(bar) && /isSellerRole\(db\.getCurrentUser\(\)\)\) return null/.test(bar) && /if \(!acting\) return null;/.test(bar), 'la barre et la pastille : « Revenir à mon compte admin » ; rien quand on est sur son compte ; la pastille laisse la barre au Vendeur');
ok(/<ActingBar \/>/.test(fs.readFileSync('src/views/SellerApp.tsx', 'utf8')) && /<ActingPill \/>/.test(fs.readFileSync('src/Root.tsx', 'utf8')), 'barre dans l\'écran plein du Vendeur, pastille dans l\'application complète');
ok(!/localStorage|sessionStorage/.test(card) && !/localStorage|sessionStorage/.test(bar), 'les écrans ne touchent jamais le stockage (tout passe par db et utils/switchDevice.ts)');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
