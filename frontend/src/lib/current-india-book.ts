import { CHAT_ID } from './config';
import type { PortfolioHolding } from '@/app/(dashboard)/portfolio/types';

// Only coalesce concurrent reads, never retain a completed holdings list.
// A successful edit invalidates even a response already on the wire.
let active: Promise<PortfolioHolding[] | null> | null = null;
export function invalidateIndiaBook() { active = null; }
export function currentIndiaBook(): Promise<PortfolioHolding[] | null> {
  if (active) return active;
  const read = async (): Promise<PortfolioHolding[] | null> => {
    try {
      const response = await fetch('/api/portfolio?chatId='+encodeURIComponent(CHAT_ID),
        {cache:'no-store',signal:AbortSignal.timeout(10000)});
      if (!response.ok) return null;
      const data = await response.json();
      if (data.exists !== true || !Array.isArray(data.holdings) ||
          data.holdings.some((h:PortfolioHolding)=>typeof h?.symbol!=='string' || !h.symbol.trim() || !Number.isFinite(Number(h.quantity)))) return null;
      return data.holdings;
    } catch { return null; }
  };
  const task: Promise<PortfolioHolding[] | null> = read().then(rows=>active===task ? rows : null)
    .finally(()=>{if(active===task) active=null;});
  active=task;
  return task;
}
