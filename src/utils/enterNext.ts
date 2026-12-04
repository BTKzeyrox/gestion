// Ordinateur : « Entrée » dans un champ de formulaire = champ suivant ; dans le dernier = envoyer.
// Ne touche pas : zones de texte, boutons, cases, listes, saisie en cours (accents), champs qui gèrent déjà Entrée.
const SKIP_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image', 'hidden']);
const FIELD = 'input, select, textarea';

export const isEnterField = (el: Element | null): el is HTMLInputElement => {
  if (!el || el.tagName !== 'INPUT') return false;
  const i = el as HTMLInputElement;
  return !SKIP_TYPES.has(i.type) && !i.readOnly && !i.disabled;
};

const usable = (el: Element): boolean => {
  const f = el as HTMLInputElement;
  if (f.disabled || f.readOnly || f.type === 'hidden' || f.tabIndex < 0) return false;
  if (f.type && SKIP_TYPES.has(f.type) && f.tagName === 'INPUT') return false;
  const r = f.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

export const scopeOf = (el: Element): Element =>
  el.closest('form') || el.closest('[role="dialog"], [data-modal], .fixed') || document.querySelector('main') || document.body;

export const nextFieldOf = (el: Element, scope: Element): HTMLElement | null => {
  const all = Array.from(scope.querySelectorAll(FIELD)).filter(usable);
  const i = all.indexOf(el);
  return i >= 0 && i < all.length - 1 ? (all[i + 1] as HTMLElement) : null;
};

const BAD = /annul|cancel|ferm|close|retour|back|supprim|delete|effac|refus|reject/i;
// Bouton « principal » d'une fenêtre sans <form> : [data-enter-submit], sinon le dernier bouton plein vert/bleu non désactivé.
export const primaryButtonOf = (scope: Element): HTMLButtonElement | null => {
  const marked = scope.querySelector<HTMLButtonElement>('[data-enter-submit]:not([disabled])');
  if (marked) return marked;
  if (scope === document.body || scope.tagName === 'MAIN') return null; // jamais sur toute la page : trop risqué
  const btns = Array.from(scope.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).filter(b => {
    const c = typeof b.className === 'string' ? b.className : '';
    return /\bbg-(emerald|green|blue|indigo)-[56]00\b/.test(c) && !BAD.test(b.textContent || '') && b.getBoundingClientRect().width > 0;
  });
  return btns.length ? btns[btns.length - 1] : null;
};

export const onEnterKey = (e: KeyboardEvent): void => {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target as Element | null;
  if (!isEnterField(t)) return;
  if (!window.matchMedia?.('(min-width: 768px)').matches) return; // téléphone : rien ne change
  if (t.closest('[data-header-searchbox], [data-mobile-search], [data-composer-bar], [data-enter-off]')) return;
  const scope = scopeOf(t);
  const next = nextFieldOf(t, scope);
  if (next) {
    e.preventDefault();
    next.focus();
    if (next instanceof HTMLInputElement && typeof next.select === 'function' && next.type !== 'number' && next.type !== 'email') next.select();
    return;
  }
  const form = t.closest('form');
  if (form) { e.preventDefault(); form.requestSubmit(); return; }
  const b = primaryButtonOf(scope);
  if (b) { e.preventDefault(); b.click(); }
};

export const installEnterNext = (): (() => void) => {
  document.addEventListener('keydown', onEnterKey);
  return () => document.removeEventListener('keydown', onEnterKey);
};
