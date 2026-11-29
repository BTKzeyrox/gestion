// Petite notification arrondie en bas de l'écran (courte, sans bouton, elle disparaît seule), qui remplace aussi les fenêtres alert() du navigateur.
// Utilisé par : App.tsx, BadgeCongrats.tsx, MySheets.tsx et 6 autres.
// Pour modifier : monter un seul ToastHost, puis appeler showToast(message, type) avec type success, error ou info de partout. Attention : alert() est remplacé et un mot comme « impossible » ou « erreur » le rend rouge.
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';
const EVENT = 'df:toast';

/** Durée d'affichage en ms : succès 1,4 s, info 1,5 à 3 s, erreur 2,5 à 4,5 s (selon la longueur du texte). */
export function toastMs(type: ToastType, message: string): number {
  const n = message.length;
  return type === 'success' ? 1400 : type === 'error' ? Math.min(4500, 2500 + n * 25) : Math.min(3000, 1500 + n * 20);
}

/** Affiche une petite notification arrondie en bas de l'écran (remplace aussi les fenêtres alert() du navigateur). */
export function showToast(message: string, type: ToastType = 'info') {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message, type } }));
}

export const ToastHost: React.FC = () => {
  const [t, setT] = useState<{ message: string; type: ToastType; id: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ message: string; type: ToastType }>).detail;
      if (!d?.message) return;
      window.clearTimeout(timer.current);
      setT({ ...d, id: Date.now() });
      timer.current = window.setTimeout(() => setT(null), toastMs(d.type, d.message));
    };
    window.addEventListener(EVENT, on);
    // Les alert() du navigateur (rectangle gris, bloquant) deviennent des notifications arrondies
    const nativeAlert = window.alert;
    window.alert = (msg?: unknown) => {
      const text = String(msg ?? '');
      const bad = /impossible|erreur|invalide|échec|refus|trop|doit|incorrect|interdit|non /i.test(text);
      showToast(text, bad ? 'error' : 'info');
    };
    return () => {
      window.removeEventListener(EVENT, on);
      window.alert = nativeAlert;
      window.clearTimeout(timer.current);
    };
  }, []);

  if (!t) return null;
  const tone = t.type === 'success' ? 'bg-emerald-600' : t.type === 'error' ? 'bg-red-600' : 'bg-[#0b2a4a]';
  const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertTriangle : Info;
  const text = t.type === 'success' ? t.message.replace(/\s*✓\s*$/, '') : t.message;
  return (
    <div
      className="fixed left-0 right-0 z-[10000] flex justify-center px-3 pointer-events-none"
      style={{ bottom: 'calc(var(--bnh, 0px) + env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
    >
      <div key={t.id} className={`max-w-[80vw] sm:max-w-xs flex items-center gap-1.5 px-3 py-1.5 rounded-full text-white text-xs font-medium shadow-lg ${tone}`} role="status">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="min-w-0 break-words leading-snug">{text}</span>
      </div>
    </div>
  );
};
