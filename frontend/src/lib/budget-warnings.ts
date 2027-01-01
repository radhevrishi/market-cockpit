import type {AiBudgetStatus} from './ai-quotas';

export function warningBands(b:AiBudgetStatus){
  return b.metrics.filter(m=>m.limit>0&&m.name.endsWith('USD')&&m.threshold>0).flatMap(m=>{
    const period=m.name.startsWith('Monthly')?b.month:b.day;
    return [50,75,90,100].filter(n=>n<=m.threshold).map(n=>({
      key:'ai-budget-v1-'+period+'-'+m.name.replace(/ /g,'-')+'-'+n,
      name:m.name,line:m.name+' · '+m.threshold+'% band · $'+m.used.toFixed(2)+' of $'+m.limit.toFixed(2),
    }));
  });
}

// Share the existing scheduled Data Watch. A jump across several bands produces
// a single message, with a durable key for each band. No notification on GET.
export async function budgetWarnings(){
  const {aiBudgetStatus}=await import('./anthropic-meter');
  const budget=await aiBudgetStatus();
  if(budget.state==='unavailable')return 'meter unavailable';
  if(budget.state==='paused')return 'paused';
  const bands=warningBands(budget);
  if(!bands.length)return 'within budget';
  const {isRedisAvailable}=await import('./kv');
  if(!isRedisAvailable())return 'notification store unavailable';
  const {notifyOwnerOnceMany}=await import('./owner-notify');
  const sent=await notifyOwnerOnceMany(bands.map(b=>b.key),keys=>{
    const fresh=bands.filter(b=>keys.includes(b.key));
    return {
      subject:'Market Cockpit · AI spending check',
      text:[...new Set(fresh.map(b=>b.line)), 'Estimated model charges including open reservations. Review System Health for remaining capacity. Daily limits reset at midnight UTC.'].join('\n'),
      topic:'ALERTS',idempotencyKey:keys.join('_').slice(-220),
    };
  },45);
  return !sent?'no new band':sent.email==='sent'||sent.telegram==='sent'?'accepted':'notification not confirmed';
}
