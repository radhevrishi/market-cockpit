import {eventBucketOf} from './guidance-upgrades-counts';
import type {GuidanceEvent,GuidanceUpgradesResponse,GuSummary} from './guidance-upgrades-types';
import type {UpgradeAuditReport} from './guidance-upgrade-audit';

export type GuidanceTrend={active:boolean;loading?:boolean;failed?:readonly string[];pass:(market:'IN'|'US',ticker:string)=>boolean};
export type ScopedSummary=GuSummary & {trend?:{review:number;partial:boolean;loading?:boolean;failed?:readonly string[]}};
export type ScopedAudit=UpgradeAuditReport & {totalFailed?:number};
type Extra={upgradeAudit?:ScopedAudit;awaitingVerification?:unknown[];verificationAudit?:unknown[]};
type Payload=GuidanceUpgradesResponse & Extra & {trendRestricted?:boolean;awaitingVerificationCount?:number};

export function matchesTrend(x:unknown,levels:GuidanceTrend):boolean {
  if(!levels.active)return true;
  if(levels.loading)return false;
  if(!x||typeof x!=='object')return false;
  const {market,ticker}=x as {market?:unknown;ticker?:unknown};
  return (market==='IN'||market==='US')&&!levels.failed?.includes(market)&&typeof ticker==='string'&&!!ticker.trim()&&levels.pass(market,ticker.trim());
}

const confirmed=(e:GuidanceEvent)=>e.verification==='VERIFIED'&&eventBucketOf(e)==='verifiedUpgrades'
  &&(!e.pipeline||e.pipeline.status==='CARD');
function totals(events:GuidanceEvent[]){
  const raises=events.filter(confirmed);
  return {detected:events.length,verified:raises.length,
    material:raises.filter(e=>e.materiality==='HIGH'||e.materiality==='MEDIUM').length,
    expectationPositive:raises.filter(e=>e.consensus?.value!=null&&
      (e.expectationGap==='POSITIVE'||e.expectationGap==='LARGE_POSITIVE')).length};
}

// Recount only the actual lists received. Full scan and document health are
// system-wide. Their totals cannot be prorated by company or price trend.
export function scopeGuidance(data:GuidanceUpgradesResponse,levels:GuidanceTrend):Payload;
export function scopeGuidance(data:GuidanceUpgradesResponse|null,levels:GuidanceTrend):Payload|null;
export function scopeGuidance(data:GuidanceUpgradesResponse|null|undefined,levels:GuidanceTrend):Payload|null|undefined;
export function scopeGuidance(data:Payload|null|undefined,levels:GuidanceTrend):Payload|null|undefined {
  if(!data||!levels.active)return data;
  const pass=(x:unknown)=>matchesTrend(x,levels);
  const events=data.events.filter(pass),reviewQueue=(data.reviewQueue??[]).filter(pass);
  const {window,asOf}=data.summary;
  const summary:ScopedSummary={window,asOf,...totals(events),
    byMarket:{IN:totals(events.filter(e=>e.market==='IN')),US:totals(events.filter(e=>e.market==='US'))},
    inBook:events.filter(e=>e.links?.inBook).length,
    today:events.filter(e=>confirmed(e)&&e.announcement_date===asOf?.slice(0,10)).length,
    consensusAvailable:{have:events.filter(e=>e.consensus?.value!=null).length,of:events.length},
    trend:{review:reviewQueue.length,loading:levels.loading,failed:levels.failed,partial:(data.reviewQueueCount??0)>(data.reviewQueue?.length??0)}};
  const audit=data.upgradeAudit;
  return {...data,events,summary,reviewQueue,reviewQueueCount:reviewQueue.length,trendRestricted:true,
    awaitingVerificationCount:undefined,
    awaitingVerification:Array.isArray(data.awaitingVerification)?data.awaitingVerification.filter(pass):undefined,
    verificationAudit:Array.isArray(data.verificationAudit)?data.verificationAudit.filter(pass):undefined,
    upgradeAudit:audit?{...audit,totalFailed:audit.failed.length,failed:audit.failed.filter(pass)}:undefined};
}
