'use client';
// zzz1424 — small shared pieces of the Rotation & Leadership page.
import React from 'react';
import { QUAD_TONE, T, tint } from '@/components/dashboard/theme-rotation/tokens';
import type { Quad } from '@/lib/rotation-engine/types';

export const n1 = (v: number | null | undefined, dp = 1) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}`);
export const pct = (v: number | null | undefined, dp = 1) => (v == null ? '—' : `${n1(v, dp)}%`);
export const whole = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v)}%`);
export const toneOf = (v: number | null | undefined) => (v == null ? T.faint : v > 0 ? T.up : v < 0 ? T.down : T.dim);
export const day = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const ARROW: Record<Quad, string> = { Leading: '↗', Improving: '↖', Weakening: '↘', Lagging: '↙' };
export function QuadTag({ q, was, soft }: { q: Quad | null; was?: Quad | null; soft?: boolean }) {
  if (!q) return <span style={{ color: T.faint }}>—</span>;
  const c = QUAD_TONE[q];
  return <span className="rot-tag" title={`${was && was !== q ? `Was ${was} a week ago. ` : ''}${soft ? 'Read from the members’ returns (no price board for this group).' : 'Price board: strength against the index and its momentum.'}`}
    style={{ color: c, background: tint(c, 12), borderColor: tint(c, 40), borderStyle: soft ? 'dashed' : 'solid' }}>{ARROW[q]} {q}{was && was !== q ? ' •' : ''}</span>;
}
export const Chip = ({ on, onClick, children, title }: { on?: boolean; onClick?: () => void; children: React.ReactNode; title?: string }) => (
  <button type="button" className="rot-chip" aria-pressed={on} onClick={onClick} title={title}>{children}</button>
);
export async function copyText(text: string): Promise<boolean> { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
export function saveFile(name: string, text: string, type = 'text/csv') {
  const a = document.createElement('a'), u = URL.createObjectURL(new Blob([text], { type }));
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1_000);
}
