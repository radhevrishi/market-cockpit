'use client';
import { useEffect } from 'react';
export type Context = {
  market: 'IN' | 'US';
  symbols?: string[];
  selected?: string;
  theme?: string;
};
export function useAskScope(
  market: Context['market'],
  rows: { t: string }[],
  selected?: string,
) {
  useEffect(() => {
    const send = (ev: Event) => {
      (ev as CustomEvent<(v: Context) => void>).detail({
        market,
        symbols: rows.map((r) => r.t),
        selected,
      });
    };
    window.addEventListener('mc:ask-scope', send);
    return () => window.removeEventListener('mc:ask-scope', send);
  }, [market, rows, selected]);
}
