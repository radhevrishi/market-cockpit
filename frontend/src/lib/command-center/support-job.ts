import type { JobCtx, JobOutcome } from '../app-scheduler';
import { howOf, isQuiet, isWeekend, type Mk } from '../autopilot';
import { strictAutoSettings } from '../autopilot-server';
import { lastCompletedSession, marketDate, sessionCloseUtc } from '../exchange-calendar';
import { isRedisAvailable, kvGetStrict, kvSetDurable, kvSetNX } from '../kv';
import { warmNseHolidays } from '../nse-holidays-server';
import { ownerMailReady, sendOwnerReport, type MailUsage } from '../owner-notify';
import { getSnapshot } from '../screener/snapshot-cache';
import { CC_KEY, cleanLayout } from './screens';
import { currentSupportClose } from './research-lenses';
import { CC_REVIEW_KEY, cleanReviews } from './review';
import { supportDigest, type SupportDigest, type SupportOptions } from './support-digest';
import { ipoDigest, ipoEmail, type IpoDigest } from './ipo-email';
import { supportEmail } from './support-email';

const HOUR = 3600000, TTL = 14 * 86400;
type Kind = 'support'|'ipo';
type Digest = SupportDigest | IpoDigest;
const id = (m:Mk, day:string, kind:Kind) => (kind==='ipo'?'ipo-vwap-mail:v1:':'support-mail:v2:')+m+':'+day;
async function savedFilters():Promise<SupportOptions> {
  const [{getUserState},{vaultValue}] = await Promise.all([import('../user-state-store'), import('../owner-briefs/common')]);
  const [layout,decisions,reviews] = await Promise.all([getUserState(CC_KEY),getUserState('mc:decisions:v1'),getUserState(CC_REVIEW_KEY)]);
  const read = (row:typeof layout) => {
    if (!row) return {};
    const value = vaultValue(row.value);
    if (!value || typeof value!=='object' || Array.isArray(value)) throw Error('Could not read Command Center preferences');
    return value;
  };
  const {smallMid,liquidOnly,support} = cleanLayout(read(layout));
  return {smallMid,liquidOnly,...support,decisions:read(decisions) as SupportOptions['decisions'],reviews:cleanReviews(read(reviews))};
}
type State = 'waiting'|'empty'|'queued'|'sending'|'retry'|'limit'|'accepted'|'blocked'|'off';
interface Receipt {
  session: string; at: string; state: State; attempts: number;
  first?: number; next?: number; status?: number; usage?: MailUsage;
  unique: number; fifty?: number; twoHundred?: number; checked?: number; fresh: number; total: number;
}
const deps = {
  read: kvGetStrict, write: kvSetDurable, claim: kvSetNX,
  available: isRedisAvailable, ready: ownerMailReady, send: sendOwnerReport,
  filters:savedFilters, snapshot: getSnapshot, settings: strictAutoSettings, warm: warmNseHolidays,
  // Both production universes exceed 2,000 rows. Don't mail a truncated build.
  minimum: (market:Mk):number => market==='IN'?1500:2500,
};
type Deps = typeof deps;
const ok = {ok:true,status:200,error:null};
const failed = (error:string) => ({ok:false,status:503,error});
const complete = (r?:Receipt|null) => r && (['accepted','empty','blocked','off'].includes(r.state) || (r.state==='limit' && !r.next));
function summary(d:Digest) {
  if ('reclaims' in d) return {session:d.session, unique:d.unique, checked:d.checked, fresh:d.fresh, total:d.total};
  return {session:d.session, unique:d.unique, fifty:d.fifty.length, twoHundred:d.twoHundred.length, fresh:d.fresh, total:d.total};
}
/** Owner-only status. Never return the destination, provider text or credentials. */
export async function supportStatus(now = new Date(),kind:Kind='support') {
  await deps.warm();
  const read = async (market:Mk) => {
    const session = lastCompletedSession(market, now);
    const receipt = await deps.read<Receipt>(id(market,session,kind));
    return {session,receipt};
  };
  return {ready:deps.ready(),IN:await read('IN'),US:await read('US')};
}
export async function supportPreview(market:Mk,now = new Date(),kind:Kind='support') {
  if (market==='IN') await deps.warm();
  const session=lastCompletedSession(market,now), key=id(market,session,kind);
  const draft=await deps.read<Digest>(key+':draft');
  if (draft) return {digest:draft,saved:true};
  const snap=await deps.snapshot(market);
  if (!snap || snap.market!==market || Date.parse(snap.builtAt)>now.getTime()) return {digest:null,saved:false};
  return {digest:kind==='ipo'?ipoDigest(snap,now):supportDigest(snap,session,await deps.filters()),saved:false};
}

/** Run only for the latest completed exchange session. US snapshot builds can
 * cross midnight UTC. A queued Friday draft remains valid on Monday morning. */
