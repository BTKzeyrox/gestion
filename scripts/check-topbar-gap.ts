import { readFileSync } from 'node:fs';
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.error('ÉCHEC :', m); } else console.log('ok :', m); };
const tb = readFileSync('src/components/TopBar.tsx', 'utf8'), css = readFileSync('src/index.css', 'utf8');
ok(/data-topbar-gap/.test(tb) && /height: 'var\(--hdr-gap, 0px\)'/.test(tb) && /hidden md:block/.test(tb) && /pointer-events-none/.test(tb), "bande au-dessus de l'en-tête : hauteur = espace, ≥ 768 px, sans clic");
ok(/z-\[29\]/.test(tb), "la bande est sous l'en-tête (z-30)");
ok(/\[data-topbar-gap\] \{ background/.test(css) && /theme-dark \[data-topbar-gap\]/.test(css) && /theme-light \[data-topbar-gap\]/.test(css), 'couleur de la page en clair et en sombre');
if (bad) process.exit(1);
