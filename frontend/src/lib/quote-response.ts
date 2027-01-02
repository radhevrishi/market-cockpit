import {etagOfText,matchesIfNoneMatch,notModified} from './server-memo';
import {quoteValidationHeader} from './quote-validation';

// Called only after authentication, SWR and field selection. The complete
// projected JSON includes time, stale flags, source and all rows.
export function quoteResponse(request:Request,payload:unknown,headers:Record<string,string>,force:boolean):Response{
  if(force||request.headers.get(quoteValidationHeader)!=='1')return Response.json(payload,{headers});
  const body=JSON.stringify(payload);
  const tag=etagOfText(body);
  const meta={...headers,'Cache-Control':'private, no-store',ETag:tag};
  if(matchesIfNoneMatch(request,tag))return notModified(tag,meta);
  return new Response(body,{headers:{...meta,'Content-Type':'application/json'}});
}
