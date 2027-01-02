import type { DailyResult } from '@/lib/daily-shortlist';
import { SOURCE_WORD } from '@/lib/evidence-sources';
import styles from './DailyShortlist.module.css';

function sourceLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export default function DailyShortlist({result:r}: {result: DailyResult}) {
  const ready = r.status === 'ready';
  return <section className={styles.panel} aria-labelledby="daily-research">
    <header>
      <h2 id="daily-research">Today’s research shortlist</h2>
      <a href="#home-ideas">All ideas →</a>
    </header>
    <div role="status">
      {r.status === 'loading' ? 'Checking holdings and evidence…'
        : r.status === 'unavailable' ? 'Shortlist unavailable. Check the saved ranking and your holdings.'
        : r.status === 'stale' ? 'Waiting for a newer ranking. Older ideas are hidden.'
        : <>{r.scanned} screened · {r.eligible} qualified · {r.picks.length} shown</>}
      {r.at && <> · Snapshot {new Date(r.at).toLocaleString()}</>}
      {ready && r.partial && <span className={styles.warn}> · Partial coverage</span>}
    </div>
    {ready && !r.picks.length && <p>{r.partial ? 'No confirmed ideas in the available data.' : 'No new opportunity meets the checks today.'}</p>}
    {r.picks.map(({row,catalyst,support,sources,risk,check,calls,figures,hurdle},i) => {
      const company = '/command-center?market=' + row.market + '&symbol=' + encodeURIComponent(row.ticker);
      return <article key={row.market+':'+row.ticker}>
        <div><a href={company}><b>{i+1}. {row.ticker}</b></a> · {row.market} · {row.company}
          <div>{catalyst.date} · {sources.length} evidence types</div></div>
        <div><b>{catalyst.line.replace(/\s*\(multibagger chance .*?\)$/i,'')}</b>
          <div>{support.line}</div>
          <div>{figures}</div>
          <div className={styles.warn}>Check risk · {risk}</div>
          <div>Next · {check}</div>
          <details>
            <summary>Evidence</summary>
            {hurdle && <div>{hurdle}</div>}
            {sources.map(s=>SOURCE_WORD[s]).join(' · ')}
            {[catalyst,support].map(e=>{
              const link=sourceLink(e.url);
              return <div key={e.family}>{e.tool} · {e.date}
                {link && <> · <a href={link} target="_blank" rel="noopener noreferrer">Source ↗</a></>}
                {e.href && /^\/[a-z0-9-]+(?:\?[^\\]*)?$/i.test(e.href) && <> · <a href={e.href}>Open tab</a></>}
              </div>;
            })}
            {row.warnings?.slice(1).map((w,j)=><div key={j}>{w}</div>)}
            {!!calls?.length && <div>Also in call streams · {calls.join(', ')}</div>}
          </details>
        </div>
      </article>;
    })}
    <details>
      <summary>Why these ideas</summary>
      <p>Up to three unowned companies from the saved <a href="/ideas">Intelligence ranking</a>. A strong result, verified raise or material business event since the start of the last three completed sessions needs separate support from prices, buyers or industry. Vetoes, extended prices, flagged promoter pledges and danger-level financial checks stay out. Missing pledge data does not establish zero pledge.</p>
      <p>We rank catalyst and supporting evidence points, favour recent changes and more independent evidence, and penalise warnings, weak financial checks, negative free cash flow, P/E over 60× and missing P/E or cash margins. Ties use the original ranking score. Check valuation, governance and cash flow separately.</p>
      {!!r.missingTech && <p>Skipped {r.missingTech} without sufficient price data.</p>}
      {!!r.gaps?.length && <p>Coverage gaps · {r.gaps.join(', ')}</p>}
    </details>
  </section>;
}
