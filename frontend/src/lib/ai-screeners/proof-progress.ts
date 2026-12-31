import { figs, ladderStage, type AsInput, type AsRow, type EvidenceLine } from './core';
import { challengeText } from '../transformational/investigation';

const next = [
  'a dated company statement', 'approved spending or a signed partnership', 'commissioning and output',
  'customer qualification', 'a commercial order', 'deliveries and first recognised sales',
  'revenue acceleration', 'margin expansion and cash conversion', 'a second customer',
  'another capacity expansion', 'utilisation and cash returns from the expansion',
];

/** Replay the text-only ladder on dated excerpts. Using today's screener figures
 * in that replay would leak later results into the earlier claim. */
export function proofProgress(row:Pick<AsRow,'m'|'t'|'n'|'evidence'|'res'>) {
  const x:AsInput={m:row.m,t:row.t,n:row.n,ind:null,r:{},rs:null,evidence:[],held:false,rejected:false};
  const empty=figs(x);
  const dated=new Map<string,EvidenceLine[]>();
  let undated=0;
  for (const e of row.evidence) {
    if (!e.date || !/^\d{4}-\d\d-\d\d(?:T|$)/.test(e.date) || !Number.isFinite(Date.parse(e.date))) {
      undated++; continue;
    }
    const day=e.date.slice(0,10);
    dated.set(day,[...(dated.get(day) ?? []),e]);
  }
  let stage=0;
  const history=[...dated.keys()].sort().map(day=>{
    const lines=dated.get(day)!;
    const issues=lines.map(e=>({e,reason:challengeText(e.line)})).filter(item=>item.reason);
    // Treat ambiguity as unresolved, independently of the current screen.
    const eligible=lines.filter(e=>!challengeText(e.line) && !/\b(?:pilot|prototype|trial|appointment|mou)\b/i.test(e.line));
    x.evidence.push(...eligible);
    const current=ladderStage(x,empty);
    const from=stage;
    stage=current.stage;
    const proof=stage>from ? current.quotes[stage] : null;
    return {day,from,stage,proof,issues};
  }).filter(step=>step.proof || step.issues.length);
  const first=history.find(step=>step.issues.length);
  const checks=row.res.TI.checks;
  const financial=['v-rev','v-mgn','v-cash'].map((id,i)=>{
    const check=checks.find(c=>c.id===id);
    return {label:['Sales','Margin','Cash'][i],observed:check && check.state!=='na'?check.why:null};
  });
  const milestone=first ? 'an updated filing resolving the flagged change' : next[row.res.TI.stage ?? 0];
  return {history,first,undated,financial,milestone};
}
