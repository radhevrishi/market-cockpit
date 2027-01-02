import { marketDate, lastCompletedSession, prevTradingDay } from './exchange-calendar';
import { independentSources, type Source } from './evidence-sources';
import { forensicBand } from './forensic-risk';
import type { ScreenRow } from './screener/types';
import { extendedReason, type ExtInput } from './extended';
import type { IntelEvidence as Evidence, IntelRow } from './intelligence/rank';
import type { IntelPayload } from './intelligence/run';

type Market = IntelRow['market'];
type Context = {
  scope: Market | 'BOTH';
  now: Date | null;
  held: ReadonlySet<string> | null;
  unavailable: boolean;
  tech: ReadonlyMap<string, ExtInput & Partial<Pick<ScreenRow,'pe'|'plg'|'fsc'|'fscH'|'fcfmT'|'fcfmTAt'>>>;
  latest: ReadonlyMap<string, { filing_date: string; tier: string | null; conviction?: boolean | null }>;
  calls: ReadonlyMap<string, string[]>;
  partial: boolean;
};
export type DailyPick = {
  row: IntelRow; catalyst: Evidence; support: Evidence; sources: Source[];
  risk: string; check: string; rank: number; figures: string; hurdle?: string; calls?: string[];
};
export type DailyResult = {
  status: 'loading' | 'unavailable' | 'stale' | 'ready';
  at?: string; scanned: number; partial: boolean; picks: DailyPick[];
  eligible: number; gaps: string[]; missingTech: number;
};
type Snapshot = Pick<IntelPayload, 'at' | 'rows' | 'sources'>;

function material(e: Evidence) {
  if (/\b(mou|letter of intent|non.binding|withdrawn|cancelled|terminated|rumou?r|resignation|downgrade)\b/i.test(e.line)) return false;
  switch (e.family) {
    case 'EARNINGS': return e.points >= 18;
    case 'GUIDANCE': return e.points >= 20 && /^verified guidance raise/i.test(e.line);
    case 'EVENT': return e.points >= 10;
    case 'RADAR': return e.points >= 16 && e.tool !== 'Next PGEL';
    default: return false;
  }
}
function next(e: Evidence) {
  if (e.family === 'EARNINGS') return 'Check operating cash against profit and remove one-off gains.';
  if (e.family === 'GUIDANCE') return 'Compare the old and new targets for the same period and basis.';
  if (/order|contract/i.test(e.line)) return 'Check firm value against annual sales, delivery dates and collections.';
  if (/plant|capacity|capex/i.test(e.line)) return 'Check funding, commissioning and the first paid shipment.';
  return 'Verify closing conditions and the effect on earnings per share.';
}
function dates(m: Market, now: Date, built: Date) {
  const close = lastCompletedSession(m, now);
  const day = marketDate(m, built);
  return { close, day, earliest: prevTradingDay(m, prevTradingDay(m, close)) };
}
const within = (value: string | null, start: string, end: string) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= start && value <= end
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;

