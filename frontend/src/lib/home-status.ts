// zzz1065 — the home page status strip, as pure functions (no React, no fetch), so every rule is tested.
//
// H02: the home page showed the BROWSER's date next to an IST clock. A browser in New York at 17:46 on 15 Oct read
// "Thursday, 15 October 2026 · 03:16 am IST" — but at that moment it is already Friday 16 October in India. Now the
// date and the time come from the SAME time zone (India, Asia/Kolkata) and the pair is labelled "IST".
//
// The regular-session clocks and next-open labels use the same exchange
// calendar as charts and alerts, including US holidays and early closes.
import { addDays, dayWindows, marketDate, sessionCloseUtc, sessionOpen, type Market } from './exchange-calendar';
import { isNseHolidayDate } from './market-hours';

export const HOME_TZ = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** The home page date + time, both in India time. */
export function homeDateTime(now: Date): { date: string; time: string; tz: 'IST'; ymd: string } {
  const date = new Intl.DateTimeFormat('en-IN', { timeZone: HOME_TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: HOME_TZ, hour: '2-digit', minute: '2-digit' }).format(now);
  return { date, time, tz: 'IST', ymd: istYmd(now.getTime()) };
}

function istYmd(ms: number): string {
  const t = new Date(ms + IST_OFFSET_MS);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "today" / "tomorrow" / "Mon 20 Oct", judged on the India calendar. */
function istDayLabel(targetMs: number, nowMs: number): string {
  const a = istYmd(nowMs), b = istYmd(targetMs);
  if (a === b) return 'today';
  if (istYmd(nowMs + DAY_MS) === b) return 'tomorrow';
  const t = new Date(targetMs + IST_OFFSET_MS);
  return `${WD[t.getUTCDay()]} ${t.getUTCDate()} ${MON[t.getUTCMonth()]}`;
}

function hhmmIst(ms: number): string {
  const t = new Date(ms + IST_OFFSET_MS);
  return `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
}

export interface SessionStatus {
  market: 'IN' | 'US';
  open: boolean;
  /** short text for the chip, e.g. "Open · closes 15:30 IST" or "Closed · opens Mon 20 Oct 09:15 IST" */
  label: string;
  /** the next opening instant (epoch ms), or null while open */
  nextOpenMs: number | null;
  /** extra words for the hover text */
  note: string;
}

function wallTime(minutes:number){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}

/** Use the target date's offset, including a DST change before the next open.
 * Exchange clocks switch outside regular hours, so session duration is exact. */
function regularSession(market:Market,now:Date,isHoliday=isNseHolidayDate):SessionStatus{
  const fallback:SessionStatus={market,open:false,label:'Session unavailable',nextOpenMs:null,note:'No confirmed regular session.'};
  const ms=now.getTime();
  if(!Number.isFinite(ms))return fallback;
  const today=marketDate(market,now),india=market==='IN';
  const open=sessionOpen(market,'regular',now,isHoliday);
  let note=india?'NSE cash market. NSE holidays are skipped.':'NYSE / Nasdaq regular session. Exchange holidays and early closes are included.';
  for(let i=0;i<=20;i++){
    const date=addDays(today,i),window=dayWindows(market,date,isHoliday);
    if(!window)continue;
    const close=sessionCloseUtc(market,date,isHoliday);
    if(close==null)continue;
    const [start,end]=window.regular;
    if(i===0&&window.earlyClose)note+=' Early close at '+wallTime(end)+' ET today.';
    if(i===0&&open){
      const time=india?hhmmIst(close)+' IST':wallTime(end)+' ET ('+hhmmIst(close)+' IST)';
      return {market,open:true,label:'Open · closes '+time,nextOpenMs:null,note};
    }
    const nextOpenMs=close-(end-start)*60_000;
    if(nextOpenMs<=ms)continue;
    const ymd=new Date(date+'T00:00:00Z');
    const day=india?istDayLabel(nextOpenMs,ms):i===0?'today':
      WD[ymd.getUTCDay()]+' '+ymd.getUTCDate()+' '+MON[ymd.getUTCMonth()];
    const time=india?hhmmIst(nextOpenMs)+' IST':wallTime(start)+' ET ('+hhmmIst(nextOpenMs)+' IST)';
    return {market,open:false,label:'Closed · opens '+day+' '+time,nextOpenMs,note};
  }
  return fallback;
}

export function indiaSession(now:Date,isHoliday=isNseHolidayDate):SessionStatus{
  return regularSession('IN',now,isHoliday);
}

export function usSession(now:Date):SessionStatus{
  return regularSession('US',now);
}

export type FreshTone = 'fresh' | 'amber' | 'red' | 'dim';

/** One line for "how fresh is my data": counts per tone and the worst one. */
export function freshnessSummary(tones: FreshTone[]): { fresh: number; amber: number; red: number; unknown: number; worst: FreshTone; text: string } {
  const c = { fresh: 0, amber: 0, red: 0, unknown: 0 };
  for (const t of tones) { if (t === 'dim') c.unknown++; else c[t]++; }
  const worst: FreshTone = c.red ? 'red' : c.amber ? 'amber' : c.fresh ? 'fresh' : 'dim';
  const parts: string[] = [];
  if (c.fresh) parts.push(`${c.fresh} fresh`);
  if (c.amber) parts.push(`${c.amber} ageing`);
  if (c.red) parts.push(`${c.red} stale`);
  if (c.unknown) parts.push(`${c.unknown} unknown`);
  return { ...c, worst, text: parts.length ? parts.join(' · ') : 'not checked yet' };
}
