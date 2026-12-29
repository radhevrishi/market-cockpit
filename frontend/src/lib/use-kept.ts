'use client';
// zzz1485 — a filter that stays as he left it on this device. The first paint uses `initial` (server and browser agree), then the kept value.
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
export function useKept<T>(key: string, initial: T, ok: (v: unknown) => boolean = (v) => typeof v === typeof initial): [T, Dispatch<SetStateAction<T>>] {
  const [v, setV] = useState<T>(initial), touched = useRef(false);
  useEffect(() => { if (touched.current) return; try { const s = JSON.parse(localStorage.getItem(key) ?? 'null'); if (s != null && ok(s)) setV(s as T); } catch { /* not kept */ } }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!touched.current) return; try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* not kept */ } }, [key, v]);
  return [v, useCallback((x) => { touched.current = true; setV(x); }, [])];
}
