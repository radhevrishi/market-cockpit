// zzz1430 — one order for the raises: Sky Gold 40%, Multibagger 35%, price against comparable companies 25%. The weights follow the 5-year test
// (each part alone had a link with the later price; together the link was the strongest). Known parts only, at least two. Pure.
import { cheapScore } from './gu-peer-value';
export const OVERALL_WEIGHTS = { sky: 0.4, mb: 0.35, price: 0.25 } as const;
export interface Overall { score: number; parts: Array<{ k: 'sky' | 'mb' | 'price'; label: string; v: number | null; w: number }> }
export function overallScore(sky: number | null | undefined, mb: number | null | undefined, peerGapPct: number | null | undefined): Overall | null {
  const parts: Overall['parts'] = [{ k: 'sky', label: 'Next Sky Gold', v: sky ?? null, w: OVERALL_WEIGHTS.sky }, { k: 'mb', label: 'Multibagger', v: mb ?? null, w: OVERALL_WEIGHTS.mb }, { k: 'price', label: 'Price against peers', v: peerGapPct == null ? null : cheapScore(peerGapPct), w: OVERALL_WEIGHTS.price }];
  const known = parts.filter((p) => p.v != null); if (known.length < 2) return null;
  return { score: Math.round(known.reduce((s, p) => s + p.v! * p.w, 0) / known.reduce((s, p) => s + p.w, 0)), parts };
}
export const overallWord = (s: number) => (s >= 65 ? 'Strong' : s >= 52 ? 'Good' : s >= 40 ? 'Ordinary' : 'Weak');
