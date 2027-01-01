import type { TradebookAnalytics } from '@/lib/tradebook/server';
import { annualResult } from '@/lib/tradebook/annual-returns';
import { C, inr, pct } from './tb-ui';

function extremes(rows: readonly { symbol: string; value: number | null }[]) {
  let up = '',
    down = '',
    gain = 0,
    loss = 0;
  for (const { symbol, value } of rows) {
    if (value == null || !Number.isFinite(value)) continue;
    if (value > gain) {
      up = symbol;
      gain = value;
    }
    if (value < loss) {
      down = symbol;
      loss = value;
    }
  }
  return [up && 'Largest gain · ' + up + ' ' + inr(gain), down && 'Largest loss · ' + down + ' ' + inr(loss)]
    .filter(Boolean)
    .join('   ·   ');
}

export function TradebookRead({ data, sub }: { data: TradebookAnalytics; sub: string }) {
  const row = [...data.byFy].sort((a, b) => b.to.localeCompare(a.to))[0];
  const annual = row ? annualResult(row, true) : null;
  let label = '',
    detail = '';
  switch (sub) {
    case 'performance':
      if (!annual || !row) return null;
      label =
        annual.label +
        (annual.partial ? ' · ' + annual.partial + ' through ' + row.to : '') +
        ' · Simple return ' +
        pct(annual.simple) +
        ' · Gain ' +
        inr(row.estimated ? null : row.gain);
      detail =
        annual.difference != null
          ? 'Nifty Smallcap 100 with matching cash flows · ' +
            pct(annual.benchmark) +
            ' · Gap ' +
            (annual.difference > 0 ? '+' : '') +
            (100 * annual.difference).toFixed(1) +
            ' pp' +
            (row.bench?.borrowed ? ' · Simulated borrowing required' : '')
          : 'Cash flow comparison unavailable';
      if (annual.indexReturn != null)
        detail += ' · Nifty Smallcap 100 price return ' + pct(annual.indexReturn);
      break;
    case 'pnl':
      label = 'Realised · all years before charges and tax';
      detail = extremes(data.bySymbol.map((r) => ({ symbol: r.symbol, value: r.realized })));
      break;
    case 'holdings':
      label = 'Unrealised · ' + data.summary.pricedCount + '/' + data.holdings.length + ' priced';
      detail = extremes(data.holdings.map((r) => ({ symbol: r.symbol, value: r.pnl })));
      break;
    case 'stocks':
      label = 'Total contribution · includes estimated dividends';
      detail =
        data.summary.pricedCount !== data.holdings.length
          ? 'Some prices missing. Contribution ranking withheld.'
          : extremes((data.stocks ?? []).map((r) => ({ symbol: r.symbol, value: r.total })));
      break;
    case 'dividends': {
      const byName = new Map<string, number>();
      for (const p of data.dividends.items) byName.set(p.symbol, (byName.get(p.symbol) ?? 0) + p.amount);
      const top = [...byName.entries()].sort((a, b) => b[1] - a[1])[0];
      label = 'Estimated dividends · ' + inr(data.summary.dividends);
      detail = top
        ? 'Largest contributor · ' + top[0] + ' ' + inr(top[1]) + ' across ' + byName.size + ' payers'
        : 'No dividend records';
      break;
    }
    case 'files':
      label = data.files.length + ' files · ' + data.tradeCount.toLocaleString('en-IN') + ' executions';
      detail = data.unmatched.count
        ? data.unmatched.count + ' unmatched · ' + data.unmatched.symbols.slice(0, 4).join(', ')
        : 'No unmatched sales recorded';
      break;
    case 'portfolio':
      label = 'Current portfolio holdings';
      detail =
        'Weights and risk here follow your saved positions. Uploaded trades supply the historical returns.';
      break;
  }
  if (!label) return null;
  return (
    <section
      aria-label="Tradebook highlights"
      style={{
        fontSize: 13,
        lineHeight: 1.55,
        padding: '8px 12px',
        marginBottom: 12,
        borderLeft: '3px solid ' + C.blue,
        color: C.mute,
      }}
    >
      <b style={{ color: 'var(--mc-text-1)' }}>{label}</b>
      {detail && <div>{detail}</div>}
    </section>
  );
}
