// Sons de la Caisse (fabriqués par le navigateur, Web Audio : aucun fichier). Tout suit le réglage « Son de validation » (éteint au départ) : `setPosSound(true/false)` est appelé par la page Caisse.
// Jamais d'erreur : si le son est bloqué ou absent, on ne fait rien. Utilisé par : views/admin/PosPage.tsx, views/PosSellerPage.tsx, components/pos/PosCalculator.tsx.
let ctx: AudioContext | null = null;
let enabled = false;
export const setPosSound = (on: boolean): void => { enabled = on; };
export const posSoundOn = (): boolean => enabled;

/** Une note : fréquence (Hz), début (s après maintenant), durée (s), force. */
type Note = [number, number, number, number?];
function notes(list: Note[], type: OscillatorType = 'sine'): void {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const c: AudioContext = ctx || (ctx = new AC());
    if (c.state === 'suspended') void c.resume();
    for (const [f, at, dur, vol = 0.18] of list) {
      const o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime + at;
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
  } catch { /* son bloqué : pas grave */ }
}

/** Ancien bip de validation (garde le même son simple). */
export function playBeep(): void { notes([[880, 0, 0.16]]); }
/** Vente validée : deux notes qui montent (do-sol-do). Seulement si le son est allumé. */
export function playOk(): void { if (enabled) notes([[659, 0, 0.12], [880, 0.1, 0.12], [1319, 0.2, 0.22]]); }
/** Vente refusée : deux notes graves qui descendent. */
export function playFail(): void { if (enabled) notes([[330, 0, 0.16, 0.2], [220, 0.15, 0.28, 0.2]], 'square'); }
/** Touche de la calculatrice : un petit « tac » très court. */
export function playTick(): void { if (enabled) notes([[1500, 0, 0.035, 0.08]]); }
