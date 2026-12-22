'use client';
// zzz1438 — on a phone the filters of several pages filled two to six screens before the first company. This closes such a block behind
// one button on narrow screens only. On a computer nothing changes: the button is not shown and the wrapper takes no space of its own
// (display: contents), so the block keeps its place in the row or column around it. Styles: `.mc-fold` in globals.css.
import { useState, type ReactNode } from 'react';

export function PhoneFold({ label, note, children, testId }: { label: string; note?: ReactNode; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mc-fold" data-open={open ? '1' : '0'} data-testid={testId}>
      <button type="button" className="mc-fold-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{open ? '▾' : '▸'} {label}</span>{note != null && <span className="mc-fold-note">{note}</span>}
      </button>
      <div className="mc-fold-body">{children}</div>
    </div>
  );
}
