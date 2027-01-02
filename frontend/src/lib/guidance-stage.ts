type Market='IN'|'US';
type PriceCheck={active:boolean;loading:boolean;failed:string[];pass:(m:Market,t:string)=>boolean;explain:(m:Market,t:string)=>string};
type StageCheck={enabled:boolean;loading:boolean;unavailable:string;state:(ticker:string,market:Market)=>'pass'|'other'|'unknown'};

// Preserve independent preferences. Only the combined check feeds company
// lists, including their counts, while the price control reads the raw check.
export function guidanceTrends(price:PriceCheck,stage:StageCheck) {
  const active=price.active||stage.enabled;
  const loading=(price.active&&price.loading)||(stage.enabled&&stage.loading);
  const failed=[...new Set([...(price.active?price.failed:[]),...(stage.enabled?stage.unavailable.split(', ').filter(Boolean):[])])];
  const pass=(m:Market,t:string)=>!active||(!loading&&!failed.includes(m)&&(m==='IN'||m==='US')&&!!t?.trim()&&
    (!price.active||price.pass(m,m==='IN'?t.replace(/\.(?:NS|BO)$/i,''):t))&&(!stage.enabled||stage.state(t,m)==='pass'));
  const explain=(m:Market,t:string)=>{
    const state=stage.enabled?stage.state(t,m):null;
    const label=!stage.enabled?'':stage.loading?'Checking Stage 2…':state==='unknown'?'Weekly stage unavailable':state==='pass'?'Stage 2':'Outside Stage 2';
    return [label,price.active?price.explain(m,t):''].filter(Boolean).join(' · ');
  };
  return {active,priceActive:price.active,stageActive:stage.enabled,loading,failed,pass,explain,
    filterKey:Number(price.active)+2*Number(stage.enabled)};
}
