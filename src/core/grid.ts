import { GRID } from './roster';

/** How many cars line up, the player's included. The player's choice, for every track. */
export const FEWEST = 2;
const STORE = 'midnight-apex.drivers';
const tidy = (n: number) => Number.isFinite(n) && n ? Math.min(GRID, Math.max(FEWEST, Math.round(n))) : GRID;

/** The number picked last time, a full grid before that. An address can name one for a single visit. */
export function recallDrivers(): number {
  const asked = new URLSearchParams(location.search).get('drivers');
  try { return tidy(Number(asked ?? localStorage.getItem(STORE))); } catch { return tidy(Number(asked)); }
}
export function keepDrivers(count: number): void {
  try { localStorage.setItem(STORE, String(tidy(count))); } catch { /* a private window forgets it again */ }
}
