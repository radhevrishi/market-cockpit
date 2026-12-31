/** Ordered research snapshot. Keep the members and source URL off shared links. */
export type ChartList = {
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
  return {market,symbols:[...new Set(symbols)],selected,label,from,scroll,at};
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
export async function openChartList(market:ChartList['market'], symbols:readonly string[], selected:string, label:string, destination='/command-center') {
  const token = ++pending;
  const from = location.pathname + location.search + location.hash;
  const scroll = Math.max(0, window.scrollY);
  try {
    const target = new URL(destination,location.origin);
    if (target.origin !== location.origin) throw Error();
    const r = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({market,symbols:symbols.map(t=>t.trim().toUpperCase()),selected:selected.trim().toUpperCase(),label,from,scroll}),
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
