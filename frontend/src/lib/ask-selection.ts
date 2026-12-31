/** The document index caps each ranked response. Restrict its SQL candidate set first. */
export async function scopedSearch<T>(symbols:string[], search:(tickers:string[])=>Promise<{ok:boolean;results:T[]}>, signal:AbortSignal){
  const batches:T[][]=[];
  let next=0,ok=true;
  async function worker(){
    while(next<symbols.length){
      signal.throwIfAborted();
      const start=next;
      next+=100;
      const response=await search(symbols.slice(start,start+100)).catch(()=>null);
      if(!response?.ok)ok=false;
      batches[start/100]=response?.ok?response.results:[];
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return {ok,results:batches.flat()};
}
export function validReferences(text:string,sources:{id:string;excerpt:string}[]){
  const byId=new Map(sources.map(s=>[s.id,s.excerpt]));
  for(const match of text.matchAll(/\[(D\d+)\]/gi))if(!byId.has(match[1]))return false;
  for(const line of text.split('\n')){
    const cited=Array.from(line.matchAll(/\[(D\d+)\]/g),m=>byId.get(m[1]));
    for(const quote of line.matchAll(/["“]([^"”]+)["”]/g)){
      if(!cited.some(excerpt=>excerpt?.includes(quote[1])))return false;
    }
  }
  return true;
}
export function selectionAnswer(question:string,symbols:string[],reasons?:Record<string,number>){
  const q=question.trim().replace(/[?.!]$/,'').toLowerCase().replace(/ without a model call$/,'');
  const names=[...new Set(symbols)];
  if(/^(how many( companies| stocks| names| symbols| rows)?( are)?( in (this|my|the|our) (list|selection|screen))?|count( rows| symbols| companies)?)$/.test(q))return names.length+' distinct symbols';
  if(/^(list|show) (all )?(tickers|symbols)$/.test(q))return names.join(', ');
  const m=/^is ([a-z0-9.&_-]+) in (?:this|the|my) (?:list|selection|screen)$/.exec(q);
  if(m)return m[1].toUpperCase()+(names.includes(m[1].toUpperCase())?' is included':' is absent from this selection');
  if(reasons&&/^why (are .* (shown|listed)|.*excluded|.*hidden)/.test(q)){
    return names.length+' visible. Excluded by filter · '+(Object.entries(reasons).map(([k,v])=>k+' '+v).join(', ')||'none');
  }
  return '';
}

export type ScreenFacts={
  research?:Array<{t:string;summary:string;next?:string;patterns?:string[];coverage?:number;ready?:boolean;risks?:string[]}>;
  qualified:number; graded:number; cuts:string[]; incomplete:boolean;
  values:Array<{t:string;pts:number;pg?:number;sg?:number;sx?:number;om?:number;cash?:number}>;
};
export function screenAnswer(question:string,symbols:string[],facts:ScreenFacts,reasons?:Record<string,number>,holdings?:string[]|null){
  const q=question.trim().toLowerCase().replace(/[?.!]$/,'');
  const scope=new Set(symbols);
  const cuts=facts.cuts.filter(t=>scope.has(t));
  const warnings=facts.incomplete?' · Partial or cached snapshot':'';
  if(facts.research){
    const visible=facts.research.filter(row=>scope.has(row.t));
    const ticker=/^(?:why|explain|what should i check (?:for|at)) ([a-z0-9.&_-]+)$/.exec(q)?.[1]?.toUpperCase();
    const found=visible.find(row=>row.t===ticker);
    if(found)return found.t+' · '+found.summary+(found.next?' · '+found.next:'')+warnings;
    if(/^(which|what) (?:names|companies|stocks) (?:have|show) (?:transformation )?patterns$/.test(q)&&visible.some(row=>row.patterns)){
      return 'Disclosure matches · '+(visible.filter(row=>row.patterns?.length).map(row=>row.t+' '+row.patterns!.join(', ')).join(' · ')||'none in available text')+warnings;
    }
    if(/^(what|which (?:names|companies|stocks)) should i (?:check|research|review) first$/.test(q)&&visible.some(row=>row.ready!=null)){
      const leads=visible.filter(row=>row.ready);
      return leads.length+' of '+visible.length+' meet the review rules · '+(leads.slice(0,5).map(row=>row.t+' '+row.summary).join(' · ')||'no qualifying names')+warnings;
    }
    if(/^which (?:calls|companies) (?:are|have) (?:fully scored|full coverage)$/.test(q)&&visible.some(row=>row.coverage!=null)){
      return 'All 100 points assessed · '+(visible.filter(row=>row.coverage===100).map(row=>row.t).join(', ')||'none')+warnings;
    }
  }
  if(reasons&&/^why (are .* (shown|listed)|.*excluded|.*hidden)/.test(q)){
    return facts.qualified+'/'+facts.graded+' top grades before list filters. '+selectionAnswer(question,symbols,reasons)+warnings;
  }
  if(/^(of those,? )?which (do i own|companies do i own|are held|cut guidance)/.test(q)){
    const held=holdings?.filter(t=>scope.has(t));
    const own=/own|held/.test(q);
    const guidance=/cut guidance/.test(q);
    if(!guidance&&!own)return '';
    return [
      own?'Held · '+(held?[...new Set(held)].join(', ')||'none matched':'book unavailable'):null,
      guidance?'Guidance cuts flagged in results · '+(cuts.join(', ')||'none flagged, coverage may be incomplete'):null,
    ].filter(Boolean).join('. ')+warnings;
  }
  const metrics={points:'pts','sales growth':'sg','profit growth':'pg','operating margin':'om','relative performance':'sx','cash conversion':'cash'} as const;
  const sort=/^(?:sort|rank)(?: (?:these|companies|stocks|the list))? by (points|sales growth|profit growth|operating margin|relative performance|cash conversion)( descending| ascending)?$/.exec(q);
  if(!sort)return '';
  const key=metrics[sort[1] as keyof typeof metrics];
  const unit=key==='cash'?'×':key==='pts'?'':key==='sx'?' pp':'%';
  const rows=facts.values.filter(r=>scope.has(r.t)&&Number.isFinite(r[key]));
  rows.sort((a,b)=>(a[key]!-b[key]!)*(sort[2]===' ascending'?1:-1)||a.t.localeCompare(b.t));
  return sort[1]+' · '+rows.length+'/'+scope.size+' covered · '+rows.map(r=>r.t+' '+r[key]+unit).join(', ')+warnings;
}
