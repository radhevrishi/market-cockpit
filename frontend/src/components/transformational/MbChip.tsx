'use client';
// zzz1166 — the "multibagger chance" chip: the rules read (always), and the AI read beside it when there is one. Click opens why.
import React, { useState } from 'react';
import { R, tint } from '@/components/special-situations/radar-tokens';
import { AI_POINTS, MB_NAME, MB_WORD, aiIsCurrent, chanceOf, priceRoomFailed, type AiMb, type EvidenceChain, type MbLabel, type MbView } from '@/lib/transformational/core';

export const MB_COLOR: Record<MbLabel, string> = { HIGH: R.green, MEDIUM: R.cyan, LOW: R.amber, UNLIKELY: R.grey };

export function MbChip({ mb, ai: ai0, chain, compact = false }: { mb: MbView; ai?: AiMb | null; chain?: EvidenceChain; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  // zzz1278 — an AI read from the older prompt is not shown or blended; it is being read again
  const staleAi = !!ai0 && !aiIsCurrent(ai0);
  const ai = staleAi ? null : ai0;
  const c = MB_COLOR[mb.label];
  const ac = ai ? MB_COLOR[ai.label] : null;
  const all = chanceOf({ mb, ai, chain });
  const showOverall = !!ai || all.score !== mb.score;
  const oc = MB_COLOR[all.label];
  // zzz1190 — rules and AI far apart: say why, before anyone reads the blended number
  const gap = ai ? mb.score - AI_POINTS[ai.label] : 0;
  const differ = ai && Math.abs(gap) >= 30
    ? (gap > 0
      ? `Rules rate it higher: they count ${mb.plus.slice(0, 2).join('; ') || 'the filed figures'} — the AI weighs ${ai.risks.slice(0, 2).join('; ') || 'risks the rules cannot see'}.`
      : `AI rates it higher: it sees ${ai.why.slice(0, 2).join('; ') || 'more upside'} — the rules hold back for ${mb.minus.slice(0, 2).join('; ') || 'missing filed figures'}.`)
    : null;
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 4, verticalAlign: 'top' }}>
      {showOverall && (
        <button type="button" onClick={() => setOpen((v) => !v)} title={priceRoomFailed({ chain }) ? 'The price-room check limits the overall ranking to Medium.' : 'The overall ranking combines the rules and AI reads.'}
          style={{ cursor: 'pointer', alignSelf: 'flex-start', fontSize: 12, fontWeight: 900, padding: '3px 9px', borderRadius: 6, border: `1px solid ${oc}`, color: oc, background: tint(oc, 14), whiteSpace: 'nowrap' }}>
          Overall: {MB_WORD[all.label]} · {all.score}/100
        </button>
      )}
      <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => setOpen((v) => !v)} title="Multibagger potential (rules) — a research priority, not a tested probability: size, how big and lasting the event is, growth, margin, cash, theme, evidence, how far the share already ran. Click for why."
          style={{ cursor: 'pointer', fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, border: `1px solid ${c}`, color: c, background: tint(c, 10), whiteSpace: 'nowrap' }}>
          🚀 {showOverall ? 'Rules' : MB_NAME}: {MB_WORD[mb.label]} · {mb.score}/100
        </button>
        {staleAi && <span title="The AI read on this row came from an older, too-strict question; it is being read again (up to 60 rows a day, strongest first). Until then the rules read is the ranking." style={{ fontSize: 10.5, color: R.dim, alignSelf: 'center' }}>🤖 AI re-read pending</span>}
        {ai && ac && (
          <button type="button" onClick={() => setOpen((v) => !v)} title="The AI's own read of the same facts (a second opinion). Click for why."
            style={{ cursor: 'pointer', fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, border: `1px dashed ${ac}`, color: ac, background: tint(ac, 8), whiteSpace: 'nowrap' }}>
            🤖 AI: {MB_WORD[ai.label]}
          </button>
        )}
      </span>
      {differ && <span title={differ} style={{ fontSize: 10.5, fontWeight: 800, color: R.amber }}>⚖ rules and AI disagree — {open ? 'see why below' : 'click for why'}</span>}
      {open && (
        <span style={{ display: 'block', fontSize: 12, lineHeight: 1.45, color: R.text, background: R.bg2, border: `1px solid ${R.border}`, borderRadius: 8, padding: '8px 10px', maxWidth: 560 }}>
          {differ && <span style={{ display: 'block', marginBottom: 6, padding: '5px 7px', borderRadius: 6, background: tint(R.amber, 10), color: R.text }}><b style={{ color: R.amber }}>Why they differ:</b> {differ} The blended score hides this — settle it before acting.</span>}
          <b style={{ color: c }}>Rules read ({mb.score}/100)</b>
          {mb.plus.length > 0 && <span style={{ display: 'block' }}>{mb.plus.map((p) => <span key={p} style={{ display: 'block', color: R.green }}>+ {p}</span>)}</span>}
          {mb.minus.length > 0 && <span style={{ display: 'block' }}>{mb.minus.map((p) => <span key={p} style={{ display: 'block', color: R.red }}>− {p}</span>)}</span>}
          {ai && (
            <span style={{ display: 'block', marginTop: 6, paddingTop: 6, borderTop: `1px solid ${R.border}` }}>
              <b style={{ color: ac || R.text }}>AI read · {MB_WORD[ai.label]}</b>
              {ai.why.map((w) => <span key={w} style={{ display: 'block', color: R.green }}>+ {w}</span>)}
              {ai.risks.map((w) => <span key={w} style={{ display: 'block', color: R.red }}>− {w}</span>)}
              {ai.verifyNext.length > 0 && <span style={{ display: 'block', marginTop: 4, color: R.dim }}>Check next: {ai.verifyNext.join(' · ')}</span>}
              {ai.theme && <span style={{ display: 'block', color: R.dim }}>AI suggests theme: {ai.theme}</span>}
            </span>
          )}
          <span style={{ display: 'block', marginTop: 4, color: R.faint, fontSize: 11 }}>A research priority from the filed facts — not a tested probability, forecast or advice.</span>
        </span>
      )}
    </span>
  );
}
