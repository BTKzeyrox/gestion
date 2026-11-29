// Page Notifications : pas de défilement de côté, groupes par jour ; sons au choix. Lancer : npm run check:notif-page
import { readFileSync } from 'node:fs';
import { notifDayGroup } from '../src/utils/notifView';
import { SOUND_TONES, DEFAULT_TONE, getSoundPrefs } from '../src/utils/notifSound';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const page = readFileSync('src/views/NotificationsPage.tsx', 'utf8');
ok(!/overflow-x/.test(page) && /data-notif-filters/.test(page) && /flex flex-wrap gap-1\.5/.test(page), 'filtres : à la ligne, plus de défilement de gauche à droite');
ok(/data-notif-group=/.test(page) && /xl:grid-cols-2/.test(page), 'liste : groupes Aujourd\'hui / Hier / Avant, 2 colonnes sur très grand écran');
const now = Date.parse('2026-11-29T10:00:00Z');
ok(notifDayGroup('2026-11-29T08:00:00Z', now) === 'today' && notifDayGroup('2026-11-28T08:00:00Z', now) === 'yesterday' && notifDayGroup('2026-11-01T08:00:00Z', now) === 'before' && notifDayGroup('', now) === 'before', 'groupes par jour corrects');
ok(SOUND_TONES.length === 4 && SOUND_TONES.some(t => t.id === DEFAULT_TONE), '4 sons au choix, dont celui par défaut');
ok(getSoundPrefs().tone === DEFAULT_TONE, 'sans réglage gardé : son par défaut');
const st = readFileSync('src/views/admin/SettingsView.tsx', 'utf8');
ok((st.match(/data-sound-tones/g) || []).length === 2, 'réglages : choix du son présent dans les deux sections');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
