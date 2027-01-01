import { evidenceLabels, reviewReasons, type boardCoverage, type Evidence, type GbFilter } from '@/lib/guidance-board/view';
import styles from './GuBoard.module.css';

export function GuidanceCoverage({ coverage, filter, active }: {
  coverage: ReturnType<typeof boardCoverage>;
  filter: (patch: Partial<GbFilter>) => void;
  active: GbFilter;
}) {
  const { counts: n, evidence, raises, paired, companies } = coverage;
  const inspect = (e: Evidence, kind: GbFilter['kind']) => {
    const label = evidenceLabels[e] + ' · ' + evidence[e];
    return evidence[e] ? <button type="button" className={styles.toggle} key={e}
      aria-pressed={active.evidence === e}
      onClick={() => filter({ kind, evidence: active.evidence === e ? undefined : e })}>{label}</button>
      : <span className={styles.muted} key={e}>{label}</span>;
  };
  return <div className={styles.coverage}>
    <details>
      <summary>
        <strong>{n.ALL} {n.ALL === 1 ? 'record' : 'records'} · {companies} {companies === 1 ? 'company' : 'companies'}</strong>
        {' · '}{raises} {raises === 1 ? 'upgrade' : 'upgrades'} · {n.RAISE} active · {n.RAISE - evidence.unscored} scored
        {' · '}<span>How these counts work</span>
      </summary>
      <div className={styles.breakdown}>
        <div>A company can appear more than once. Earlier and current figures appear together in {paired} records. A revision requires the same target, period and basis.</div>
        <div>First targets lack comparable prior guidance. A repeated target leaves the outlook unchanged.</div>
        <div className={styles.quick}>{inspect('first','REST')}{inspect('repeated','REST')}{inspect('cut','CUT')}{inspect('mixed','CUT')}</div>
        {n.CONTEXT>0&&<div><button type="button" className={styles.link} onClick={()=>filter({kind:'CONTEXT'})}>Reviewed context · {n.CONTEXT}</button> · Includes floors, strategic targets and mismatched measures. Open a company for the source and decision. Excluded from upgrade rankings and price studies.</div>}
        <div><strong>Needs review · {n.CHECK}</strong> · One primary check per record. These comparisons receive no upgrade score. Select a reason to see the companies.</div>
        <div className={styles.quick}>{reviewReasons.filter(e => evidence[e]).map(e => inspect(e,'CHECK'))}</div>
        <div>Replaced or expired upgrades leave the active list. Active upgrades need at least 50 points of evidence for a score.</div>
        <div className={styles.quick}>{inspect('superseded','PAST')}{inspect('expired','PAST')}{inspect('unscored','RAISE')}</div>
        <div><strong>Source coverage</strong> · {n.ALL - evidence.unlinked} of {n.ALL} have a document link. A link alone cannot confirm a revision. Price checks exclude first targets. Records may have more than one gap.</div>
        <div className={styles.quick}>{inspect('unlinked','ALL')}{inspect('secondary','ALL')}{inspect('price','ALL')}{inspect('partial','ALL')}</div>
        {evidence.partial>0&&<div>A pre-event comparison needs 21 earlier closes and matching index data. A missing comparison alone does not block the upgrade score.</div>}
      </div>
    </details>
    {(active.screens.length > 0 || active.min > 0 || active.size > 0) && <div>
      {active.min || active.screens.length ? 'Upgrade filters hide other guidance.' : 'The revision filter excludes rates and missing comparisons.'}
      {' '}<button className={styles.link} type="button" onClick={()=>filter({screens:[],min:0,size:0})}>Include other guidance types</button>
    </div>}
    {active.evidence && <button className={styles.link} type="button" onClick={() => filter({evidence:undefined})}>
      {evidenceLabels[active.evidence]} · Clear check
    </button>}
  </div>;
}
