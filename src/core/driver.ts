const STORE = 'midnight-apex.name';

/** Longest name the running order has room for. */
export const NAME_ROOM = 14;
export const NOBODY = 'Player';

/** Whatever was typed, as one short line. */
export function tidyName(raw: string): string {
  const line = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...line].slice(0, NAME_ROOM).join('').trim();
}

/** The name given on the start screen, or nothing if nobody has given one. */
export function driverName(): string {
  try { return tidyName(localStorage.getItem(STORE) ?? ''); } catch { return ''; }
}

export function keepName(name: string): void {
  try { localStorage.setItem(STORE, name); } catch { /* a private window forgets it again */ }
}
