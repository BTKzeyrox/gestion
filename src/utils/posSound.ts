// Son de validation de la Caisse (C6, réglage « Son de validation », éteint au départ) : un petit bip court quand une vente est enregistrée.
// Aucun fichier à charger : le son est fabriqué par le navigateur (Web Audio). Jamais d'erreur : si le son est bloqué ou absent, on ne fait rien.
// Utilisé par : views/admin/PosPage.tsx.
let ctx: AudioContext | null = null;
export function playBeep(): void {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const c: AudioContext = ctx || (ctx = new AC());
    if (c.state === 'suspended') void c.resume();
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, c.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.16);
    o.connect(g); g.connect(c.destination);
    o.start(); o.stop(c.currentTime + 0.18);
  } catch { /* son bloqué : pas grave */ }
}
