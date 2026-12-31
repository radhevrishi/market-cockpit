/** Retry transient reads only. A long provider cooldown must never trigger an early retry. */
export async function reviewGet(url:string,signal:AbortSignal,cache:RequestCache='default',options?:{timeoutMs:number}){
 for(let i=0;;i++){
   signal.throwIfAborted();
   let delay=500*2**i;
   try{
     const r=await fetch(url,{cache,signal:AbortSignal.any([signal,AbortSignal.timeout(options?.timeoutMs??30000)]),headers:{Accept:'application/json'}});
     if(i>=2 || ![408,429,500,502,503,504].includes(r.status))return r;
     const wait=r.headers.get('retry-after');
     if(wait){
       const ms=/^\d+$/.test(wait)?Number(wait)*1000:Date.parse(wait)-Date.now();
       if(ms>10000)return r;
       if(Number.isFinite(ms))delay=Math.max(ms,delay);
     }
     await r.body?.cancel().catch(()=>null);
   }catch(e){if(i>=2||signal.aborted||options&&e instanceof Error&&e.name==="TimeoutError")throw e}
   await new Promise<void>((resolve,reject)=>{
     const abort=()=>{clearTimeout(timer);reject(signal.reason)};
     const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},delay);
     if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
   });
 }
}
