// Run locally with Node 22 + installed frontend dependencies. Never put tokens in CLI arguments.
import {writeFile} from 'node:fs/promises';
import {fetchKiteSnapshot} from '../src/lib/zerodha-holdings.ts';
const path=process.argv[2];
if(!path||process.argv.length!==3||!path.toLowerCase().endsWith('.csv')){
 console.error('Usage: node --import tsx scripts/zerodha-snapshot.mjs <new-local-file.csv>');
 process.exitCode=1;
}else{
 try{
  const csv=await fetchKiteSnapshot({apiKey:process.env.KITE_API_KEY||'',accessToken:process.env.KITE_ACCESS_TOKEN||'',expectedUserId:process.env.KITE_EXPECTED_USER_ID||''});
  await writeFile(path,csv,{encoding:'utf8',mode:0o600,flag:'wx'});
  console.log('Read-only snapshot created. Open Portfolio → Broker snapshot, choose the correct account alias, preview and confirm manually.');
 }catch{
  // Never emit provider response bodies, account identifiers, tokens or holding contents.
  console.error('Snapshot not created. Check local Kite session, account, settled holdings and new output filename. Existing portfolio unchanged.');
  process.exitCode=1;
 }
}
