// zzz1477 — reads everything, then reads what did not answer again after a pause (twice at most). `read` returns the ones that failed.
export async function readTwice<T>(xs: readonly T[], read: (xs: readonly T[]) => Promise<T[]>, waits: readonly number[] = [2_000, 5_000]): Promise<T[]> {
  let left = await read(xs);
  for (const ms of waits) { if (!left.length) break; await new Promise((r) => setTimeout(r, ms)); left = await read(left); }
  return left;
}
