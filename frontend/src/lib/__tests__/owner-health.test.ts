import test from 'node:test';
import assert from 'node:assert/strict';
import { attention, type Snapshot, type Switches } from '../owner-health';
import { GET as main } from '../../app/api/v1/system-health/route';
import { GET as alias } from '../../app/api/system/health/route';

const at='2027-01-01T22:00:00Z';
const ops:Switches={controls:{ai:false,jobs:false,external:false,readOnly:false,revision:0,at:null},history:[]};
const data:Snapshot={
  generated_at:at,overall_status:'healthy',db:{size:1,connections:2,rollbacks:0,deadlocks:0,reset:at,sessions:1,ms:1,baseline:null},
  scheduler:true,jobs:[{name:'desk',last:at,ok:true,off:false,paused:false,running:false,next:at}],
  scans:['IN','US'].map(market=>({market,builtAt:at})),watch:{ran_at:at,fails:0,warns:0,healed:0,checks:[]},
  mail:[],budget:{day:'2027-01-01',month:'2027-01',state:'ok',metrics:[]},
  billing:{from:'',to:'',observed:'',usage:1,bill:5,forecast:7,hardCap:true,softCap:true,aiSpend:null,aiMonth:null},
  backup:{volume:'',scheduled:true,exported:null},deployment:{current:null,previous:null,uptime:1,rss:10},traffic:null,
};
test('both health paths require a site session, even with an internal-looking request and a fresh flag',async()=>{
  for(const handler of [main,alias]){
    const response=await handler(new Request('https://example.test/api/system/health?fresh=1',{headers:{'x-forwarded-from':'/api/system/health'}}));
    assert.equal(response.status,403);
    assert.match(response.headers.get('cache-control')||'',/private, no-store/);
    assert.deepEqual(await response.json(),{error:'Owner session required.'});
  }
});
test('failed data checks and an unreadable database take precedence over cost warnings',()=>{
  assert.equal(attention(data,ops).status,'healthy');
  assert.equal(attention({...data,db:null},ops).status,'critical');
  assert.equal(attention({...data,watch:{...data.watch!,fails:1},budget:null},ops).status,'critical');
  assert.equal(attention({...data,watch:null},ops).status,'degraded');
  assert.equal(attention({...data,scans:[data.scans[0]]},ops).status,'degraded');
});
test('missing controls, an active freeze, paused ai, backup gaps, retry receipts and failed jobs require attention',()=>{
  assert.equal(attention(data,null).status,'degraded');
  assert.match(attention(data,{...ops,controls:{...ops.controls,readOnly:true}}).warnings.join(),/Read-only/);
  const x:Snapshot={...data,budget:{...data.budget!,state:'paused'},backup:{...data.backup,scheduled:false},
    billing:{...data.billing,hardCap:false},jobs:[{...data.jobs[0],ok:false}],
    mail:[{name:'IPO',state:'retry',session:'',at,attempts:1,daily:null,monthly:null}]};
  const alert=attention(x,ops);
  assert.equal(alert.status,'degraded');
  for(const word of ['Email','failed jobs','backup','Railway','AI budget paused'])assert.ok(alert.warnings.some(w=>w.includes(word)));
});
