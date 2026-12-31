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
  const q=question.trim().replace(/[?.!]$/,'').toLowerCase();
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
