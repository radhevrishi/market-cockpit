import {
  blocks,
  emaStatus,
  numberOf,
  sourceName,
  type Fact,
} from '@/lib/ask-report';
import css from './AskPortal.module.css';
type Report = {
  market: string;
  answer: string;
  facts: Fact[];
  screenNames?: string[][];
  sources: { id: string; url: string }[];
};
function fmt(v: unknown, unit = '', digits = 1) {
  return numberOf(v)
    ? v.toLocaleString('en-US', { maximumFractionDigits: digits }) + unit
    : '—';
}
function move(v: unknown) {
  return numberOf(v) ? (v > 0 ? '+' : '') + fmt(v, '%', 2) : '—';
}
function Trend({
  price,
  level,
  days,
}: {
  price: unknown;
  level: unknown;
  days: number;
}) {
  const value = emaStatus(price, level);
  return (
    <div data-side={value?.side}>
      <span>
        EMA {days}{' '}
        <small>{numberOf(level) && level > 0 ? fmt(level, '', 2) : '—'}</small>
      </span>
      <b>{value ? value.side + ' ' + move(value.gap) : 'Unavailable'}</b>
    </div>
  );
}
function Metrics({
  f,
  market,
  names,
  close,
}: {
  f: Fact;
  market: string;
  names?: string[];
  close: () => void;
}) {
  const unit = market === 'IN' ? ' Cr' : ' M',
    currency = market === 'IN' ? '₹' : '$';
  const metrics = [
    ['Buy score', fmt(f.buy)],
    ['RS', fmt(f.RS)],
    ['VCP', fmt(f.VCPscore)],
    ['Volume', fmt(f.volume)],
    ['Business', fmt(f.business)],
    ['Forensic', fmt(f.fsc)],
    ['CFO/PAT', fmt(f.cpY, '×', 2)],
    ['Cash · 3Y', fmt(f.cp3, '×', 2)],
    ['Sales YoY', move(f.revQYoY)],
    ['EPS YoY', move(f.epsQYoY)],
    ['OPM TTM', fmt(f.opmTTM, '%')],
    ['ROCE', fmt(f.roceTTM ?? f.roceFY, '%')],
    ['P/E', fmt(f.pe, '×')],
    ['Debt/Equity', fmt(f.de, '×', 2)],
    ['Mkt cap', fmt(f.mc, unit)],
    ['Avg value', fmt(f.avgValue, unit)],
    ['1 week', move(f.perf1W)],
    ['1 month', move(f.perf1M)],
    ['3 months', move(f.perf3M)],
    ['Industry #', fmt(f.industryRank)],
  ];
  return (
    <>
      <div className={css.quote}>
        <a
          href={
            '/command-center?market=' +
            market +
            '&symbol=' +
            encodeURIComponent(f.t)
          }
          onClick={close}
        >
          {f.t}
        </a>
        <b>
          {numberOf(f.px) ? currency + fmt(f.px, '', 2) : '—'}{' '}
          <span
            data-side={
              numberOf(f.chg)
                ? f.chg > 0
                  ? 'Above'
                  : f.chg < 0
                    ? 'Below'
                    : ''
                : ''
            }
          >
            {move(f.chg)}
          </span>
        </b>
      </div>
      <small>
        {f.n} {f.ind ? ' · ' + f.ind : ''}
      </small>
      <div className={css.trends}>
        <Trend price={f.px} level={f.ema50} days={50} />
        <Trend price={f.px} level={f.ema200} days={200} />
      </div>
      <dl className={css.figures}>
        {metrics.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {names?.length ? (
        <details>
          <summary>
            {names.length}{' '}
            {names.length === 1 ? 'screen match' : 'screen matches'} ·{' '}
            {names.slice(0, 2).join(' · ')}
            {names.length > 2 ? '…' : ''}
          </summary>
          {names.join(' • ')}
        </details>
      ) : null}
    </>
  );
}
function prose(line: string, report: Report) {
  return line
    .split(
      /(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\[D\d+(?:,\s*D\d+)*\]|https?:\/\/[^\s)]+)/gi,
    )
    .map((part, i) => {
      if (i % 2 === 0) return part;
      if (/^\[D\d+/i.test(part))
        return part.match(/D\d+/gi)?.map((id) => {
          const doc = report.sources.find((d) => d.id === id);
          return doc && sourceName(doc.url) ? (
            <a
              key={i + id}
              className={css.cite}
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {id}
            </a>
          ) : (
            <small key={i + id}> {id} </small>
          );
        });
      const url = part.startsWith('[')
        ? part.slice(part.indexOf('](') + 2, -1)
        : part;
      return sourceName(url) ? (
        <a
          key={i}
          href={url}
          className={css.cite}
          target="_blank"
          rel="noopener noreferrer"
        >
          {sourceName(url)} ↗
        </a>
      ) : null;
    });
}
export default function ResearchAnswer({
  report,
  close,
}: {
  report: Report;
  close: () => void;
}) {
  const sections = blocks(report.answer, report.facts);
  const chart = (t: string) => {
    const i = report.facts.findIndex((f) => f.t === t);
    return (
      <Metrics
        key={t}
        close={close}
        f={report.facts[i]}
        market={report.market}
        names={report.screenNames?.[i]}
      />
    );
  };
  const remaining = report.facts.filter(
    (f) => !sections.some((s) => s.ticker === f.t),
  );
  const mentioned = remaining.filter(
    (f) => report.answer.includes('[' + f.t + ']') || report.facts.length === 1,
  );
  return (
    <>
      {sections.map(({ ticker, lines }, index) => (
        <section key={index} className={ticker ? css.company : css.intro}>
          {ticker && chart(ticker)}
          {lines.map((l, i) => {
            const parts = l.match(
              /^(Evidence|Watch|Risk|Next check|Coverage limits|Coverage|Catalysts?):\s*(.*)$/i,
            );
            return l ? (
              <p key={i}>
                {parts ? (
                  <>
                    <strong>{parts[1]}</strong> {prose(parts[2], report)}
                  </>
                ) : (
                  prose(l, report)
                )}
              </p>
            ) : null;
          })}
        </section>
      ))}
      {mentioned.length > 0 && (
        <>
          <h4>Also mentioned</h4>
          {mentioned.map((f) => (
            <section className={css.company} key={f.t}>
              {chart(f.t)}
            </section>
          ))}
        </>
      )}
      <small>
        Price vs daily EMA · Market cap and 20-day average traded value in{' '}
        {report.market === 'IN' ? '₹ crore' : '$ million'} · Sales and EPS are
        quarterly · — unavailable
      </small>
    </>
  );
}
