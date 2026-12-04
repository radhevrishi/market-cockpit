/** A completed file has a positive final row count. Intermediate batches
 * deliberately have rows=0 and must remain retryable after a failed upload. */
export function completedTradebookHashes(files:readonly {hash:string;rows:number}[]){
 return new Set(files.filter(f=>Number.isSafeInteger(f.rows)&&f.rows>0).map(f=>f.hash));
}
export function confirmedTradebookBatch(response:unknown,expected:number,maxAdded=expected){
 const r=response as {ok?:unknown;duplicateFile?:unknown;added?:unknown;received?:unknown;error?:unknown}|null;
 if(!r||r.ok!==true)throw Error(typeof r?.error==='string'?r.error:'Tradebook write not confirmed.');
 if(typeof r.duplicateFile!=='boolean'||typeof r.added!=='number'||!Number.isSafeInteger(r.added)||r.added<0||r.added>maxAdded||r.received!==expected||(r.duplicateFile&&r.added!==0))throw Error('Tradebook acknowledgement incomplete; retry the same file.');
 return {added:r.added,duplicateFile:r.duplicateFile};
}
