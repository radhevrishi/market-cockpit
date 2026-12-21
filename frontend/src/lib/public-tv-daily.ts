type SocketClient = new (url: string, opts: { headers: Record<string, string> }) => WebSocket;
export async function readPublicTvDaily<T>(symbols: readonly string[], count: number,
  parse: (rows: unknown) => T[], verify: (requested: string, resolved: unknown) => boolean): Promise<Map<string, T[]>> {
  if (!symbols.length) return new Map();
  const Client = WebSocket as unknown as SocketClient;
  const socket = new Client('wss://data.tradingview.com/socket.io/websocket?from=chart%2F', {
    headers: { Origin: 'https://www.tradingview.com', 'User-Agent': 'Market Cockpit' },
  });
  const result = new Map<string, T[]>();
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
        send('create_series', id, 'history', 'history', 'symbol', 'D', count);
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
        if (payload.m === 'symbol_resolved' && verify(symbol, payload.p?.[2]?.full_name)) verified.add(id);
        if (payload.m === 'timescale_update' && verified.has(id)) {
          const marks = parse(payload.p?.[1]?.history?.s);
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
