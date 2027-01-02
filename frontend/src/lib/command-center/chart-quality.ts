import {forensicLender} from '../forensic-risk';
import {ruleOf40} from '../screener/pine';
import type {ScreenRow} from '../screener/types';
import type {ChartFilingFigures, ChartStat} from './chart-fundamentals';

const fin=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const day=86_400_000;
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
function end(label?:string|null) {
  if (!label) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) {
    const ms=Date.parse(label);
    return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===label?ms:NaN;
  }
  const q=/^Q([1-4]) (20\d\d)$/.exec(label), m=/^([A-Z][a-z]{2}) (20\d\d)$/.exec(label);
  if (q) return Date.UTC(+q[2],+q[1]*3,0);
  return m&&months.includes(m[1])?Date.UTC(+m[2],months.indexOf(m[1])+1,0):NaN;
}
const pct=(x:number)=>x.toFixed(1)+'%';
const amount=(x:number)=>x.toLocaleString('en-IN',{maximumFractionDigits:2});
const missing=(k:string,tip:string):ChartStat=>({k,v:'—',tip,quality:true});
const ratio=(k:string,value:number,tip:string):ChartStat=>({k,v:pct(value),tip,quality:true,tone:value<0?'bad':undefined});

// The Indian screener's legacy fcfmTTM adds ALL investing cash to CFO.
// Only use its separately retained, reported FCF line here. In US snapshots
// fcfmT is the true four-quarter margin and fcfmTTM is the annual margin.
export function chartQuality(m:'IN'|'US',row:ScreenRow|null,filings:ChartFilingFigures|false|undefined,now:Date) {
  const lab=filings||undefined, fiscal=lab?.rows.at(-1), point=lab?.quarter?.points.at(-1);
  const india=m==='IN'?lab?.indiaChart:undefined;
  const source=m==='IN'?'Screener.in · '+(india?.basis??row?.fundBasis??'company accounts'):'SEC filings';
  const recent=(date?:string|null,limit=456)=>end(date)<=now.getTime()&&now.getTime()-end(date)<=limit*day;
  const quarter=recent(row?.q,183)?row!.q:null;
  const annual=[row?.cpAt,row?.fcfmAt].find(d=>recent(d));
  const lender=row?.cpN==='lender'||forensicLender(row?.sec,row?.ind)||lab?.cash3?.reason?.includes('lenders');
  const notComparable='Cash conversion and operating returns on capital are not comparable for this financial or property business.';
  const date=india?.balance;
  const matched=!india||!row?.fundBasis||row.fundBasis===india.basis;
  let de=missing('D/E','Debt and positive equity from the same balance sheet are required.');
  if (date&&recent(date.end)) {
    const tip=source+' · '+date.label+' · ₹'+amount(date.debt)+' Cr borrowings ÷ ₹'+amount(date.equity)+' Cr equity.';
    de={k:'D/E · '+date.label,v:date.equity>0?(date.debt/date.equity).toFixed(2)+'×':'n/m',quality:true,
      tip:tip+(date.equity<=0?' Equity must be positive.':'')};
  } else if (matched&&row?.de===99&&quarter) {
    de={...missing('D/E · Q',source+' · Equity was not positive on the latest balance sheet.'),v:'n/m'};
  } else if (matched&&quarter && fin(row?.de)&&row.de>=0&&!row.approx?.includes('de')&&(row.de>0||row.etDebtEquity===0)) {
    de={k:'D/E · Q',v:row.de.toFixed(2)+'×',quality:true,tip:source+' · Latest reported debt ÷ equity. Latest results '+quarter+'.'};
  } else if (m==='US'&&fiscal&&recent(fiscal.end)&&fin(fiscal.debt)&&fiscal.debt>=0&&fin(fiscal.equity)&&fiscal.equity>0) {
    de={k:'D/E · FY',v:(fiscal.debt/fiscal.equity).toFixed(2)+'×',quality:true,tip:source+' · Debt ÷ equity at '+fiscal.end+'.'};
  } else if (matched&&annual&&fin(row?.deFY)&&row.deFY>0&&row.deFY!==99) {
    de={k:'D/E · FY',v:row.deFY.toFixed(2)+'×',quality:true,tip:source+' · Year-end debt ÷ equity · '+annual};
  }

  let roe=missing('ROE','Return on equity requires reported profit and a positive equity base.');
  if (matched&&quarter&&fin(row?.roeTTM)) {
    roe=ratio('ROE · TTM',row.roeTTM,source+' · Profit for four quarters to '+quarter+' ÷ equity, averaged with the prior year when available.');
  } else if (matched&&annual&&fin(row?.roeFY)) {
    roe=ratio('ROE · FY',row.roeFY,source+' · Annual net income ÷ equity, averaged with the prior year when available · '+annual);
  } else if (m==='US'&&fiscal&&recent(fiscal.end)&&fin(fiscal.netIncome)&&fin(fiscal.equity)&&fiscal.equity>0) {
    const prior=lab?.rows.at(-2), gap=(end(fiscal.end)-end(prior?.end))/day;
    if (gap>=350&&gap<=380&&fin(prior?.equity)&&prior.equity>0) {
      roe=ratio('ROE · FY',200*fiscal.netIncome/(prior.equity+fiscal.equity),source+' · Annual net income ÷ average equity at '+prior.end+' and '+fiscal.end+'.');
    }
  }
  let roce=missing('ROCE',lender?notComparable:'Return on capital employed requires a dated reported ratio or comparable operating earnings and capital.');
  const report=india?.roce;
  if (!lender) {
    if (report&&recent(report.end)) roce=ratio('ROCE · FY',report.value,source+' · Reported return on capital employed · '+report.label);
    else if (m==='US'&&quarter&&fin(row?.roceTTM)&&fin(row.opmTTM))
      roce=ratio('ROCE · TTM',row.roceTTM,source+' · Four quarters of operating income to '+quarter+' ÷ (assets − current liabilities).');
    else if (m==='US'&&annual&&fin(row?.roceFY)) roce=ratio('ROCE · FY',row.roceFY,source+' · Annual operating income ÷ (assets − current liabilities) · '+annual);
  }

  const growth=india?india.growth:quarter&&fin(row?.revQYoY)?{value:row.revQYoY,label:quarter,end:quarter}:
    m==='US'&&lab?.quarter?.basis==='quarterly'&&point&&fin(point.revYoY)?{value:point.revYoY,label:point.e,end:point.e}:null;
  const reported=india?.fcf;
  const us=lab?.quarter?.basis==='quarterly'?lab.quarter.r40:undefined;
  const current=(d?:string|null)=>recent(d)&&(!growth||end(d)<=end(growth.end)+46*day);
  const aligned=(d?:string|null)=>current(d)&&!!growth&&Math.abs(end(d)-end(growth.end))<=46*day;
  let margin:number|null=null, basis='FY', note='';
  if (m==='IN') {
    if (reported&&fin(reported.cash)&&fin(reported.sales)&&reported.sales>0&&current(reported.end)) {
      margin=100*reported.cash/reported.sales;
      note='Free cash flow ₹'+amount(reported.cash)+' Cr ÷ sales ₹'+amount(reported.sales)+' Cr · FY ended '+reported.label+
        (reported.cash===0?' · Cash flow is rounded to ₹0 Cr at source':'');
    }
  } else if (fin(row?.fcfmT)&&aligned(row.fcfmTAt)) {
    margin=row.fcfmT; basis='TTM'; note='Four quarters to '+row.fcfmTAt;
  } else if (fin(us?.fcfMargin)&&us.fcfFrom.startsWith('last 4 quarters')&&aligned(us.fcfEnd)) {
    margin=us.fcfMargin; basis='TTM'; note='Four quarters to '+us.fcfEnd;
  } else if (fin(row?.fcfmTTM)&&current(row.fcfmAt)) {
    margin=row.fcfmTTM; note='FY ended '+row.fcfmAt;
  } else if (fiscal&&current(fiscal.end)&&fin(fiscal.cfo)&&fin(fiscal.capex)&&fin(fiscal.revenue)&&fiscal.revenue>0) {
    margin=100*(fiscal.cfo-Math.abs(fiscal.capex))/fiscal.revenue; note='FY ended '+fiscal.end;
  }
  if(m==='US'&&note) note+=' · (Operating cash − capex) ÷ sales';
  const why=lender?notComparable:m==='IN'?'A recent reported free cash flow line and matching annual sales are required. Total investing cash includes other transactions.':
    'Recent operating cash, capex and sales for the same period are required.';
  const fcf=!lender&&fin(margin)?ratio('FCF margin',margin,source+' · '+note):missing('FCF margin',why);
  let rule=missing('Rule of 40',why);
  if (!lender&&fin(margin)) {
    if (!growth||!recent(growth.end,183)) rule=missing('Rule of 40','A recent quarterly revenue growth rate versus the year-ago quarter is required.');
    else {
      const value=ruleOf40(growth.value,margin);
      rule=value==null?missing('Rule of 40','Check the base. Quarterly growth exceeds 300% or the FCF margin lies outside ±100%.'):
        {...ratio('Rule of 40 · '+basis+' FCF',value,source+' · '+growth.label+' quarterly revenue growth YoY '+pct(growth.value)+' + '+basis+' FCF margin '+pct(margin)+' = '+pct(value)+'. '+note+'.'+(m==='IN'?' Uses the reported free cash flow line. The screener proxy includes all investing cash flows.':'')),
          ruleGap:Math.round((value-40)*10)/10,tone:value>=40?'good':value<0?'bad':undefined};
    }
  }
  if (rule.v==='—') {
    rule.ruleIssue=lender?'Not comparable':!fin(margin)?(growth?'FCF unavailable':'Growth & FCF unavailable'):
      !growth||!recent(growth.end,183)?'Growth unavailable':'Check inputs';
  }
  return {de,roe,roce,rule,fcf};
}
