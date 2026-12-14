'use client';
// zzz1294 — the hub bar above every page: the seven main hubs, the current hub's sub-tabs, an IN / US switch where the
// tool has a USA twin, and the extra pages / saved presets of the current sub-tab as small links. Pure navigation:
// every page keeps its own address.
import { useEffect, useRef, useState } from 'react';
import NavLink from '@/components/NavLink';
import { HUBS, hubFor, linkMatch, type HubTab } from '@/lib/nav-hubs';

const chip = (on: boolean): React.CSSProperties => ({
  fontSize: 12.5, fontWeight: on ? 900 : 700, padding: '3px 10px', borderRadius: 999, whiteSpace: 'nowrap', textDecoration: 'none',
  border: `1px solid ${on ? 'var(--mc-cyan)' : 'var(--mc-border-2)'}`, color: on ? 'var(--mc-cyan)' : 'var(--mc-text-2)',
  background: on ? 'color-mix(in srgb, var(--mc-cyan) 12%, transparent)' : 'transparent',
});

export default function HubTabs({ pathname, search }: { pathname: string; search: string }) {
  const [hash, setHash] = useState('');
  const [expandedHub,setExpandedHub]=useState<string|null>(null);
  useEffect(() => { const f = () => setHash(window.location.hash || ''); f(); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, [pathname]);
  const nav = useRef<HTMLElement>(null);
  const at = hubFor(pathname, search, hash);
  useEffect(() => {
    if (!at) {
      document.title = (pathname.split('/').pop()?.replace(/-/g, ' ') || 'Home') + ' · Market Cockpit';
      return;
    }
    const detail = at.tab.more?.find(m => m.href === at.link);
    document.title = (detail?.label || at.tab.label) + ' · Market Cockpit';
    for (const active of nav.current?.querySelectorAll<HTMLElement>('[aria-current="page"]') ?? []) {
      const row = active.closest<HTMLElement>(window.matchMedia('(max-width: 767px)').matches
        ? 'nav > div' : 'nav > div:first-child, .mc-hub-levels > div');
      if (!row) continue;
      const r = row.getBoundingClientRect();
      const a = active.getBoundingClientRect();
      if (a.right > r.right || a.left < r.left) row.scrollLeft += a.left - r.left - 10;
    }
  }, [pathname, search, hash, at?.link, at?.tab.label, at?.tab.more]);
  const isOn = (t: HubTab) => at?.tab === t;
  const extras=at?.hub.tabs.filter(t=>t.secondary&&!isOn(t))??[];
  const expanded=!!at&&expandedHub===at.hub.id;
  const linkOn = (l: string) => linkMatch(l, pathname, search, hash) >= 0 && at?.link === l;
  return (
    <nav ref={nav} aria-label="Main hubs" data-testid="hub-tabs" style={{ borderBottom: '1px solid var(--mc-border-1)', background: 'var(--mc-bg-1)', padding: '6px 12px', display: 'grid', gap: 5 }}>
      <div className="mc-hub-primary" style={{ display: 'flex', gap: 6, overflowX: 'auto', alignItems: 'center' }}>
        {HUBS.map((h) => {
          const on = at?.hub.id === h.id;
          return <NavLink aria-current={on ? 'page' : undefined} key={h.id} href={h.home} title={h.blurb} style={{ ...chip(on), fontSize: 13, padding: '4px 12px' }}>{h.icon} {h.label}</NavLink>;
        })}
      </div>
      <div className={at ? "mc-hub-levels" : undefined} style={{ display: at ? 'grid' : 'none', gap: 5, minWidth: 0 }}>
      {at && (
        <div style={{ display: 'flex', gap: 5, overflowX: 'auto', alignItems: 'center' }}>
          {at.hub.tabs.filter(t=>!t.secondary||isOn(t)||expanded).map((t) => (
            <span key={t.href} style={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 2 }}>
              {t.ext
                ? <a href={t.href} target="_blank" rel="noopener noreferrer" style={chip(false)}>{t.label} ↗</a>
                : <NavLink aria-current={isOn(t) ? 'page' : undefined} href={isOn(t) && at.market === 'US' && t.us ? t.us : t.href} style={chip(isOn(t))}>{t.label}</NavLink>}
              {t.us && isOn(t) && (
                <span style={{ display: 'inline-flex', border: '1px solid var(--mc-border-2)', borderRadius: 999, overflow: 'hidden' }}>
                  {([['IN', t.href, '🇮🇳'], ['US', t.us, '🇺🇸']] as const).map(([m, href, flag]) => (
                    <NavLink key={m} href={href} title={m === 'IN' ? 'India' : 'USA'} style={{ fontSize: 11.5, fontWeight: 800, padding: '2px 7px', textDecoration: 'none', color: at.market === m || (at.market == null && m === 'IN') ? 'var(--mc-cyan)' : 'var(--mc-text-3)', background: at.market === m || (at.market == null && m === 'IN') ? 'color-mix(in srgb, var(--mc-cyan) 12%, transparent)' : 'transparent' }}>{flag} {m}</NavLink>
                  ))}
                </span>
              )}
            </span>
          ))}
          {extras.length>0&&<button type="button" aria-expanded={expanded} onClick={()=>setExpandedHub(expanded?null:at.hub.id)} style={{...chip(false),cursor:'pointer',flexShrink:0}}>{expanded?'Fewer tools':`More tools (${extras.length})`}</button>}
        </div>
      )}
      {pathname !== '/market-leadership' && at?.tab.more?.length ? (
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', alignItems: 'center', fontSize: 12 }}>
          <span style={{ color: 'var(--mc-text-4)', fontWeight: 800, whiteSpace: 'nowrap' }}>{at.tab.label.toUpperCase()} ›</span>
          <NavLink href={at.tab.href} style={{ color: linkOn(at.tab.href) ? 'var(--mc-cyan)' : 'var(--mc-text-3)', fontWeight: linkOn(at.tab.href) ? 900 : 600, textDecoration: 'none' }}>Overview</NavLink>
          {at.tab.more.map((m) => /^https?:/.test(m.href) ? <a key={m.href} href={m.href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--mc-text-3)', fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>{m.label}</a> : <NavLink aria-current={linkOn(m.href) ? 'page' : undefined} key={m.href} href={m.href} style={{ color: linkOn(m.href) ? 'var(--mc-cyan)' : 'var(--mc-text-3)', fontWeight: linkOn(m.href) ? 900 : 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>{m.label}</NavLink>)}
        </div>
      ) : null}
      </div>
    </nav>
  );
}
