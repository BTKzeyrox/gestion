// Rechargement doux : jamais d'écran noir. On montre tout de suite une animation de chargement, puis on recharge.
// Choix d'image : pendant et juste après (galerie, appareil photo), le site ne se recharge pas tout seul.
const PICK_QUIET_MS = 5 * 60 * 1000;
let pickAt = 0;
let installed = false;

/** Vrai si la personne est en train de choisir un fichier, ou vient de le faire. */
export function isPickingFile(now = Date.now()): boolean {
  return pickAt > 0 && now - pickAt < PICK_QUIET_MS;
}

export function installPickGuard(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const mark = () => { pickAt = Date.now(); };
  const isFile = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type === 'file';
  document.addEventListener('click', e => { if (isFile(e.target)) mark(); }, true);
  document.addEventListener('change', e => { if (isFile(e.target)) mark(); }, true);
  document.addEventListener('cancel', e => { if (isFile(e.target)) mark(); }, true);
}

export function showReloadOverlay(text = 'Chargement…'): void {
  if (typeof document === 'undefined' || document.getElementById('df-soft-reload')) return;
  const el = document.createElement('div');
  el.id = 'df-soft-reload';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(15,23,34,.94);color:#e2e8f0;font:600 14px/1.3 system-ui,sans-serif;opacity:0;transition:opacity .15s ease;';
  el.innerHTML = '<style>@keyframes dfsr{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){#df-soft-reload i{animation:none!important}}</style>'
    + '<i style="width:38px;height:38px;border-radius:50%;border:4px solid rgba(148,163,184,.35);border-top-color:#3b82f6;animation:dfsr .8s linear infinite"></i><span></span>';
  (el.lastChild as HTMLElement).textContent = text;
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; });
}

/** Montre l'animation puis recharge (ou va à `url`). */
export function softReload(opts: { text?: string; url?: string; delay?: number } = {}): void {
  showReloadOverlay(opts.text);
  setTimeout(() => { if (opts.url) window.location.replace(opts.url); else window.location.reload(); }, opts.delay ?? 250);
}
