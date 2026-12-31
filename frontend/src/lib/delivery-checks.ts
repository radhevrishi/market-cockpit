import {isSecondary} from './call-secondary';
export type Citation={day:string;url:string;page:number;anchor:string;pdfSha256:string};
export type CheckInput={ticker:string;fd:string;period:string;metric:string;unit:string;op:string;target:number;upper:number|null;actual:number;before:Citation;after:Citation;note:string};
export type DeliveryCheck=NonNullable<ReturnType<typeof compareTarget>>;
export type PendingTarget=Citation & {text:string;period:string;update?:Citation;progress?:string;reason?:string;status?:string;rule?:Rule;automatic?:boolean};
export type Rule={metric:string;unit:string;basis:string;op:string;target:number;upper:number|null};
export type AutoCheck={metric:string;goal:string;reported:string;period:string;met:boolean;diff:number;unit:string;
 day:string;quote:string;url:string;outcome:string;actualDay:string;actualUrl:string|null};
export type Ledger={comparisons?:AutoCheck[];checks:DeliveryCheck[];pending:PendingTarget[]};

const between=(a:string,b:string)=> (Date.parse(a)-Date.parse(b))/86400000;
function valid(c:Citation){
 return /^https:\/\//.test(c.url)&&!isSecondary(c.url)&&!!c.anchor&&Number.isInteger(c.page)&&c.page>0&&/^[a-f0-9]{64}$/.test(c.pdfSha256);
}
// A reviewed pair describes the same business, period, metric and units.
// The bounds are explicit. A strict minimum is not met by equality.
export function compareTarget(row:CheckInput,ticker:string,fd:string,q:string){
 const {before,after,target,upper,actual,op,unit,period}=row;
 const age=between(fd,before.day),delay=between(after.day,fd);
 if(ticker!==row.ticker||fd!==row.fd||q!==period||!/^Q[1-4] FY\d\d$/.test(q)||
  !valid(before)||!valid(after)||before.url===after.url||!(age>=35&&age<=220&&delay>=0&&delay<=30)||
  ![actual,target].every(Number.isFinite)||!row.metric||!unit)return;
 if(op==='range'?(upper==null||!Number.isFinite(upper)||upper<target):upper!==null||!['>','>=','<','<='].includes(op))return;
 const met=meets({target,upper,op},actual);
 if(unit==='milestone'){
  if(target!==1||op!=='>='||![0,1].includes(actual))return;
  return {...row,goal:'Complete by deadline',reported:met?'On time':'Deadline missed',met,verdict:met?'Met':'Missed'};
 }
 const verdict=met?'Met':actual<target||actual===target&&op==='>'?'Below target':'Above target';
 const show=(v:number)=>v.toLocaleString('en-IN',{maximumFractionDigits:4});
 const suffix=(unit==='%'?'':' ')+unit;
 const goal=(upper!=null?show(target)+'–'+show(upper):op.replace('>=','≥').replace('<=','≤')+show(target))+suffix;
 return {...row,goal,reported:show(actual)+suffix,met,verdict};
}

export function meets({target,upper,op}:Pick<Rule,'target'|'upper'|'op'>,actual:number){
 return op==='range'?upper!=null&&actual>=target&&actual<=upper:op==='>'?actual>target:op==='>='?actual>=target:op==='<'?actual<target:op==='<='&&actual<=target;
}
