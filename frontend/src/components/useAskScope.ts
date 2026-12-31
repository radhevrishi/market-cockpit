'use client';
import { useEffect } from 'react';
export type Context = {
  market: 'IN' | 'US';
  symbols?: string[];
  selected?: string;
  theme?: string;
  label?: string;
  reasons?:Record<string,number>;
  asOf?:string;
  facts?:import('@/lib/ask-selection').ScreenFacts;
};
export function useAskScope(
  market: Context['market'],
  rows: { t: string }[],
  selected?: string,
  details?:Pick<Context,'label'|'reasons'|'asOf'|'facts'>|null,
) {
  useEffect(() => {
    if(details===null)return;
    const send = (ev: Event) => {
      (ev as CustomEvent<(v: Context) => void>).detail({
        market,
        symbols: rows.map((r) => r.t),
        selected,
        ...details,
      });
    };
    window.addEventListener('mc:ask-scope', send);
    window.dispatchEvent(new Event('mc:ask-changed'));
    return () => {
      window.removeEventListener('mc:ask-scope', send);
      queueMicrotask(()=>window.dispatchEvent(new Event('mc:ask-changed')));
    };
  }, [market, rows, selected, details]);
}

export function useRotationScope(
  region: 'india' | 'us',
  read: () => { label: string; symbols: string[] },
) {
  useEffect(() => {
    const send = (ev: Event) => {
      const { label, symbols } = read();
      (ev as CustomEvent<(v: Context) => void>).detail({
        market: region === 'india' ? 'IN' : 'US',
        label,
        symbols: [
          ...new Set(
            symbols.map((s) => s.toUpperCase().replace(/\.(NS|BO)$/, '')),
          ),
        ],
      });
    };
    window.addEventListener('mc:ask-scope', send);
    window.dispatchEvent(new Event('mc:ask-changed'));
    return () => {
      window.removeEventListener('mc:ask-scope', send);
      queueMicrotask(()=>window.dispatchEvent(new Event('mc:ask-changed')));
    };
  }, [region, read]);
}
