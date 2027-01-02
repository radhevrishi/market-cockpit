// Only the authenticated bulk quote endpoint opts into conditional reads.
// Keep validators with their exact URL and response, in memory. An ETag is
// not an alternative to making the request. Failures still reach the caller.
export const quoteValidationHeader='x-mc-quote-validation';

export function quoteHeaders(url:string,tag?:string,force=false):Record<string,string>|undefined{
  if(force||!url.startsWith('/api/market/quotes?'))return;
  const query=new URLSearchParams(url.slice(url.indexOf('?')+1));
  if(query.has('refresh')||query.has('nocache'))return;
  return {[quoteValidationHeader]:'1',...(tag?{'If-None-Match':tag}:{})};
}

export function unchangedQuotes(r:Response,headers?:Record<string,string>):boolean{
  const tag=headers?.['If-None-Match'];
  return r.status===304&&!!tag&&r.headers.get('etag')===tag;
}