// One pass over the existing stored ranking. Never refresh a provider or change an alert.
export function dailyShortlist(snapshot: Snapshot | null | undefined, ctx: Context): DailyResult {
  const out: DailyResult = { status:'loading', scanned:0, eligible:0, partial:ctx.partial, gaps:[], missingTech:0, picks:[] };
  if (snapshot === undefined || !ctx.now) return out;
  if (!snapshot || !Array.isArray(snapshot.rows) || ctx.unavailable) return {...out,status:'unavailable'};
  const built = new Date(snapshot.at);
  const age = ctx.now.getTime() - built.getTime();
  if (!Number.isFinite(age) || age < 0 || !snapshot.at) return {...out,status:'unavailable'};
  out.at = snapshot.at;
  const windows = { IN: dates('IN',ctx.now,built), US: dates('US',ctx.now,built) };
  const markets = ctx.scope === 'BOTH' ? ['IN','US'] as const : [ctx.scope];
  const stale = markets.filter(m => windows[m].day < windows[m].close || age > 5 * 86400000);
  if (stale.length === markets.length) return {...out,status:'stale'};
  if (!ctx.held) return out;
  out.status = 'ready';
  out.gaps = stale.map(m => m + ' snapshot');
  for (const s of Array.isArray(snapshot.sources) ? snapshot.sources : []) {
    if (s?.state === 'failed' || s?.state === 'stale') out.gaps.push(s.label + ' (' + s.state + ')');
  }
  out.partial ||= !!out.gaps.length || !snapshot.sources?.length;
  const seen = new Set<string>(), blocked = new Set<string>();
  const best = new Map<string,DailyPick>();
  for (const row of snapshot.rows) {
    if (!row || !markets.includes(row.market) || stale.includes(row.market) || typeof row.ticker !== 'string') continue;
    const sym = row.ticker.trim().toUpperCase(), key = row.market + ':' + sym;
    if (!sym || ctx.held.has(key)) continue;
    seen.add(key);
    if (row.held || row.excluded || row.list !== 'READY' || !Array.isArray(row.vetoes) || row.vetoes.length ||
      !Array.isArray(row.warnings) || row.warnings.some(w => typeof w !== 'string' || /fraud|auditor resignation|default|insolvency|negative equity|equity is near zero/i.test(w))) {
      blocked.add(key); continue;
    }
    if (!Array.isArray(row.evidence) || !Number.isFinite(row.score) || row.score <= 0) continue;
    const {day,earliest} = windows[row.market];
    const valid = row.evidence.filter(e => e && typeof e.line === 'string' && e.line.trim()
      && Number.isFinite(e.points) && e.points > 0 && within(e.date, earliest, day));
    const catalyst = valid.filter(material).sort((a,b) => b.points-a.points || b.date!.localeCompare(a.date!))[0];
    if (!catalyst) continue;
    const result = row.market === 'IN' ? ctx.latest.get(sym) : undefined;
    if (result && (result.conviction === false || !['BLOCKBUSTER','STRONG'].includes(result.tier ?? '')
      || (catalyst.family === 'EARNINGS' && result.filing_date > catalyst.date!))) continue;
    // A company statement and event may refer to a single filing. Require outside confirmation.
    const outside = valid.filter(e => ['FLOW','THEME','MOMENTUM','VOLUME','SETUP'].includes(e.family)
      && (!e.url || e.url !== catalyst.url)).sort((a,b) => b.points-a.points);
    if (!outside.length) continue;
    const sources = independentSources([catalyst,...outside], []);
    if (sources.length < 2) continue;
    const t = ctx.tech.get(key);
    if (!t || !(Number(t.px ?? row.px)>0) || !(Number(t.ema21)>0 || Number(t.sma50)>0)) {
      out.missingTech++; out.partial=true; continue;
    }
    if (extendedReason({...t,px:t.px ?? row.px,trigger:row.entry?.trigger})) continue;
    const calls = row.market === 'IN' ? ctx.calls.get(sym) : undefined;
    const forensic = t.fscH?.[1] ?? t.fsc;
    const band = forensic != null && Number.isFinite(forensic) ? forensicBand(forensic) : null;
    if (band === 'DANGER' || Number(t.plg)>0) continue;
    const pe = t.pe != null && Number.isFinite(t.pe) && t.pe>0 ? t.pe : null;
    const cash = t.fcfmT != null && Number.isFinite(t.fcfmT) ? t.fcfmT : null;
    const caution = band === 'WEAK' ? 'Weak forensic checks' :
      cash != null && cash<0 ? 'Negative trailing free cash flow' : '';
    const figures = [
      pe ? 'P/E ' + pe.toFixed(1) + '×' : 'P/E unavailable',
      cash != null ? 'FCF margin ' + cash.toFixed(1) + '%' + (t.fcfmTAt ? ' ('+t.fcfmTAt+')' : '') : 'FCF margin unavailable',
      band ? 'Financial checks ' + band.toLowerCase() : 'Financial checks incomplete',
    ].join(' · ');
    const hurdle = pe ? 'For 5× in five years at a 20× exit P/E, earnings per share must compound at ' +
      ((Math.pow(5*pe/20, 1/5)-1)*100).toFixed(1) + '% a year. Illustrative only.' : undefined;
    const risk = [caution,row.warnings[0]].filter(Boolean).join(' · ') || (row.entry?.riskPct != null && Number.isFinite(row.entry.riskPct)
      ? 'Indicative stop distance ' + row.entry.riskPct.toFixed(1) + '% · verify price'
      : 'Valuation and cash conversion still need review.');
    // Use only current evidence, one contribution per outside source. No inferred financial grades.
    const rank = catalyst.points + outside[0].points + 4*(sources.length-2)
      + (catalyst.date! >= windows[row.market].close ? 5 : 0) - Math.min(9,3*row.warnings.length)
      - (caution ? 5 : 0) - (pe == null ? 2 : pe > 60 ? 5 : 0) - (cash == null ? 1 : 0);
    if ((best.get(key)?.rank ?? -Infinity) < rank)
      best.set(key,{row,catalyst,support:outside[0],sources,risk,check:next(catalyst),rank,calls,figures,hurdle});
  }
  out.scanned = seen.size;
  const eligible = [...best].filter(([key])=>!blocked.has(key)).map(([,v])=>v)
    .sort((a,b) => b.rank-a.rank || b.row.score-a.row.score || String(a.row.key).localeCompare(String(b.row.key)));
  out.eligible = eligible.length;
  out.picks = eligible.slice(0,3);
  return out;
}
