// Contrôle C14 (O3) : rouvrir la Caisse du Vendeur SANS réseau, sur le VRAI magasin de données, avec un faux serveur que l'on coupe.
// Un Vendeur n'a aucune copie des données : sa propre fiche, gardée à sa dernière connexion, suffit à rouvrir la Caisse tant que le jeton est là.
// Lancer : npm run check:pos-offline-store
const mem: Record<string, string> = {}, ses: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => (k in mem ? mem[k] : null), setItem: (k: string, v: string) => { mem[k] = String(v); }, removeItem: (k: string) => { delete mem[k]; } };
g.sessionStorage = { getItem: (k: string) => (k in ses ? ses[k] : null), setItem: (k: string, v: string) => { ses[k] = String(v); }, removeItem: (k: string) => { delete ses[k]; } };
const { AppStore } = await import('../src/db/store');
const { memoryKV } = await import('../src/utils/offlineVault');
const D = await import('../src/utils/posSellerDevice');
const { emptyBox } = await import('../src/utils/posSellerOffline');

let fails = 0, n = 0;
const ok = (c: boolean, name: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${name}`); } else console.log(`OK    ${name}`); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));

const seller = { id: 'v1', name: 'Rina', username: 'rina', role: 'seller', status: 'active', shift: 'day' };
const admin = { id: 'ad', name: 'Chef', username: 'chef', role: 'admin', status: 'active', shift: 'day' };
const server = { online: true, status: 200, token: 'TOK-V', state401: false, who: seller as any, logouts: 0 };
g.fetch = async (url: string, init?: any) => {
  if (!server.online) throw new TypeError('network down');
  const route = (String(url).split('/df-api/')[1] || '').split('?')[0];
  const json = (status: number, data: any) => ({ ok: status < 400, status, json: async () => data });
  if (route === 'login') return json(200, { token: server.token, user: server.who });
  if (route === 'logout') { server.logouts++; return json(200, { ok: true }); }
  if (route === 'state') {
    if (server.status >= 500) return json(server.status, { error: 'boom' });
    if (server.state401 || init?.headers?.Authorization !== `Bearer ${server.token}`) return json(401, { error: 'expired' });
    return json(200, { collections: {}, serverTime: new Date().toISOString(), me: server.who });
  }
  return json(404, { error: 'inconnu' });
};
const live: InstanceType<typeof AppStore>[] = [];
const open = async () => { const s = new AppStore({ offlineKV: memoryKV() }); live.push(s); await s.whenReady(); return s; };
const killAll = () => { for (const x of live.splice(0)) x.__dispose(); };
const reset = () => { for (const k of Object.keys(mem)) delete mem[k]; for (const k of Object.keys(ses)) delete ses[k]; server.online = true; server.status = 200; server.state401 = false; server.who = seller; server.logouts = 0; };

// ---------- 1) Connexion d'un Vendeur : sa fiche est gardée ----------
reset();
let a = await open(); await a.login('rina', 'x'); await tick();
ok(a.getCurrentUser()?.role === 'seller' && D.loadSellerMe()?.id === 'v1' && D.loadSellerMe()?.name === 'Rina', 'connexion d\'un Vendeur : sa propre fiche est gardée sur l\'appareil');
ok(!Object.keys(mem).some(k => /password|hash/i.test(mem[k]) && k.startsWith('df_pos_seller')), 'la fiche gardée ne contient aucun mot de passe');

// ---------- 2) Redémarrage SANS réseau : la Caisse s'ouvre ----------
killAll(); server.online = false;
let b = await open();
ok(b.getCurrentUser()?.role === 'seller' && b.getCurrentUser()?.id === 'v1', 'sans réseau : la Caisse du Vendeur s\'ouvre (jeton et fiche gardés)');
server.online = true; server.status = 503; killAll(); b = await open();
ok(b.getCurrentUser()?.id === 'v1', 'serveur en panne (503) : la Caisse s\'ouvre aussi');
server.status = 200;
await b.pull(true); await tick();
ok(b.getCurrentUser()?.id === 'v1' && b.getCurrentUser()?.name === 'Rina', 'réseau revenu : la fiche est relue au serveur');

// ---------- 3) Ce qui ne doit PAS s'ouvrir ----------
killAll(); delete mem['df_pos_seller_me']; server.online = false;
let c = await open();
ok(c.getCurrentUser() === null, 'sans fiche gardée : rien ne s\'ouvre sans réseau (retour à la connexion)');
killAll(); reset(); D.saveSellerMe(seller); server.online = false;
c = await open();
ok(c.getCurrentUser() === null, 'fiche gardée mais PAS de jeton de connexion : rien ne s\'ouvre');
killAll(); reset(); server.who = admin; let d = await open(); await d.login('chef', 'x'); await tick();
ok(D.loadSellerMe() === null, 'un responsable qui se connecte : aucune fiche « vendeur » gardée');
killAll(); server.online = false; d = await open();
ok(d.getCurrentUser()?.role !== 'seller', 'un responsable sans copie n\'est jamais ouvert par le chemin du Vendeur');

// ---------- 4) Fin de session ----------
killAll(); reset(); a = await open(); await a.login('rina', 'x'); await tick();
server.state401 = true; await a.pull(true); await tick();
ok(a.getCurrentUser() === null && D.loadSellerMe() === null, 'jeton refusé au retour du réseau : retour à la connexion, fiche effacée');
killAll(); reset(); a = await open(); await a.login('rina', 'x'); await tick();
const ownBox = { ...emptyBox('v1'), pending: [{ sale_id: 's1', at: '2026-12-07T08:00:00.000Z', no: 'HL-0001', lines: [{ product_id: 'p', name: 'P', qty: 1, price: 100 }], received: 100, total: 100, change: 0, count: 1, tries: 0, discount: 0 }] };
D.saveBox(ownBox);
a.logout(); await tick();
ok(a.getCurrentUser() === null && D.loadSellerMe() === null, 'déconnexion : la fiche de réouverture est effacée');
ok(D.loadBox('v1').pending.length === 1, 'déconnexion : les ventes en attente RESTENT sur l\'appareil (une file par personne)');
ok(/ventes faites hors ligne/.test(ses['df_login_notice'] || ''), 'déconnexion avec des ventes en attente : la page de connexion le dit');
killAll(); reset(); a = await open(); await a.login('rina', 'x'); await tick(); a.logout(); await tick();
ok(!/ventes faites hors ligne/.test(ses['df_login_notice'] || ''), 'déconnexion sans vente en attente : aucun avertissement');
killAll();

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
