import type { AnnualRow } from '../company-lab/core';
import type { QuarterReport } from '../company-lab/quarterly';
import type { ScreenRow } from '../screener/types';
import type { KeyStat } from './key-stats';
import { marketParts } from '../exchange-calendar';

export interface ChartFilingFigures {
  rows: Array<Pick<AnnualRow, 'end' | 'label' | 'revenue' | 'eps' | 'cfo' | 'netIncome'>>;
  quarter?: Pick<QuarterReport, 'points' | 'om'>;
}

const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`;
const tone = (x: number): KeyStat['tone'] => x > 0 ? 'good' : x < 0 ? 'bad' : undefined;

export function chartFundamentals(row: ScreenRow | null, lab?: ChartFilingFigures | false): KeyStat[] {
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
  const cash = fiscal && fin(fiscal.cfo) && fin(fiscal.netIncome) && fiscal.netIncome > 0 ? fiscal.cfo / fiscal.netIncome : null;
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
    { k: 'CFO / PAT · FY', v: cash === null ? (fiscal && fin(fiscal.netIncome) && fiscal.netIncome <= 0 ? `n/m · loss ${fiscal.label}` : '—') : `${cash.toFixed(2)}×`, tone: cash === null ? undefined : cash >= 1 ? 'good' : cash < .8 ? 'warn' : undefined,
      tip: cash === null ? 'Requires operating cash flow and positive profit from the same fiscal year' : `Operating cash flow divided by profit after tax · ${fiscal?.label}` },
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
