// Server only. Reuse the two NSE files that already feed Tradebook and the India
// screener. A missing date costs one exchange file, never one request per symbol.
import { dbQuery } from '../db';
import { lastCompletedSession } from '../exchange-calendar';
import { ensureIndexHistory } from '../index-history';
import { previousIpoSession } from './ipo-cross';
import { completeNseFile } from './nse-file';
import { yieldToServer } from './yield';
import type { NseDay } from './tech';
import type { StrengthBar, StrengthIndex } from './hidden-strength';

export type HiddenBar = StrengthBar;
export type HiddenIndexBar = StrengthIndex;
export interface HiddenCandles {
  index: HiddenIndexBar[];
  stocks: Map<string, HiddenBar[]>;
  sessions: number;
  notes: string[];
}

const CASH = 'Nifty Smallcap 250';
const PREFIX = 'nse-bhav:';
const READY = 125, CHUNK = 8;
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const key = (d: string) => PREFIX + d;
type Day = { d: string; close: number | null; hasFile: boolean };
type Prices = Record<string, NseDay>;
type Missing = { kind: 'index'|'stocks'; d: string };
export interface HiddenSource {
  inventory(dates: string[]): Promise<Day[]>;
  files(dates: string[]): Promise<Map<string, Prices>>;
  repair(items: Missing[]): Promise<void>;
}

// Only inspect metadata here. Keep the date join indexable via the existing
// (name,d) key. A conflicting differently-capitalised price fails closed.
const source: HiddenSource = {
  async inventory(dates) {
    return dbQuery<Day>(`
      SELECT x.d, (coalesce(pg_column_size(f.data),0)>1024) AS "hasFile",
        CASE WHEN i.lo=i.hi THEN i.lo END AS close
      FROM unnest($1::text[]) x(d)
      LEFT JOIN sec_frame_cache f ON f.key='nse-bhav:' || x.d
      LEFT JOIN LATERAL (
        SELECT min(close) lo, max(close) hi FROM index_close
        WHERE name = ANY($2::text[]) AND d=x.d::date
      ) i ON true`, [dates, [CASH, CASH.toUpperCase(), 'NIFTY Smallcap 250']]);
  },
  async files(dates) {
    const rows = await dbQuery<{key: string; data: Prices}>(
      'SELECT key,data FROM sec_frame_cache WHERE key=ANY($1::text[])', [dates.map(key)]);
    return new Map(rows.map(r => [r.key.slice(PREFIX.length),r.data]));
  },
  repair: replenish,
};

async function fill({kind,d}: Missing) {
  if (kind === 'index') {
    // Limit this call to exactly one date, including an extraordinary NSE session.
    await ensureIndexHistory(d,d,3000,{name:CASH,dates:[d]});
    return;
  }
  const { fetchNseDay } = await import('./in-build');
  const { px } = await fetchNseDay(d); // checks the actual DATE1 and the file's tail
  if (!px) return;
  await dbQuery(`INSERT INTO sec_frame_cache (key,data) VALUES ($1,$2)
    ON CONFLICT (key) DO UPDATE SET data=EXCLUDED.data, fetched_at=now()`,
    [key(d), JSON.stringify(px)]);
  broken.delete(d);
}

// Single process-wide budget for simultaneous builds. Successful repairs live
// in the normal shared tables, not a second cache of millions of JS objects.
let nextFill = 0, pending: Promise<void> | null = null;
const broken = new Set<string>();
async function replenish(items: Missing[]) {
  if (!items.length || pending || Date.now() < nextFill) return;
  nextFill = Date.now()+60_000;
  let at = 0;
  const worker = async () => {
    while (at < items.length) {
      const item = items[at++];
      try { await fill(item); } catch { /* missing when checked again, eligible next minute */ }
      await yieldToServer();
    }
  };
  pending = Promise.all([worker(),worker()]).then(()=>undefined).finally(()=>{pending=null;});
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([pending,new Promise<void>(resolve => { timer=setTimeout(resolve,4500); })]);
  } finally { clearTimeout(timer); }
}

function coverage(calendar: string[], days: Day[]) {
  const available = new Map(days.map(x => [x.d,x]));
  const missing: Missing[] = [];
  const ready: HiddenIndexBar[] = [];
  for (const d of calendar) {
    const day = available.get(d);
    if (!positive(day?.close)) missing.push({kind:'index',d});
    if (!day?.hasFile || broken.has(d)) missing.push({kind:'stocks',d});
    if (!missing.length && positive(day?.close)) ready.push({d,c:day.close});
  }
  return {ready,missing};
}

