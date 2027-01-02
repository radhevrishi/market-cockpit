import type { IndiaChartInputs } from '../company-lab/chart-india';
import { chartQuality } from './chart-quality';
import type { AnnualRow } from '../company-lab/core';
import type { QuarterReport } from '../company-lab/quarterly';
import type { ScreenRow } from '../screener/types';
import type { KeyStat } from './key-stats';
import type {Cash3} from '../company-lab/cash-three';
import {forensicLender} from '../forensic-risk';
export type {Cash3} from '../company-lab/cash-three';
export interface ChartStat extends KeyStat {cash3?:Cash3;quality?:boolean;ruleGap?:number;ruleIssue?:string}
import { marketParts } from '../exchange-calendar';

export interface ChartFilingFigures {
  indiaChart?:IndiaChartInputs;
  cash3?:Cash3;
  rows: Array<Pick<AnnualRow, 'end' | 'label' | 'revenue' | 'eps' | 'cfo' | 'netIncome'> & Partial<Pick<AnnualRow, 'debt'|'equity'|'capex'>>>;
  quarter?: Pick<QuarterReport, 'points' | 'om'> & Partial<Pick<QuarterReport,'basis'|'r40'>>;
}

const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`;
const tone = (x: number): KeyStat['tone'] => x > 0 ? 'good' : x < 0 ? 'bad' : undefined;

export function chartFundamentals(row: ScreenRow | null, lab?: ChartFilingFigures | false, market?:'IN'|'US', now=new Date()): ChartStat[] {
  const quality=market?chartQuality(market,row,lab,now):null;
  const q = lab ? lab.quarter : undefined;
  const point = q?.points.at(-1);
  const fiscal = lab ? lab.rows.at(-1) : undefined;
  const priorFiscal = lab && fiscal ? lab.rows.find(r => {
    const gap = (Date.parse(fiscal.end) - Date.parse(r.end)) / 86_400_000;
    return gap >= 340 && gap <= 390;
  }) : undefined;
  const yearGrowth = (now: unknown, prior: unknown) =>
    fin(now) && fin(prior) && prior > 0 ? 100 * (now / prior - 1) : null;
  const growth = (k: string, quarter: unknown, annual: unknown): KeyStat => {
    if (fin(quarter)) return { k: `${k} · Q YoY`, v: signed(quarter) + '%', tone: tone(quarter), tip: 'Latest quarter versus the year-ago quarter' };
    if (fin(annual)) return { k: `${k} · FY YoY`, v: signed(annual) + '%', tone: tone(annual), tip: 'Latest fiscal year versus the prior fiscal year' };
    return { k, v: '—', tip: 'Comparable reported periods unavailable' };
  };
  // The FY numerator and denominator come from the same raw filing as
  // the newest 3Y pair, before any rounding for the rest of Company Lab.
  const lender=row?.cpN==='lender'||forensicLender(row?.sec,row?.ind);
  const proof=lab?lab.cash3:undefined;
  const cash3:Cash3=lender?{ratio:null,years:[],reason:'Operating cash is not comparable to profit for lenders, insurers or property trusts.'}:
    proof??{ratio:null,years:[],reason:row?.cpN==='old'?'The latest annual accounts are too old.':'Three complete annual filings with matching cash and profit are unavailable.'};
  const latest=cash3.years.at(-1);
  const legacy=!proof&&!lender&&row?.cpN!=='old'?fiscal:undefined;
  const pat=latest?.pat??legacy?.netIncome,cfo=latest?.cfo??legacy?.cfo;
  const period=latest?.label??legacy?.label;
  const cash=fin(cfo)&&fin(pat)&&pat>0&&fin(cfo/pat)?cfo/pat:null;
  const three=cash3.years.length===3&&fin(cash3.ratio)?cash3.ratio:null;
  const losses=cash3.years.filter(y=>y.pat<0).map(y=>y.label);
  const cashTone=(v:number|null):KeyStat['tone']=>v===null||Math.abs(v)>10?undefined:v>=1?'good':v<.8?'warn':undefined;
  const sum=(k:'pat'|'cfo')=>cash3.years.reduce((a,y)=>a+y[k],0).toLocaleString('en-US',{maximumSignificantDigits:9});
  const evidence=three===null?cash3.reason||'Three comparable fiscal years are unavailable.':
    cash3.years.map(y=>y.label).join(', ')+' · Operating cash '+sum('cfo')+' ÷ profit '+sum('pat')+
    (cash3.unit?' ('+cash3.unit+')':'')+(losses.length?' · Includes a loss in '+losses.join(', '):'')+
    (Math.abs(three)>10?' · A small profit can magnify the ratio.':'');
  const margin = q?.om;
  const delta = fin(margin?.now) && fin(margin?.yearAgo) ? Math.round((margin.now - margin.yearAgo) * 10) / 10 : null;
  const marginStat: KeyStat = fin(margin?.now) ? {
    k: 'Operating margin · Q',
    v: `${margin.now.toFixed(1)}%${delta === null ? '' : delta === 0 ? ' · Flat YoY' : ` · ${delta > 0 ? '↑' : '↓'} ${Math.abs(delta).toFixed(1)} pp YoY`}`,
    tone: delta === null ? undefined : tone(delta),
    tip: delta === null ? `${margin.label} · Year-ago margin unavailable` : `${margin.label} · Year-ago margin ${margin.yearAgo!.toFixed(1)}%`,
  } : {
    k: 'Operating margin · TTM',
    v: fin(row?.opmTTM) ? `${row.opmTTM.toFixed(1)}%` : '—',
    tip: 'Trailing 12-month margin. A comparable year-ago margin is unavailable.',
  };
  const multiple = (k: string, value: unknown, tip: string): KeyStat => ({ k, v: fin(value) && value > 0 ? `${value.toFixed(1)}×` : '—', tip });
  return [
    growth('Sales growth', row?.revQYoY ?? point?.revYoY, row?.revAYoY ?? yearGrowth(fiscal?.revenue, priorFiscal?.revenue)),
    growth('EPS growth', row?.epsQYoY, yearGrowth(fiscal?.eps, priorFiscal?.eps)),
    (fin(row?.gpQYoY) || fin(row?.gpAYoY) ? growth('Gross profit growth', row?.gpQYoY, row?.gpAYoY)
      : { k: 'Gross profit growth', v: lab && q && !q.points.some(p => fin((p as any).gm)) ? 'not reported' : '—',
          tip: 'The company does not report a gross profit line (common for services, banks and some healthcare firms)' }),
    { k:'CFO / PAT · FY',v:cash===null?(fin(pat)&&pat<=0?`n/m · ${pat===0?'zero profit':'loss'} ${period}`:'—'):`${cash.toFixed(2)}×`,tone:cashTone(cash),
      tip:cash===null?(fin(pat)&&pat<=0?'A positive net profit is required.':cash3.reason||'Annual cash or net profit unavailable.'):
        `Operating cash flow divided by profit after tax · ${period}` },
    { k:'CFO / PAT · 3Y',v:three===null?'—':`${three.toFixed(2)}×`,tone:losses.length&&three!=null&&three>=1?undefined:cashTone(three),tip:evidence,cash3 },
    ...(quality?[quality.de,quality.rule,quality.roe,quality.roce]:[]),
    marginStat,
    multiple('P/E · TTM', row?.pe, 'Price divided by trailing 12-month earnings per share'),
    multiple('P/S · TTM', row?.ps, 'Market cap divided by trailing 12-month sales'),
  ];
}

/**
 * zzz1417 — the stock's daily price change, first in the chart's figures strip. The live quote wins over the screener row. The label
 * names the session the figure belongs to ("today" or its date), so a weekend or pre-market view never passes off an old move as today's.
 */
export function dayChangeStat(
  row: Pick<ScreenRow, 'chg'> | null,
  quote: { chgPct: number | null; marketTime?: number | null } | null | undefined,
  m: 'US' | 'IN',
  now: Date,
): KeyStat {
  const k = 'Daily change';
  const live = fin(quote?.chgPct);
  const v = live ? quote!.chgPct : row?.chg;
  if (!fin(v)) return { k, v: '—', tip: 'No price change available for this company' };
  const pct = Math.round(v * 100) / 100;
  const text = `${pct > 0 ? '+' : ''}${(pct || 0).toFixed(2)}%`;
  if (!live || !fin(quote?.marketTime)) return { k, v: text, tone: tone(pct), tip: `Price change against the previous close · ${live ? 'latest quote' : 'last screener update'}` };
  const date = marketParts(m, new Date(quote!.marketTime!)).date;
  const today = date === marketParts(m, now).date;
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { k: `${k} · ${today ? 'today' : day}`, v: text, tone: tone(pct), tip: `Price change against the previous close · session of ${day}` };
}
