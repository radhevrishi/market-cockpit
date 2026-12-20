const DAY = 86_400_000;
const INDEX = 'NSE:CNXSMALLCAP';
export const SMALLCAP_INDEX_SYMBOL = INDEX;
export interface CloseMark { t: number; c: number }

export function providerCloses(rows: unknown): CloseMark[] {
  if (!Array.isArray(rows)) return [];
  const closes = new Map<number, CloseMark>();
  for (const row of rows) {
    if (!Array.isArray(row?.v)) continue;
    const [ts, , , , close] = row.v;
    if (!Number.isFinite(ts) || ts <= 0 || ts >= 1e11 || !Number.isFinite(close) || close <= 0) continue;
    const t = Math.floor((ts * 1000 + 330 * 60_000) / DAY) * DAY;
    closes.set(t, { t, c: close });
  }
  return [...closes.values()].sort((a, b) => a.t - b.t);
}

export function verifiedProviderSymbol(requested: string, resolved: unknown) {
  return typeof resolved === 'string' && resolved.replace(/^(NSE|BSE)_DLY:/, '$1:') === requested;
}

/** Combine price histories only after checking that overlapping days use the same share scale.
 * Prefer the established series on dates where both providers have a close. */
export function fillMissingCloses(primary: readonly CloseMark[], donor: readonly CloseMark[], tolerance = .025): CloseMark[] {
  if (!primary.length) return [...donor];
  const known = new Map(primary.map(x => [x.t, x]));
  const common = donor.filter(x => known.has(x.t));
  if (common.length < Math.min(5, primary.length) ||
      common.some(x => Math.abs(x.c / known.get(x.t)!.c - 1) > tolerance)) return [...primary];
  for (const x of donor) if (!known.has(x.t)) known.set(x.t, x);
  return [...known.values()].sort((a, b) => a.t - b.t);
}

type SocketClient = new (url: string, opts: { headers: Record<string, string> }) => WebSocket;
export async function recoverProviderCloses(symbols: readonly string[]): Promise<Map<string, CloseMark[]>> {
  if (!symbols.length) return new Map();
  const Client = WebSocket as unknown as SocketClient;
  const socket = new Client('wss://data.tradingview.com/socket.io/websocket?from=chart%2F', {
    headers: { Origin: 'https://www.tradingview.com', 'User-Agent': 'Market Cockpit' },
  });
  const result = new Map<string, CloseMark[]>();
  return new Promise(resolve => {
    const sessions = new Map(symbols.map((s, i) => [`cs_mcprice${i}`, s]));
    const verified = new Set<string>();
    const settled = new Set<string>();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (socket.readyState <= WebSocket.OPEN) socket.close();
      resolve(result);
    };
    const timer = setTimeout(finish, 14_000);
    const frame = (s: string) => socket.send(`~m~${s.length}~m~${s}`);
    const send = (m: string, ...p: unknown[]) => frame(JSON.stringify({ m, p }));
    socket.addEventListener('open', () => {
      send('set_auth_token', 'unauthorized_user_token');
      for (const [id, symbol] of sessions) {
        send('chart_create_session', id, '');
        send('resolve_symbol', id, 'symbol', '=' + JSON.stringify({ symbol, session: 'regular', adjustment: 'splits' }));
        send('create_series', id, 'history', 'history', 'symbol', 'D', 1800);
      }
    });
    socket.addEventListener('message', ({ data }) => {
      if (done || typeof data !== 'string' || data.length > 3_000_000) return;
      for (const line of data.split(/~m~\d+~m~/).filter(Boolean)) {
        if (line.startsWith('~h~')) { frame(line); continue; }
        let payload;
        try { payload = JSON.parse(line); } catch { continue; }
        const id = payload.p?.[0], symbol = sessions.get(id);
        if (!symbol) continue;
        if (payload.m === 'symbol_resolved' && verifiedProviderSymbol(symbol, payload.p?.[2]?.full_name)) verified.add(id);
        if (payload.m === 'timescale_update' && verified.has(id)) {
          const marks = providerCloses(payload.p?.[1]?.history?.s);
          if (marks.length) result.set(symbol, marks);
        }
        if (payload.m === 'series_completed' || payload.m === 'series_error' || payload.m === 'symbol_error') settled.add(id);
      }
      if (settled.size === sessions.size) finish();
    });
    socket.addEventListener('close', finish);
    socket.addEventListener('error', finish);
  });
}
