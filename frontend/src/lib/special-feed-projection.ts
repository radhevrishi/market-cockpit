import { homeRowsFromFinal } from './special-sit-final';

type VerifiedFeed = {
  last_updated?: string;
  events?: unknown[];
  final_events?: Parameters<typeof homeRowsFromFinal>[0];
};

/** The same verified, ordered rows as the existing dashboard. Do not copy raw
 * filings, unverified queue entries or audit details into small projections. */
export function compactSpecialFeed(view: string | null, feed: VerifiedFeed) {
  if (view === 'counts') {
    return { last_updated: feed.last_updated, event_count: Array.isArray(feed.events) ? feed.events.length : 0 };
  }
  if (view === 'home') {
    return {
      last_updated: feed.last_updated,
      home_rows: homeRowsFromFinal(Array.isArray(feed.final_events) ? feed.final_events : [], 500),
    };
  }
  return null;
}

export const EARLY_SPECIAL_KEY='specsit:early-change:IN:v1';
type SpecialItem=NonNullable<VerifiedFeed['final_events']>[number]&{excluded_from_equity_radar?:boolean};
export function earlySpecialFeed(feed:{final_events?:readonly SpecialItem[]},at:number){
  const confirmed=(feed.final_events??[]).filter(e=>e.final?.evidence_state==='CONFIRMED'&&
    e.final.issuer?.state==='RESOLVED'&&e.final.issuer.market==='IN'&&e.final.source_url&&
    !e.excluded_from_equity_radar&&e.tier!=='NOISE');
  // A verified newspaper article may point to a separate supporting filing.
  // Its headline is still secondary unless it came from that filing itself.
  const filings=new Set(confirmed.filter(e=>e.primary_filing?.link===e.final?.source_url).map(e=>e.event_id));
  const items=homeRowsFromFinal(confirmed,500).map(e=>({
    ticker:e.ticker,day:e.announced_at,title:e.headline,url:e.source_url,kind:e.event_type,
    official:e.provenance==='FILED'&&filings.has(e.id),
  }));
  return {at,items,truncated:confirmed.length>items.length};
}
