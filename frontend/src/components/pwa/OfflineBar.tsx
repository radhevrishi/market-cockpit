'use client';
// zzz1428 — says so when the connection is gone: what is on the page is old from that moment, and nothing refreshes.
import { useEffect, useState } from 'react';
import { timeText } from '@/lib/home-state';
export default function OfflineBar() {
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    const off = () => setSince((x) => x ?? Date.now()), on = () => setSince(null);
    if (navigator.onLine === false) off();
    window.addEventListener('offline', off); window.addEventListener('online', on);
    return () => { window.removeEventListener('offline', off); window.removeEventListener('online', on); };
  }, []);
  if (!since) return null;
  return <div role="alert" data-testid="offline-bar" style={{ padding: '7px 16px', fontSize: 14, fontWeight: 700, background: 'var(--mc-warn)', color: '#000' }}>You&apos;re offline since {timeText(since)}. Numbers on this page are from before that. <a href="/" style={{ color: '#000', textDecoration: 'underline' }}>Open the last saved copy of Home</a></div>;
}
