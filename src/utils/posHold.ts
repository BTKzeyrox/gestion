// Caisse C11.3 : règles pures de détection d'un appui long, sans écran ni minuterie.
export const HOLD_MS = 500;
export const HOLD_MOVE_PX = 8;

export type HoldPhase = 'idle' | 'down' | 'moved' | 'long';
export interface HoldState { phase: HoldPhase; pointerId: number | null; x: number; y: number }
export interface HoldPoint { pointerId: number; x: number; y: number }

export const idleHold = (): HoldState => ({ phase: 'idle', pointerId: null, x: 0, y: 0 });

export const holdDown = (point: HoldPoint, state = idleHold()): HoldState =>
  state.phase === 'idle' ? { phase: 'down', pointerId: point.pointerId, x: point.x, y: point.y } : { ...state, phase: 'moved' };

export const holdMove = (point: HoldPoint, state: HoldState): HoldState => {
  if (state.phase !== 'down' || state.pointerId !== point.pointerId) return state;
  const dx = point.x - state.x;
  const dy = point.y - state.y;
  return Math.hypot(dx, dy) > HOLD_MOVE_PX ? { ...state, phase: 'moved' } : state;
};

export const holdTimeout = (state: HoldState): HoldState =>
  state.phase === 'down' ? { ...state, phase: 'long' } : state;

export const holdUp = (pointerId: number, state: HoldState): HoldState =>
  state.pointerId === pointerId ? { ...state, phase: 'idle', pointerId: null } : state;

export const holdCancel = (state: HoldState): HoldState => idleHold();

export const holdDistanceExceeded = (start: Pick<HoldPoint, 'x' | 'y'>, point: Pick<HoldPoint, 'x' | 'y'>): boolean =>
  Math.hypot(point.x - start.x, point.y - start.y) > HOLD_MOVE_PX;
