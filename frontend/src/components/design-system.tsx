'use client';

import CommandPalette from '@/components/GlobalSearch';

// ─────────────────────────────────────────────────────────────────────────
// DESIGN SYSTEM PRIMITIVES — PATCH 1061 (HANDOFF4)
//
// Single entry-point for the four primitives DESIGN_AUDIT.md ranked top:
//   • Toast / useToast      (audit #2 + #7)
//   • EmptyState            (audit #5)
//   • Tooltip               (audit #4)
//   • CommandPalette (⌘K)   (audit #1)
//
// All four are dependency-free: only React + the styles in
// styles/design-system.css. They render on the client (no SSR-required state)
// and are safe to mount inside the existing Providers tree at the root layout.
//
// USAGE
// ─────
// 1. layout.tsx (already in PATCH 1061 layout-update commit):
//      import { ToastProvider, CommandPalette } from '@/components/design-system';
//      <ToastProvider>
//        <CommandPalette />
//        {children}
//      </ToastProvider>
//
// 2. Any client component:
//      import { useToast } from '@/components/design-system';
//      const { toast } = useToast();
//      toast({ title: 'Copied 42 tickers', tone: 'ok' });
//
// 3. EmptyState / Tooltip:
//      import { EmptyState, Tooltip } from '@/components/design-system';
//      <EmptyState icon="📭" title="No earnings filings" hint="Try a wider date range" />
//      <Tooltip label="Return on Capital Employed">ROCE</Tooltip>
// ─────────────────────────────────────────────────────────────────────────

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

// ═════════════════════════════════════════════════════════════════════════
// TOAST
// ═════════════════════════════════════════════════════════════════════════

export type ToastTone = 'ok' | 'warn' | 'err' | 'info';

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface ToastRecord extends ToastInput {
  id: number;
  tone: ToastTone;
  durationMs: number;
}

interface ToastContextValue {
  toast: (input: ToastInput) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let __toastSeq = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const tm = timersRef.current.get(id);
    if (tm) {
      clearTimeout(tm);
      timersRef.current.delete(id);
    }
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = ++__toastSeq;
      const rec: ToastRecord = {
        id,
        title: input.title,
        description: input.description,
        tone: input.tone ?? 'info',
        durationMs: input.durationMs ?? 4500,
      };
      setToasts((prev) => [...prev, rec]);
      const tm = setTimeout(() => dismiss(id), rec.durationMs);
      timersRef.current.set(id, tm);
      return id;
    },
    [dismiss],
  );

  // Clean up timers on unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((tm) => clearTimeout(tm));
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="mc-toast-region"
        role="region"
        aria-label="Notifications"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`mc-toast mc-toast--${t.tone}`}
            role={t.tone === 'err' ? 'alert' : 'status'}
            onClick={() => dismiss(t.id)}
          >
            <div style={{ fontWeight: 600, marginBottom: t.description ? 4 : 0 }}>
              {t.title}
            </div>
            {t.description ? (
              <div style={{ color: 'var(--mc-text-3)' }}>{t.description}</div>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (ctx) return ctx;
  // Safe no-op when ToastProvider isn't mounted (e.g., login screen)
  return {
    toast: () => -1,
    dismiss: () => {},
  };
}

// ═════════════════════════════════════════════════════════════════════════
// EMPTY STATE
// ═════════════════════════════════════════════════════════════════════════

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  hint?: React.ReactNode;
  action?: { label: string; onClick: () => void };
  /** Vertical padding multiplier. Default 6 = comfy. Use 3 for inline panels. */
  pad?: number;
}

export function EmptyState({ icon = '📭', title, hint, action, pad = 6 }: EmptyStateProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--mc-space-3)',
        padding: `calc(var(--mc-space-4) * ${pad}) var(--mc-space-4)`,
        color: 'var(--mc-text-3)',
        textAlign: 'center',
      }}
      role="status"
    >
      <div style={{ fontSize: 36, lineHeight: 1, opacity: 0.85 }} aria-hidden>
        {icon}
      </div>
      <div
        style={{
          color: 'var(--mc-text-1)',
          fontSize: 'var(--mc-text-h3)',
          fontWeight: 600,
        }}
      >
        {title}
      </div>
      {hint ? (
        <div style={{ fontSize: 'var(--mc-text-sm)', maxWidth: 420 }}>{hint}</div>
      ) : null}
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="mc-tap"
          style={{
            marginTop: 'var(--mc-space-2)',
            padding: '6px 14px',
            background: 'var(--mc-accent)',
            color: 'white',
            border: 'none',
            borderRadius: 'var(--mc-radius)',
            fontSize: 'var(--mc-text-sm)',
            cursor: 'pointer',
          }}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════
// TOOLTIP
// ═════════════════════════════════════════════════════════════════════════

export interface TooltipProps {
  label: React.ReactNode;
  children: React.ReactNode;
  /** Tooltip side relative to trigger. Default: 'top'. */
  side?: 'top' | 'bottom';
}

export function Tooltip({ label, children, side = 'top' }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const triggerStyle: React.CSSProperties = {
    position: 'relative',
    display: 'inline-flex',
    cursor: 'help',
  };
  const bubbleStyle: React.CSSProperties = {
    [side === 'top' ? 'bottom' : 'top']: 'calc(100% + 6px)',
    left: '50%',
    transform: 'translateX(-50%)',
  };
  return (
    <span
      style={triggerStyle}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={open ? id : undefined}
    >
      <span className="mc-tooltip-trigger">{children}</span>
      {open ? (
        <span id={id} role="tooltip" className="mc-tooltip-bubble" style={bubbleStyle}>
          {label}
        </span>
      ) : null}
    </span>
  );
}

export { CommandPalette };
export type { CommandItem } from '@/lib/portal-search';
export type { CommandPaletteProps } from '@/components/GlobalSearch';

// Default export for convenience: <DesignSystem /> renders the global pieces.
export default function DesignSystem({ children }: { children?: React.ReactNode }) {
  return (
    <ToastProvider>
      <CommandPalette />
      {children}
    </ToastProvider>
  );
}
