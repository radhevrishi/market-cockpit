'use client';
// zzz1438 — true on a phone-wide window (the same 767 px line as globals.css). False on the server and before mounting.
import { useEffect, useState } from 'react';

export function usePhone(query = '(max-width: 767px)'): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, [query]);
  return on;
}
