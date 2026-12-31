'use client';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { validTicker } from '@/lib/portal-ask';
import styles from './AskPortal.module.css';
const Research = dynamic(() => import('./AskResearch'), {
  ssr: false,
  loading: () => <p>Loading research…</p>,
});
import type {Context} from './useAskScope';
export default function AskPortal() {
  const path = usePathname() || '';
  const params = useSearchParams();
  const [context, setContext] = useState<Context>();
  const [open, setOpen] = useState(false);
  const symbol = (params?.get('symbol') || params?.get('ticker') || '')
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/, '');
  useEffect(() => {
    setOpen(false);
    setContext(undefined);
  }, [path, symbol]);
  useEffect(() => {
    const show = () => {
      let ctx: Context = {
        market:
          params?.get('market')?.toUpperCase() === 'US' || /^\/us\b/.test(path)
            ? 'US'
            : 'IN',
        selected: validTicker(symbol) ? symbol : undefined,
      };
      window.dispatchEvent(
        new CustomEvent('mc:ask-scope', {
          detail: (v: Context) => {
            ctx = v;
          },
        }),
      );
      setContext(ctx);
      setOpen(true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener('mc:ask-open', show);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mc:ask-open', show);
      window.removeEventListener('keydown', key);
    };
  }, [params, path, symbol]);
  return (
    <>
      {!open && (
        <button
          className={styles.launch}
          title="Ask about stocks (Alt + I)"
          onClick={() => window.dispatchEvent(new Event('mc:ask-open'))}
        >
          ✦ Ask AI
        </button>
      )}
      {context && (
        <aside
          id="mc-research-drawer"
          aria-label="Ask AI research"
          className={styles.panel}
          hidden={!open}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setOpen(false);
          }}
        >
          <header>
            <strong>✦ Ask AI</strong>
            <small>Market research</small>
            <button onClick={() => setOpen(false)} aria-label="Close research">
              ✕
            </button>
          </header>
          <Research
            key={JSON.stringify(context)}
            context={context}
            path={path}
            close={() => setOpen(false)}
          />
        </aside>
      )}
    </>
  );
}
