import { outOfUniverse, type AsRow, type Mkt } from './core';

/** Resolve against the complete snapshot before any shortlisting. Refuse ambiguous series. */
export function proofUniverse(m:Mkt, symbols:readonly string[], rows:readonly {t:string;mc?:number|null}[]) {
  const requested=new Set(symbols), matches=new Map<string,typeof rows[number][]>();
  for (const row of rows) {
    const t=String(row.t || '').toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/,'').replace(/\.(NS|BO)$/,'').trim();
    if (requested.has(t)) matches.set(t,[...(matches.get(t) ?? []),row]);
  }
  const included=new Set<string>(), excluded:Record<string,string[]>={};
  for (const t of requested) {
    const options=matches.get(t);
    const reason=!options ? 'missing from snapshot' : options.length>1 ? 'ambiguous listing' : outOfUniverse(m,options[0]);
    if (reason) (excluded[reason] ??= []).push(t);
    else included.add(t);
  }
  return {included,excluded};
}

/** Compare companies with observed opposite cash tests. No imputed passes or failures. */
export function contrast(rows:readonly AsRow[]) {
  const eligible=rows.filter(r=>(r.res.TI.stage ?? 0)>=3).sort((a,b)=>b.res.TI.score-a.res.TI.score || a.t.localeCompare(b.t));
  const cash=(r:AsRow)=>r.res.TI.checks.find(c=>c.id==='v-cash');
  const lead=eligible.find(r=>cash(r)?.state==='pass');
  const counter=eligible.find(r=>cash(r)?.state==='fail' && r.t!==lead?.t);
  return lead && counter ? {lead,counter,positive:cash(lead)!.why,negative:cash(counter)!.why} : null;
}

type ProofLine = AsRow['evidence'][number] & {url?:string};
type IndexedDoc = Pick<import('../guidance-docs-types').GuidanceDocIndexRow,'market'|'ticker'|'filedAt'|'url'|'docId'>;

/** Rejoin retained call sentences to the current document index. No URL by similarity. */
export function indexedPassages(m:Mkt, names:ReadonlySet<string>, documents:readonly IndexedDoc[],
  retained:Record<string,[string,string][]>, by:Record<string,ProofLine[]>) {
  const sources=new Map<string,Set<string>>();
  const key=(t:string,date:string,line:string)=>JSON.stringify([t,date,line]);
  for(const d of documents){
    const t=d.ticker?.toUpperCase();
    if(d.market!==m || !t || !names.has(t) || !/^https?:\/\//i.test(d.url)) continue;
    for(const [date,text] of retained[d.docId] ?? []) {
      if(date!==d.filedAt.slice(0,10)) continue;
      const k=key(t,date,text.replace(/\s+/g,' ').trim().slice(0,300));
      const urls=sources.get(k) ?? new Set<string>();
      urls.add(d.url);
      sources.set(k,urls);
    }
  }
  let withheld=0;
  const lines:Record<string,ProofLine[]>={};
  for (const t of names) {
    lines[t]=(by[t] || []).flatMap(e=>{
      if(e.tool!=='Concall / presentation' || !e.date) return [e];
      const links=sources.get(key(t,e.date,e.line));
      if(!links?.size){withheld++;return [];}
      return links.size===1 ? [{...e,url:[...links][0]}] : [e];
    });
  }
  return {lines,withheld};
}
