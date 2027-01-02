import type { TgItem } from './transformational/core';
import type { ChartList } from './command-center/chart-list';
import type { StockRow } from './rotation-engine/types';

export type Investigation = Pick<ChartList, 'market' | 'symbols'>;

/** Snapshot order is authoritative. Never fall back to the full feed on zero matches. */
export function selectCompanies<T extends { market: string; ticker: string }>(rows: readonly T[], scope: Investigation): T[] {
  const ranks = new Map(scope.symbols.map((t, i) => [t, i]));
  const rank = (r: T) => ranks.get(r.ticker.toUpperCase())!;
  return rows.filter(r => r.market === scope.market && rank(r) !== undefined).sort((a,b) => rank(a) - rank(b));
}

/** The benchmark is subtracted from each constituent before averaging. */
export function leadershipRead(rows: readonly Pick<StockRow, 't'|'x1'|'eps'>[]) {
  const known = rows.flatMap(r => r.x1 != null && Number.isFinite(r.x1) ? [{ t:r.t, v:r.x1 }] : []);
  const top = known.reduce<typeof known[number] | null>((a,b) =>
    !a || b.v > a.v || (a.v === b.v && b.t < a.t) ? b : a, null);
  const sum = known.reduce((s,r) => s+r.v, 0);
  const eps = rows.filter(r => Number.isFinite(r.eps));
  return {
    count: known.length, ahead: known.filter(r => r.v > 0).length,
    top: top?.t ?? null, average: known.length ? sum / known.length : null,
    without: top && known.length > 1 ? (sum-top.v)/(known.length-1) : null,
    epsKnown: eps.length, epsUp: eps.filter(r => r.eps! > 0).length,
  };
}

// Group exact same-date reports only. A changed figure or passage creates its own entry.
// No inferred project identity, and no loss of the original URLs.
export function eventHistory(rows: readonly TgItem[]) {
  const records = new Map<string,TgItem[]>();
  const normal = (s?:string|null) => s?.trim().replace(/\s+/g,' ').toLowerCase();
  for (const x of rows) {
    const key = JSON.stringify([x.market,x.ticker,x.kind,x.eventDate || x.id,normal(x.headline),
      normal(x.quote),normal(x.whatChanged),x.orderToRevenuePct,x.durationYears,x.materiality]);
    const prior = records.get(key);
    if (prior) prior.push(x);
    else records.set(key,[x]);
  }
  return [...records].map(([key, items]) => ({
    key, items: items.sort((a,b)=>a.sessionDate.localeCompare(b.sessionDate)),
  })).sort((a,b) => (a.items[0].eventDate || a.items[0].sessionDate)
    .localeCompare(b.items[0].eventDate || b.items[0].sessionDate));
}

/** Reading prompts only. Do not promote lexical cues into confirmed stages. */
export function evidenceLabel(x:TgItem) {
  const text = x.headline+' '+(x.quote || '');
  if (/\b(cancel(?:l?ed|lation)|withdrawn|terminated|revoked)\b/i.test(text)) return 'Check cancellation or withdrawal';
  if (/\b(delay\w*|defer\w*|postpon\w*)\b/i.test(text)) return 'Check delay';
  if (/\b(propos\w*|plan\w*|intend\w*|pilot|prototype|mou)\b/i.test(text)) return 'Proposal or pilot · verify execution';
  if (x.evidence === 'press') return 'Press report · seek filing';
  if (x.kind === 'RESULTS') return 'Results · check cash conversion';
  if (x.kind === 'ORDERS') return 'Order disclosure · verify delivery';
  if (x.kind === 'CAPACITY') return 'Capacity · check commissioning and actual utilisation';
  return 'Announcement · verify execution';
}

/** Week-over-week movement in median RS for the same current constituent set. */
export function rankChanges(groups:readonly Pick<import('./rotation-engine/types').GroupRow,'id'|'name'|'rs'|'rs1'>[]) {
  const changes = groups.flatMap(g=>g.rs!=null && g.rs1!=null && Number.isFinite(g.rs-g.rs1)
    ? [{...g,change:g.rs-g.rs1}] : []);
  const biggest = (direction:1|-1) => changes.filter(g=>direction*g.change>0)
    .sort((a,b)=>direction*(b.change-a.change) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))[0] ?? null;
  return {rising:biggest(1),falling:biggest(-1),covered:changes.length};
}

/** Mask mismatched and unverified closes for display only. Keep the engine's scores intact. */
export function alignedReturns(row:StockRow, session:string, indexClose?:string) {
  const same = !!session && session === row.priceDate;
  if (same && indexClose === session) return row;
  return {...row, chg:same ? row.chg : null, x1:null, x3:null, x6:null, x12:null};
}

type Industry = {id:string; signals:readonly unknown[]; companies:readonly {ticker:string; large:boolean}[]};
export function radarSelection(groups:readonly Industry[], smallOnly:boolean, showQuiet:boolean, open:string|null) {
  const shown = groups.filter(g=>g.signals.length || showQuiet);
  const expanded = shown.find(g=>g.id===open);
  const names = (items:readonly Industry[]) => [...new Set(items.flatMap(g=>g.companies
    .filter(c=>!smallOnly || !c.large).map(c=>c.ticker)))];
  return {visible:names(shown), mapped:names(expanded ? [expanded] : shown), expanded:expanded?.id};
}

// Linked selections may contain an explicit BSE venue. Stage data for an
// identically named NSE symbol must not qualify that separate listing.
export function trendListing(ticker:string,venues:ReadonlyMap<string,'BSE'|'NSE'|null>,weekly?:boolean) {
  return weekly&&venues.get(ticker.toUpperCase())==='BSE'?'BSE:'+ticker:ticker;
}