export function supportJob(ctx:Pick<JobCtx,'log'>,market:Mk,now = new Date(),io:Deps = deps) {
  return closingJob('support',ctx,market,now,io);
}
export function ipoMailJob(ctx:Pick<JobCtx,'log'>,market:Mk,now = new Date(),io:Deps = deps) {
  return closingJob('ipo',ctx,market,now,io);
}
async function closingJob(kind:Kind,ctx:Pick<JobCtx,'log'>,market:Mk,now:Date,io:Deps):Promise<JobOutcome> {
  const ms=now.getTime(), at=now.toISOString();
  if (!io.available()) return failed('Durable storage is required for closing email');
  if (market==='IN') await io.warm();
  const session=lastCompletedSession(market,now), key=id(market,session,kind);
  const close=sessionCloseUtc(market,session);
  if (!close || ms<close || (market==='IN' && marketDate(market,now)!==session)) return ok;
  // Read before loading the multi-megabyte snapshot. Each retry takes a short
  // lease, then rechecks the durable receipt in case another worker finished.
  const due=(r:Receipt|null)=>!complete(r) && (!r?.next || ms>=r.next);
  const before=await io.read<Receipt>(key);
  if (!due(before) || (!before && ms-close>16*HOUR)) return ok;
  if (!await io.claim(key+':lock',at,180)) {
    if (!await io.read(key+':lock')) return failed('Could not reserve closing email');
    return ok;
  }
  const old=await io.read<Receipt>(key);
  if (!due(old)) return ok;
  const settings=await io.settings();
  const record=async (receipt:Receipt) => {
    await io.write(key,receipt,TTL);
    const counts=kind==='ipo'?receipt.unique+' IPO VWAP reclaims':receipt.fifty+' at 50DMA · '+receipt.twoHundred+' at 200DMA';
    ctx.log([market,session,receipt.state,counts,receipt.fresh+'/'+receipt.total+' current'].join(' · '));
  };
  if (howOf(settings,kind+'-'+market)==='never') {
    if (old) await record({...old,at,state:'off'});
    return ok;
  }
  let d=await io.read<Digest>(key+':draft');
  if (!d) {
    if (old?.attempts) return failed('Closing email draft unavailable');
    if (ms-close>16*HOUR) return ok;
    const snap=await io.snapshot(market);
    if (!snap || snap.market!==market || Date.parse(snap.builtAt)>ms) return failed('No current closing snapshot');
    if (kind==='ipo') {
      d=ipoDigest(snap,now);
      // Missing IPO anchors are a disclosed coverage gap. A stale snapshot
      // or unfinished daily scan cannot establish a zero-match session.
      if (d.total<io.minimum(market) || !d.checked || d.fresh!==d.total
          || !(Date.parse(snap.builtAt)>=close) || d.session!==session) {
        await record({...summary(d),at,attempts:0,state:'waiting'});
        return failed('Waiting for current IPO VWAP history');
      }
    } else {
      d=supportDigest(snap,session,await io.filters());
      // An earlier full-market report cannot stand in for the filtered list.
      const previous=await io.read<{state:State}>('support-mail:v1:'+market+':'+session);
      if (previous?.state==='accepted') d.correction=true;
      // Do not commit the first few rows of a still refreshing market.
      const rows=snap.rows.filter(x=>currentSupportClose(x,session));
      const both=rows.filter(x=>Number(x.sma50)>0 && Number(x.sma200)>0).length;
      const missing=(d.scope.salesOnly && !rows.some(r=>Number.isFinite(r.revQYoY)))
        || ((d.scope.above200 || d.scope.bothEMA) && !rows.some(r=>Number(r.ema200)>0))
        || (d.scope.bothEMA && !rows.some(r=>Number(r.ema50)>0))
        || (d.scope.smallMid && !rows.some(r=>Number(r.mc)>0));
      if (missing || d.total<io.minimum(market) || d.fresh/d.total<0.90 || both/d.total<0.65) {
        await record({...summary(d),at,attempts:0,state:'waiting'});
        return failed('Waiting for current support closes');
      }
    }
    if (!d.unique && !('correction' in d && d.correction)) {
      await record({...summary(d),at,attempts:0,state:'empty'});
      return ok;
    }
    await io.write(key+':draft',d,TTL);
  }
  const base={...summary(d),at,attempts:old?.attempts??0,first:old?.first};
  if (isQuiet(settings,now) || (settings.weekend && isWeekend(now))) {
    await record({...base,state:'queued'});
    return ok;
  }
  if (!io.ready()) {
    await record({...base,state:'retry'});
    return failed('Set up Resend with one owner email address');
  }
  // Resend remembers identical requests for 24 hours. Never retry beyond
  // that window, even following a crash after a successful provider call.
  if (base.attempts>=4 || (base.first && ms-base.first>=23*HOUR)) {
    await record({...base,state:'blocked'});
    return failed('Email delivery could not be confirmed');
  }
  const pending:Receipt={...base,state:'sending',first:base.first??ms,attempts:base.attempts+1,next:ms+15*60000};
  await record(pending);
  const {state,status,usage}=await io.send({...('reclaims' in d ? ipoEmail(d) : supportEmail(d)),idempotencyKey:key});
  const receipt={...pending,status,usage,next:undefined};
  if (state==='sent') {
    await record({...receipt,state:'accepted'});
    return ok;
  }
  const quota=usage.quota;
  const retry=!quota && (!status || status===408 || status===429 || status>=500) && pending.attempts<4;
  const next=retry?ms+Math.max(900*2**(pending.attempts-1),usage.retryAfter||0)*1000:
    quota==='daily'?Date.parse(at.slice(0,10)+'T00:00:00Z')+24*HOUR:undefined;
  const canWait=next && next-(pending.first??ms)<23*HOUR
    && (market==='US'||marketDate(market,new Date(next))===session)
    && lastCompletedSession(market,new Date(next))===session;
  await record({...receipt,state:quota?'limit':canWait?'retry':'blocked',next:canWait?next:undefined});
  return failed(quota?'Resend '+quota+' quota reached':'Closing email not confirmed'+(status?' (HTTP '+status+')':''));
}