// NSE publishes the ex-date reference in PREV_CLOSE, including splits and
// bonuses. Chain those prices backwards. Do not remove actual overnight gaps
// by guessing a split from the open. Volume is the reported share count.
type Chain = { bars: HiddenBar[]; previous?: number };
function append(chain: Chain, d:string, quote?: NseDay) {
  if (!Array.isArray(quote)) return false;
  const [c,p,v,o,h,l] = quote;
  if (!positive(c)||!positive(p)||!positive(v)||!positive(o)||!positive(h)||!positive(l)||
      l>Math.min(c,o)||h<Math.max(c,o)) return false;
  const scale = chain.previous == null ? 1 : chain.previous / c;
  const close = c*scale;
  chain.previous = p*scale;
  if (!positive(scale)||!positive(close)||!positive(chain.previous)) return false;
  chain.bars.push({d,o:o*scale,h:h*scale,l:l*scale,c:close,v});
  return true;
}

/** asOf must be the last completed cash session. Invalid and stale bars are
 * absent, never backfilled with yesterday's close. The signal engine enforces
 * its own lookbacks on each symbol's contiguous suffix. */
export async function readHiddenCandles(tickers: readonly string[], asOf: string, sessions: number,
  backend: HiddenSource, now: Date, reuse=0): Promise<HiddenCandles> {
  const out: HiddenCandles = {index:[],stocks:new Map(),sessions:0,notes:[]};
  const wanted = new Set(tickers.map(t=>t.trim().toUpperCase()).filter(Boolean));
  if (asOf!==lastCompletedSession('IN',now)) {
    out.notes.push('Waiting for the completed NSE session '+lastCompletedSession('IN',now)+'.');
    return out;
  }
  if (!wanted.size) return out;
  const count = Number.isFinite(sessions) ? Math.min(260,Math.max(2,Math.floor(sessions))) : 260;
  const calendar = [asOf];
  while(calendar.length<count) calendar.push(previousIpoSession('IN',calendar[calendar.length-1]));
  for (const d of broken) if (d<calendar[count-1]) broken.delete(d);
  let available = coverage(calendar, await backend.inventory(calendar));
  const repairStarted=available.missing.length>0;
  if (repairStarted) {
    const budget = available.ready.length<READY ? 8 : 3;
    await backend.repair(available.missing.slice(0,budget));
    available = coverage(calendar, await backend.inventory(calendar));
  }
  // During a partial backfill inspect only the indexed inventory. Re-read all
  // daily files when a new screen becomes usable or 25 more days are ready.
  if(reuse>0 && available.ready.length>=reuse && available.ready.length<nextCoverage(reuse,count)){
    out.sessions=reuse;
    return out;
  }
  const chains = new Map(Array.from(wanted,t=>[t,{bars:[]} as Chain]));
  const {ready,missing} = available;
  let gap = missing[0];
  batches: for(let i=0;i<ready.length;i+=CHUNK) {
    const batch = ready.slice(i,i+CHUNK);
    const files = await backend.files(batch.map(x=>x.d));
    // Inventory knows file size only. Older bhav archives may be complete
    // but lack OHLC. Discover the entire fetched block before the first gap
    // stops the price chain. Keep the same per-run repair budget.
    const damaged = batch.filter(({d})=>{
      const px=files.get(d);
      if(!px)return true;
      const symbols=Object.keys(px);
      return !completeNseFile(symbols)||!symbols.slice(0,40).some(t=>px[t]?.length>=6);
    });
    if(damaged.length){
      if(backend===source)for(const {d} of damaged)broken.add(d);
      if(!repairStarted)await backend.repair(damaged.slice(0,i<READY?8:3).map(({d})=>({kind:'stocks',d})));
    }
    for (const day of batch) {
      if(day===damaged[0]){
        gap={kind:'stocks',d:day.d};
        break batches;
      }
      const px=files.get(day.d)!;
      out.index.push(day);
      for (const t of wanted) if (!append(chains.get(t)!,day.d,px[t])) wanted.delete(t);
      files.delete(day.d);
    }
    await yieldToServer();
  }
  out.sessions = out.index.reverse().length;
  for (const [t,{bars}] of chains) if (bars.length>=2) out.stocks.set(t,bars.reverse());
  if (gap) out.notes.push(out.sessions+' consecutive sessions through '+asOf+'. Waiting for '+
    (gap.kind==='index'?CASH+' close':'NSE prices')+' on '+gap.d+'.');
  if (out.sessions<READY) out.notes.push('Building NSE history. Each screen checks its own minimum number of sessions.');
  return out;
}

export function nextCoverage(previous:number,total:number){
  return Math.min(previous+25,total,...[2,61,63,84,121].filter(n=>n>previous));
}

const inflight = new Map<string,Promise<HiddenCandles>>();
export function hiddenCandles(tickers: readonly string[], asOf: string, sessions=260,reuse=0): Promise<HiddenCandles> {
  const id = JSON.stringify([asOf,sessions,reuse,[...tickers].sort()]);
  const running = inflight.get(id);
  if (running) return running;
  const request = readHiddenCandles(tickers,asOf,sessions,source,new Date(),reuse).finally(()=>inflight.delete(id));
  inflight.set(id,request);
  return request;
}
