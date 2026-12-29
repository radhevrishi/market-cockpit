'use client';
// zzz1485 — on the company page: previous / next company of the list he came from (also j / k), and the companies he looked at last.
import { useEffect, useState, type CSSProperties } from 'react';
import NavLink from '@/components/NavLink';
import { around, companyOf, keptList, recentCompanies, sameCo, seenCompany, type Co, type KeptList } from '@/lib/page-flow';
import { linkOf } from '@/lib/quick-run';
const a: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 8, padding: '5px 11px', minHeight: 32, display: 'inline-flex', alignItems: 'center', color: 'var(--mc-text-1)', textDecoration: 'none', fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap' };

export default function CompanyBar({ search }: { search: string }) {
  const [list, setList] = useState<KeptList | null>(null), [last, setLast] = useState<Co[]>([]), c = companyOf(`/stock-sheet?${search}`);
  useEffect(() => { setList(keptList()); const me = companyOf(`/stock-sheet?${search}`); setLast(recentCompanies().filter((x) => !me || !sameCo(x, me)).slice(0, 8)); if (me) seenCompany(me); }, [search]);
  const n = c ? around(list, c) : null; if (!n && !last.length) return null;
  return (
    <nav aria-label="Companies" className="mc-swipe-mobile" data-testid="company-bar" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '10px 16px 0', fontSize: 13.5, color: 'var(--mc-text-3)' }}>
      {n && list && <>
        {n.prev && <NavLink href={linkOf.page(n.prev)} style={a} title="Previous company (key k)">‹ {n.prev.t}</NavLink>}
        <span style={{ whiteSpace: 'nowrap' }}>{n.i} of {n.n}, <NavLink href={list.href} style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>{list.from}</NavLink></span>
        {n.next && <NavLink href={linkOf.page(n.next)} style={a} title="Next company (key j)">{n.next.t} ›</NavLink>}
      </>}
      {last.length > 0 && <span style={{ whiteSpace: 'nowrap', marginLeft: n ? 12 : 0 }}>Looked at last:</span>}
      {last.map((x) => <NavLink key={`${x.m}${x.t}`} href={linkOf.page(x)} style={{ ...a, fontWeight: 600, color: 'var(--mc-text-2)' }}>{x.t}</NavLink>)}
    </nav>
  );
}
