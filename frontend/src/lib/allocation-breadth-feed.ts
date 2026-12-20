import { ALLOCATION_INDICATORS, type AllocationIndicator, type AllocationReading } from './allocation-signals';

const ENDPOINT = 'wss://data.tradingview.com/socket.io/websocket?from=chart%2F';
const ORIGIN = 'https://www.tradingview.com';

// Node's WebSocket supports headers. The DOM constructor type also covers
// browsers, where the origin is set by the browser.
const Client = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket;

export function tradingViewBreadthBars(rows: unknown): AllocationReading[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (!Array.isArray(row?.v)) return [];
    const [ts, , high, low, close] = row.v;
    if (![ts, high, low, close].every(n => typeof n === 'number' && Number.isFinite(n)) || ts <= 0
      || low < 0 || high > 100 || low > close || close > high) return [];
    return [{ at: ts * 1000, value: close, high, low }];
  });
}

export function readAllocationBreadth(limit: number): Promise<Partial<Record<AllocationIndicator, AllocationReading[]>>> {
  const socket = new Client(ENDPOINT, { headers: { Origin: ORIGIN, 'User-Agent': 'Market Cockpit' } });
  const bars = Math.max(1, Math.min(750, Math.trunc(limit)));
  return new Promise((resolve, reject) => {
    const sessions = new Map<string, AllocationIndicator>();
    const verified = new Set<string>();
    const result: Partial<Record<AllocationIndicator, AllocationReading[]>> = {};
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (socket.readyState <= WebSocket.OPEN) socket.close();
      if (Object.keys(result).length) resolve(result);
      else reject(new Error('TradingView breadth history did not answer'));
    };
    const timer = setTimeout(finish, 12_000);
    const sendFrame = (body: string) => socket.send(`~m~${body.length}~m~${body}`);
    const send = (method: string, ...args: unknown[]) => sendFrame(JSON.stringify({ m: method, p: args }));
    socket.addEventListener('open', () => {
      send('set_auth_token', 'unauthorized_user_token');
      for (const indicator of ALLOCATION_INDICATORS) {
        const id = `cs_mcbreadth${indicator.toLowerCase()}`;
        sessions.set(id, indicator);
        send('chart_create_session', id, '');
        send('resolve_symbol', id, 'symbol', '=' + JSON.stringify({ symbol: `INDEX:${indicator}`, session: 'regular' }));
        send('create_series', id, 'breadth', 'breadth', 'symbol', 'D', bars);
      }
    });
    socket.addEventListener('message', ({ data }) => {
      if (done || typeof data !== 'string' || data.length > 1_000_000) return;
      for (const frame of data.split(/~m~\d+~m~/).filter(Boolean)) {
        if (frame.startsWith('~h~')) { sendFrame(frame); continue; }
        let payload;
        try { payload = JSON.parse(frame); } catch { continue; }
        const id = payload.p?.[0];
        const indicator = sessions.get(id);
        if (!indicator) continue;
        if (payload.m === 'symbol_resolved' && payload.p?.[2]?.full_name === `INDEX:${indicator}`) verified.add(id);
        if (payload.m === 'timescale_update' && verified.has(id)) {
          const parsed = tradingViewBreadthBars(payload.p?.[1]?.breadth?.s);
          if (parsed.length) result[indicator] = parsed;
        }
      }
      if (Object.keys(result).length === ALLOCATION_INDICATORS.length) finish();
    });
    socket.addEventListener('error', finish);
    socket.addEventListener('close', finish);
  });
}
