// zzz1476 — CFO ÷ PAT: how much of the reported profit arrived as cash from operations. Worked out from the same yearly accounts as
// the forensic score (lib/forensic-risk FrYear), for India and the USA. One year alone jumps with the timing of a few payments, so the
// sum of three years stands next to it.
import { accountsAgeDays, FR_MAX_AGE_DAYS, type FrYear } from './forensic-risk';

/** Fields on ScreenRow: cpY latest full year · cp3 three years together · cpAt year-end · cpN why there is no figure for the latest year */
export type CpWhy = 'lender' | 'loss' | 'old' | 'thin';
export interface CpRowFields { cpY?: number; cp3?: number; cpAt?: string; cpN?: CpWhy }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Pure. A loss has no ratio (cash ÷ a negative profit would read as its opposite). */
export function cashConversionFields(d: { at: string | null; years: ReadonlyArray<FrYear | null> } | null | undefined, o: { lender: boolean; now?: number }): CpRowFields {
  if (o.lender) return { cpN: 'lender' };
  const y = d?.years[0];
  if (!d || !y || !fin(y.cfo) || !fin(y.profit)) return { cpN: 'thin' };
  const at = d.at ? { cpAt: d.at } : {};
  if ((accountsAgeDays(d.at, o.now) ?? 0) > FR_MAX_AGE_DAYS) return { cpN: 'old', ...at };
  const three = [0, 1, 2].map((i) => d.years[i]);
  const full = three.every((v) => v && fin(v.cfo) && fin(v.profit));
  const pat3 = full ? three.reduce((s, v) => s + v!.profit!, 0) : 0, cfo3 = full ? three.reduce((s, v) => s + v!.cfo!, 0) : 0;
  return { ...(y.profit > 0 ? { cpY: r2(y.cfo / y.profit) } : { cpN: 'loss' as const }), ...(pat3 > 0 ? { cp3: r2(cfo3 / pat3) } : {}), ...at };
}

/** Above this the profit was close to zero: the figure is noise, shown as ">10" and sorted with the blanks, never on top. */
const NOISE = 10;
export const cpSort = (v: number | null | undefined): number | null => (fin(v) && v <= NOISE ? v : null);

export interface CpCell { text: string; tone: 'good' | 'mid' | 'bad' | 'none'; tip: string }
const WHY: Record<CpWhy, [text: string, tip: string]> = {
  lender: ['n/a', 'Bank, lender, insurer or property trust: operating cash moves with loans and deposits, so CFO ÷ PAT says nothing here.'],
  loss: ['loss', 'The company made a loss in its latest full year, so there is no profit to compare the cash with.'],
  old: ['—', 'The newest yearly accounts we have are too old.'],
  thin: ['—', 'Operating cash flow or profit is missing in the yearly accounts we read.'],
};
/** What a table cell shows. 0.8 and more = most of the profit arrived as cash; under 0.5 = little of it did (the line the cash notes use). */
export function cpCell(r: CpRowFields | null | undefined, span: 'year' | 'three'): CpCell {
  const v = span === 'year' ? r?.cpY : r?.cp3, at = r?.cpAt ? ` to ${r.cpAt}` : '';
  if (!fin(v)) {
    if (span === 'three' && r?.cpN !== 'lender' && r?.cpAt && r.cpN !== 'old') return { text: '—', tone: 'none', tip: 'The three years together show no profit, or one of them is missing.' };
    const [text, tip] = r?.cpN ? WHY[r.cpN] : ['—', 'Not in our data yet. The column fills with the next data update.'];
    return { text, tone: 'none', tip };
  }
  const period = span === 'year' ? `latest full year${at}` : `three years together${at}`;
  // profit near zero makes the ratio explode: a big figure then says the profit was tiny, not that the business is a cash machine
  const odd = Math.abs(v) > NOISE;
  return {
    text: odd ? (v > 0 ? '>10' : '<−10') : v.toFixed(2).replace('-', '−'),
    tone: odd && v > 0 ? 'none' : v >= 0.8 ? 'good' : v >= 0.5 ? 'mid' : 'bad',
    tip: `Cash from operations ÷ net profit, ${period}: ${v.toFixed(2)}.` + (odd ? ' The profit was very small, so the ratio is extreme and says little.' : v < 0 ? ' Profit was reported, but operations used up cash.' : v < 0.5 ? ' Less than half of the profit arrived as cash.' : v < 0.8 ? ' Part of the profit has not arrived as cash.' : ' Most or all of the profit arrived as cash.'),
  };
}
export const CP_COLOR: Record<CpCell['tone'], string | undefined> = { good: '#15803d', mid: '#b45309', bad: '#dc2626', none: undefined };
