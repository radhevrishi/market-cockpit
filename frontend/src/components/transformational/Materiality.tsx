import { facilityRead, orderRead } from '@/lib/transformational/investigation';
import type { TgItem } from '@/lib/transformational/core';

export default function Materiality({item,review}:{item:TgItem;review:string|null}) {
  if(item.kind==='ORDERS') {
    const {amount,ratio,duration}=orderRead(item);
    return <div style={{fontSize:13,lineHeight:1.55,marginBlock:5}}>
      {review && <strong>{review}.</strong>}
      <div>Order value in excerpt · {amount ?? 'unresolved (check scope, currency and units)'}
        {!review && (ratio!=null ? <> · ≈ {ratio}% of estimated annual sales (market cap ÷ price-to-sales)</> : ' · Comparable annual sales ratio unavailable')}</div>
      <div>Timing · {duration}. Check deliveries, booked sales and collections separately.</div>
    </div>;
  }
  if(item.kind!=='CAPACITY') return null;
  const facts=facilityRead(item.quote ?? '');
  return <div style={{fontSize:13,lineHeight:1.55,marginBlock:5}}>
    {review && <strong>{review}.</strong>}
    <div>Capacity excerpts · confirm units and project scope</div>
    <div>Proposed · {facts.proposed ?? 'quantity or units unclear'}</div>
    <div>Commissioned · {facts.commissioned ?? 'unresolved'}</div>
    <div>Utilisation · {facts.utilisation ?? 'unresolved'}</div>
  </div>;
}
