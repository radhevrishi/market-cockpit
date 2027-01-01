'use client';
import { useEffect, useState } from 'react';
import { makeSinceReader, sinceKey } from '@/lib/transformational/home-since';
import type { SinceAdded } from '@/lib/transformational/since-added';

const read = makeSinceReader();

export function useSince(keys: string[]) {
  const signature = sinceKey(keys);
  const [moves, setMoves] = useState<Record<string, SinceAdded | null>>({});
  useEffect(() => {
    const selected: string[] = JSON.parse(signature);
    if (!selected.length) return;
    let active = true;
    const update = () => {
      if (!document.hidden) void read(selected).then(data => { if (active) setMoves(data); });
    };
    update();
    const timer = setInterval(update, 30 * 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [signature]);
  return moves;
}
