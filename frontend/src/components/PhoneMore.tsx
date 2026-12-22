'use client';
// zzz1439 — long card lists on a phone: the first ones, then a button for more (the India bench page was 79,000 px tall).
// On a computer every card is shown, as before. Counts and exports are made from the full list, never from this one.
import { useState, type ReactNode } from 'react';
import { usePhone } from '@/lib/use-phone';

export function PhoneMore<T>({ items, first = 10, children }: { items: readonly T[]; first?: number; children: (shown: readonly T[]) => ReactNode }) {
  const phone = usePhone();
  const [n, setN] = useState(first);
  const cut = phone && items.length > n;
  return (
    <>
      {children(cut ? items.slice(0, n) : items)}
      {cut && <button type="button" onClick={() => setN((v) => v + first)} style={{ padding: 12, width: '100%', marginTop: 8, fontSize: 14, fontWeight: 700, borderRadius: 10, cursor: 'pointer', border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-cyan)' }}>
        Show {Math.min(first, items.length - n)} more ({items.length - n} left)</button>}
    </>
  );
}
