import {dbAvailable,dbQuery} from './db';

const keys=['ai','jobs','external','readOnly'] as const;
type Key=typeof keys[number];
type Event={key:Key;paused:boolean;at:string};
type Controls=Record<Key,boolean>&{revision:number;at:string|null};
type State={controls:Controls;history:Event[]};
const initial:State={controls:{ai:false,jobs:false,external:false,readOnly:false,revision:0,at:null},history:[]};
let memo:{at:number;state:State}|undefined;
let flight:Promise<State>|undefined;
let ready:Promise<void>|undefined;
async function table(){
  if(!ready)ready=dbQuery(`CREATE TABLE IF NOT EXISTS mc_workload_controls (
    singleton boolean PRIMARY KEY CHECK(singleton), revision integer NOT NULL,
    state jsonb NOT NULL)`).then(()=>{}).catch(e=>{ready=undefined;throw e;});
  await ready;
}
async function load():Promise<State>{
  if(!dbAvailable() && process.env.NODE_ENV!=='production')return initial;
  await table();
  const [row]=await dbQuery<{state:State}>('SELECT state FROM mc_workload_controls WHERE singleton');
  if(!row)return initial;
  if(!keys.every(k=>typeof row.state?.controls?.[k]==='boolean'))throw Error('Control state unavailable');
  return row.state;
}
export async function controlState(fresh=false){
  if(!fresh&&memo&&Date.now()-memo.at<5000)return memo.state;
  if(!fresh&&flight)return flight;
  const work=load().then(state=>{
    if(!memo||memo.state.controls.revision<=state.controls.revision)memo={at:Date.now(),state};
    return memo.state;
  });
  flight=work;
  try{return await work;}finally{if(flight===work)flight=undefined;}
}
export function changeControls(before:State,body:unknown,at:string):State|null{
  const request=body as {key:Key;paused:boolean;revision:number;confirm:string}|null;
  if(!request||!keys.includes(request.key)||typeof request.paused!=='boolean'||request.revision!==before.controls.revision
    ||request.confirm!==(request.paused?'PAUSE':'RESUME')||before.controls[request.key]===request.paused)return null;
  const {key,paused}=request;
  return {controls:{...before.controls,[key]:paused,revision:request.revision+1,at},
    history:[{key,paused,at},...before.history].slice(0,50)};
}
export async function applyControl(body:unknown){
  const before=await controlState(true);
  const next=changeControls(before,body,new Date().toISOString());
  if(!next)return null;
  // Atomic compare and swap. A second browser cannot undo a newer selection.
  const rows=await dbQuery(`INSERT INTO mc_workload_controls(singleton,revision,state) VALUES (true,$1,$2)
    ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,state=excluded.state
    WHERE mc_workload_controls.revision=$3 RETURNING revision`,[next.controls.revision,JSON.stringify(next),before.controls.revision]);
  if(!rows.length)return null;
  memo={at:Date.now(),state:next};
  return next;
}
export async function optionalPaused(key:Key){
  try{
    const {controls:c}=await controlState();
    return c.readOnly||c[key]||(key==='ai'&&c.external);
  }catch{return true;}
}
export function controlledRoute(path:string,method:string,params:URLSearchParams):Key|null{
  if(['/api/auth/login','/api/auth/logout','/api/v1/ops/controls'].includes(path))return null;
  if(path.startsWith('/api/v1/cron/')||path==='/api/v1/ops/run-job')return 'jobs';
  if(path.startsWith('/api/v1/admin/')||path==='/api/v1/ops/relay-probe'||path.startsWith('/api/concall/parse')
    ||path.startsWith('/api/earnings/fmp-proxy')||params.get('force')==='1'||params.get('refresh')==='1')return 'external';
  return ['GET','HEAD','OPTIONS'].includes(method)?null:'readOnly';
}
