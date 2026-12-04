// Caisse C11.5 : pastille « Aujourd'hui · N ventes · X Ar » sous le titre, un toucher ouvre « Ventes du jour ». Deux versions : responsable (lit les écritures) et vendeur (lit SES ventes par la route `pos-sales`, sans marge).
// Utilisé par : views/admin/PosPage.tsx et views/PosSellerPage.tsx. Règles : utils/posDayChip.ts. Contrôlé par : npm run check:pos-day-chip et l'essai manuel scripts/manual/pos-day-chip-dom.tsx.
// TABLETTE 2 Go : chaque version s'abonne ou lit SEULE (la page n'est jamais redessinée à cause d'elle) ; le calcul est mémorisé tant que les mouvements ne changent pas ; le vendeur ne lit qu'au chargement, après CHAQUE vente et au retour du réseau (jamais de lecture à répétition).
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { db } from '../../db/store';
import { listSales } from '../../utils/pos';
import { adminDayChip, dayChipText, sellerDayChip, type DayChipData } from '../../utils/posDayChip';
import { todayMada } from '../../utils/stats';

interface ChipProps { data: DayChipData; offline?: boolean; onOpen: () => void; t: (fr: string, en: string) => string }
export const DayChip: React.FC<ChipProps> = ({ data, offline, onOpen, t }) => (
  <button type="button" onClick={onOpen} data-pos-daychip aria-label={`${t('Voir les ventes du jour', 'See today\'s sales')} : ${dayChipText(data, t)}`} className="mt-1 min-h-[44px] max-w-full px-3 rounded-full border border-emerald-500/50 bg-emerald-900/20 text-emerald-100 text-xs sm:text-sm font-semibold truncate cursor-pointer">
    {dayChipText(data, t)}{offline ? ` (${t('hors ligne', 'offline')})` : ''}
  </button>
);

/** Page du responsable. */
export const PosDayChipAdmin: React.FC<{ t: ChipProps['t']; onOpen: () => void }> = ({ t, onOpen }) => {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => db.subscribe(() => tick()), []);
  const moves = db.getStockMoves();
  const today = todayMada();
  const data = useMemo(() => adminDayChip(listSales(moves), today), [moves, today]); // recalculé seulement si les mouvements ou le jour changent
  return <DayChip data={data} onOpen={onOpen} t={t} />;
};

/** Écran vendeur : `refreshKey` change après chaque vente enregistrée (le numéro de la dernière vente). */
export const PosDayChipSeller: React.FC<{ t: ChipProps['t']; onOpen: () => void; refreshKey?: string }> = ({ t, onOpen, refreshKey = '' }) => {
  const [data, setData] = useState<DayChipData | null>(null);
  const [offline, setOffline] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    let r: { ok: boolean; sales?: Parameters<typeof sellerDayChip>[0] };
    try { r = await db.posSellerSales(); } catch { r = { ok: false }; }
    if (mine !== seq.current) return; // une réponse plus récente existe, ou l'écran est fermé : on ignore celle-ci
    if (r.ok && r.sales) { setData(sellerDayChip(r.sales)); setOffline(false); } else setOffline(true);
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => { const on = () => { void load(); }; window.addEventListener('online', on); return () => window.removeEventListener('online', on); }, [load]);
  useEffect(() => () => { seq.current++; }, []);
  if (!data) return null; // pas encore lu (ou jamais lu hors ligne) : rien, plutôt qu'un faux chiffre
  return <DayChip data={data} offline={offline} onOpen={onOpen} t={t} />;
};
