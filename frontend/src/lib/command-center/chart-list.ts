/** Ordered research snapshot. Keep the members and source URL off shared links. */
type Venue='BSE'|'NSE';
export type ChartList = {
  exchanges?:(Venue|null)[];
  market:'IN'|'US'; symbols:string[]; selected:string; label:string; from:string; scroll:number; at:number;
};
const endpoint = '/api/v1/command-center/selection';
const ttl = 30 * 60_000;
export function parseChartList(v: unknown, at: number): ChartList | null {
  if (!v || typeof v !== 'object') return null;
  const {market,symbols,selected,label,from,scroll} = v as ChartList;
  if ((market !== 'IN' && market !== 'US') || !Array.isArray(symbols) || !symbols.length || symbols.length > 5000 ||
    !symbols.every(t => typeof t === 'string' && /^[A-Z0-9][A-Z0-9.&_-]{0,24}$/.test(t)) || !symbols.includes(selected) ||
    typeof label !== 'string' || !label.trim() || label.length > 200 ||
    typeof from !== 'string' || !/^\/[A-Za-z0-9]/.test(from) || from.length > 8192 || /[\\\x00-\x1f]/.test(from) ||
    !Number.isFinite(scroll) || scroll < 0 || !Number.isFinite(at)) return null;
  const {exchanges}=v as ChartList;
  const unique=[...new Set(symbols)];
  const base={market,symbols:unique,selected,label,from,scroll,at};
  if (exchanges===undefined) return base;
  if (!Array.isArray(exchanges)||exchanges.length!==symbols.length) return null;
  const venues=new Map<string,Venue|null>();
  for (const [i,t] of symbols.entries()) {
    const venue=exchanges[i];
    if (venue!==null && (market!=='IN'||(venue!=='NSE'&&venue!=='BSE'))) return null;
    if (market==='IN' && /^\d{6}$/.test(t) && venue==='NSE') return null;
    if (venues.has(t) && venues.get(t)!==venue) return null;
    venues.set(t,venue);
  }
  return {...base,exchanges:unique.map(t=>venues.get(t)??null)};
}
export function chartVenues(list?:ChartList) {
  return new Map(list?.symbols.map((t,i)=>[t,list.exchanges?.[i]??null] as const));
}
export function chartPick(m:ChartList['market'],t:string,venues:ReadonlyMap<string,Venue|null>):{m:ChartList['market'];t:string;x?:Venue} {
  const x = m==='IN' ? venues.get(t) ?? (/^\d{6}$/.test(t)?'BSE':undefined) : undefined;
  return x ? {m,t,x} : {m,t};
}
export function copyChartTicker(pick:ReturnType<typeof chartPick>) {
  return pick.m==='IN' ? (pick.x??'NSE')+':'+pick.t : pick.t;
}
export function chartListStore(limit = 100) {
  const values = new Map<string,{owner:string; value:ChartList}>();
  return {
    put(id:string, owner:string, value:ChartList) {
      if (values.size >= limit) values.delete(values.keys().next().value!);
      values.set(id, {owner,value});
    },
    read(id:string, owner:string, now:number) {
      const row = values.get(id);
      if (!row || row.owner !== owner) return null;
      if (now - row.value.at >= ttl) { values.delete(id); return null; }
      return row.value;
    },
  };
}

export async function readChartList(id:string | null):Promise<ChartList|null> {
  if (!id || !/^[a-f0-9-]{36}$/.test(id)) return null;
  try {
    const r = await fetch(endpoint + '?id=' + id, {cache:'no-store',signal:AbortSignal.timeout(10000)});
    if (!r.ok) return null;
    const value = await r.json();
    return parseChartList(value, value.at);
  } catch { return null; }
}

let pending = 0;
export async function openChartList(market:ChartList['market'], symbols:readonly string[], selected:string, label:string, destination='/command-center', exchanges?:readonly (string|undefined|null)[]) {
  const token = ++pending;
  const from = location.pathname + location.search + location.hash;
  const scroll = Math.max(0, window.scrollY);
  try {
    const target = new URL(destination,location.origin);
    if (target.origin !== location.origin) throw Error();
    const input={market,symbols:symbols.map(t=>t.trim().toUpperCase()),selected:selected.trim().toUpperCase(),label,from,scroll,
      exchanges:exchanges?.map(x=>x==null?null:x.trim().toUpperCase())};
    if (!parseChartList(input,Date.now())) {
      window.alert('This list contains unsupported or ambiguous symbols or exchanges. Check the listings and try again.');
      return;
    }
    const r = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(input),
      signal:AbortSignal.timeout(10000)});
    if (!r.ok) throw Error();
    const {id} = await r.json();
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error();
    if (token !== pending || location.pathname + location.search + location.hash !== from) return;
    target.searchParams.set('chartList',id);
    location.assign(target.href);
  } catch {
    if (token === pending && location.pathname + location.search + location.hash === from)
      window.alert('Could not open this selection. Check your session and try again. Your list is unchanged.');
  }
}
