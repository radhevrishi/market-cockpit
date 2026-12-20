'use client';

import { useSearchParams } from 'next/navigation';
import PutScreener from '@/components/options-ideas/PutScreener';

export default function PutTab() {
  const market = useSearchParams().get('market') === 'IN' ? 'IN' : 'US';
  const setMarket = (market: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('market', market === 'IN' ? 'IN' : 'US');
    window.history.replaceState(null, '', url.href);
  };
  return <>
    <label>Market <select value={market} onChange={e => setMarket(e.target.value)}>
      <option value="US">USA</option>
      <option value="IN">India</option>
    </select></label>
    <PutScreener key={market} market={market} />
  </>;
}
