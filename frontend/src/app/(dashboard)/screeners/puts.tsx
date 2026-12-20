'use client';

import { useState } from 'react';
import PutScreener from '@/components/options-ideas/PutScreener';

export default function PutTab() {
  const [market, setMarket] = useState<'US' | 'IN'>('US');
  return <>
    <label>Market <select value={market} onChange={e => setMarket(e.target.value === 'IN' ? 'IN' : 'US')}>
      <option value="US">USA</option>
      <option value="IN">India</option>
    </select></label>
    <PutScreener key={market} market={market} />
  </>;
}
