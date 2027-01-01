/** Random numbers that come out the same every time for the same seed. */
export function dice(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}
