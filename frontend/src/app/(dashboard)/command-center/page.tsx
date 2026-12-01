'use client';
// zzz1320 — /command-center: screener · synced charts · watchlist on one screen (components/command-center/CommandCenter.tsx).
import dynamic from 'next/dynamic';

const CommandCenter = dynamic(() => import('@/components/command-center/CommandCenter'), {
  ssr: false,
  loading: () => <div style={{ padding: 24, color: 'var(--mc-text-3)' }}>Loading Command Center…</div>,
});

export default function CommandCenterPage() {
  return <CommandCenter />;
}
