'use client';
// zzz1054 — "Create alert on …" dialog, modelled on TradingView's: target (one ticker or a whole list), conditions (AND,
// "+ Add condition"), interval, trigger, session, expiration, message, notifications. White / light, plain English.
// Saving waits for the server's answer: the dialog closes only when the alert is really saved.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  COND_TYPES, MA_LENGTHS, DEFAULT_MESSAGE, DEFAULT_EXPIRY_DAYS, condLabel, valueRange, targetKindLabel, toMid, parseMid, isSignalCond,
  type AlertCondition, type AlertTarget, type CondType, type PriceAlert, type TargetKind, type AlertInput, type PatternTf,
} from '@/lib/alerts/types';
import { renderMessage } from '@/lib/alerts/trigger';
import { createAlertApi, updateAlertApi, loadChannels } from '@/lib/alerts/client';
import { COND_GROUPS, condName, condHelp, ALERT_TEMPLATES, tickerFormFrom, tickerFormInput, tickerFormMarket, tickerFormMid, exchangeBadge, trapFocusTarget, type TickerForm } from '@/lib/alerts/dialog-meta';
import { pushOnThisDevice } from '@/lib/push-client';

export interface ChartListOption { id: string; name: string; count: number }
export interface CreateAlertDialogProps {
  onClose: () => void;
  onSaved?: (a: PriceAlert) => void;
  /** pre-selected target (a list, or one ticker) */
  initialTarget?: AlertTarget;
  initialConditions?: AlertCondition[];
  /** the /charts watchlists, so a chart list can be picked */
  chartLists?: ChartListOption[];
  /** the ticker on screen (offered as "This ticker") */
  currentTicker?: { m: 'IN' | 'US'; t: string; x?: string } | null;
  /** edit an existing alert */
  editing?: PriceAlert | null;
}

// zzz1061 — conditions grouped as the owner asked; the app's own signals (Stage Analysis, Cheat Entry, setups, accumulation,
// results) sit next to the price conditions. The groups, names, help lines and templates live in lib/alerts/dialog-meta.ts.
const TYPE_GROUPS = COND_GROUPS;
const DEFAULT_VALUE: Partial<Record<CondType, number>> = {
  move_up_pct: 1, move_down_pct: 1, gap_up: 3, gap_down: 3, rel_volume: 2, rsi_cross_up: 70, rsi_cross_down: 30, near_52w_high: 5,
  stage_to: 2, sata_cross_up: 7, sata_cross_down: 4, pattern_near_pivot: 5, rs_rating: 80,
};
const UNIT: Partial<Record<CondType, string>> = { move_up_pct: '%', move_down_pct: '%', gap_up: '%', gap_down: '%', rel_volume: '×', near_52w_high: '%', pattern_near_pivot: '% under the pivot' };

function defaultCond(type: CondType): AlertCondition {
  const c: AlertCondition = { type };
  if(type==='trendline_cross_up'||type==='trendline_cross_down')c.trendline={d0:'',d1:'',p0:NaN,p1:NaN,scale:'linear'};
  if (valueRange(type)) c.value = DEFAULT_VALUE[type];
  if (type === 'move_up_pct' || type === 'move_down_pct') c.bars = 1;
  if (type.startsWith('ma_')) { c.ma = 'SMA'; c.len = 50; }
  if (type === 'pattern_breakout' || type === 'pattern_near_pivot') c.tf = 'D';
  return c;
}
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const targetValue = (t: AlertTarget) => (t.kind === 'chart-list' ? `chart-list:${t.id}` : t.kind);

const CSS = `
.mcpa-back{position:fixed;inset:0;background:rgba(15,23,42,.35);z-index:1000;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow:auto}
.mcpa{background:var(--mc-bg-1);color:var(--mc-text-0);border-radius:12px;width:100%;max-width:560px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-size:14px}
.mcpa h2{margin:0;font-size:17px;font-weight:700}
.mcpa-head{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid var(--mc-border-1)}
.mcpa-body{padding:16px 20px;display:grid;gap:14px}
.mcpa-row{display:grid;grid-template-columns:120px 1fr;gap:10px;align-items:start}
.mcpa-row>label,.mcpa-lab{color:var(--mc-text-2);font-weight:600;padding-top:7px}
.mcpa input,.mcpa select,.mcpa textarea{border:1px solid var(--mc-border-2);border-radius:8px;padding:6px 8px;font-size:14px;background:var(--mc-bg-1);color:var(--mc-text-0);min-width:0}
.mcpa input:focus,.mcpa select:focus,.mcpa textarea:focus{outline:2px solid #2563eb;outline-offset:0;border-color:#2563eb}
.mcpa-cond{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px;border:1px solid var(--mc-border-1);border-radius:8px;background:var(--mc-bg-2)}
.mcpa-cond select{max-width:100%}
.mcpa-num{width:90px}
.mcpa-x{border:none;background:none;color:var(--mc-text-3);cursor:pointer;font-size:16px;margin-left:auto}
.mcpa-link{border:none;background:none;color:#2563eb;cursor:pointer;font-weight:600;padding:4px 0;text-align:left}
.mcpa-seg{display:inline-flex;border:1px solid var(--mc-border-2);border-radius:8px;overflow:hidden;flex-wrap:wrap}
.mcpa-seg button{border:none;background:var(--mc-bg-1);padding:6px 10px;cursor:pointer;color:var(--mc-text-1);font-size:13px}
.mcpa-seg button[aria-pressed=true]{background:#2563eb;color:#fff}
.mcpa-hint{color:var(--mc-text-3);font-size:12px;line-height:1.4}
.mcpa-checks{display:flex;flex-wrap:wrap;gap:12px}
.mcpa-checks label{display:flex;gap:6px;align-items:center;color:var(--mc-text-0);font-weight:500}
.mcpa-foot{display:flex;justify-content:flex-end;gap:8px;padding:14px 20px;border-top:1px solid var(--mc-border-1);align-items:center}
.mcpa-btn{border:1px solid var(--mc-border-2);background:var(--mc-bg-1);color:var(--mc-text-0);border-radius:8px;padding:8px 14px;cursor:pointer;font-weight:600}
.mcpa-btn.pri{background:#2563eb;border-color:#2563eb;color:#fff}
.mcpa-btn:disabled{opacity:.6;cursor:default}
.mcpa-err{color:#b91c1c;font-size:13px;margin-right:auto}
.mcpa-desc{flex-basis:100%;color:var(--mc-text-2);font-size:12px;line-height:1.4}
.mcpa-desc i{color:var(--mc-text-3)}
.mcpa-tpl{display:flex;flex-wrap:wrap;gap:6px;padding-bottom:10px;border-bottom:1px solid var(--mc-border-1)}
.mcpa-chip{border:1px solid #bfdbfe;background:#eff6ff;color:#1d4ed8;border-radius:999px;padding:5px 10px;cursor:pointer;font-size:12px;font-weight:600}
.mcpa-chip:hover{background:#dbeafe}
.mcpa-prev{background:var(--mc-bg-2);border-radius:6px;padding:6px 8px;font-size:12px;color:var(--mc-text-1)}
.mcpa-badge{display:inline-block;border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:6px;padding:2px 7px;font-size:11px;font-weight:800;letter-spacing:.3px}
@media (max-width:520px){
  .mcpa-row{grid-template-columns:1fr}.mcpa-row>label{padding-top:0}
  .mcpa-back{padding:0;align-items:stretch}
  .mcpa{max-width:none;min-height:100%;border-radius:0;display:flex;flex-direction:column}
  .mcpa-head{position:sticky;top:0;background:var(--mc-bg-1);z-index:1;padding:12px 14px}
  .mcpa-body{padding:12px 14px;flex:1}
  .mcpa-foot{position:sticky;bottom:0;background:var(--mc-bg-1);padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));flex-wrap:wrap}
  .mcpa-foot .mcpa-btn{flex:1;min-height:44px}
  .mcpa-err{flex-basis:100%}
  .mcpa input,.mcpa select,.mcpa textarea{font-size:16px}
  .mcpa-cond select{flex:1 1 100%}
}
`;

export default function CreateAlertDialog({ onClose, onSaved, initialTarget, initialConditions, chartLists = [], currentTicker, editing }: CreateAlertDialogProps) {
  const curMid = currentTicker ? toMid(currentTicker.m, currentTicker.t, currentTicker.x) : null;
  const startTarget: AlertTarget = editing?.target || initialTarget || (curMid ? { kind: 'ticker', id: curMid } : chartLists[0] ? { kind: 'chart-list', id: chartLists[0].id, label: chartLists[0].name } : { kind: 'watchlist' });
  const [target, setTarget] = useState<AlertTarget>(startTarget);
  // zzz1064 (A04): one state for market + ticker + exchange, so a BSE pick stays BSE through edit and save
  const [tform, setTform] = useState<TickerForm>(() => tickerFormFrom(startTarget, currentTicker));
  const tickerText = tform.ticker;
  const tickerMkt = tform.market;
  const [conds, setConds] = useState<AlertCondition[]>(editing?.conditions || initialConditions || [defaultCond('move_up_pct')]);
  const [interval, setInterval_] = useState<'D' | 'W'>(editing?.interval || 'D');
  const [trigger, setTrigger] = useState(editing?.trigger || 'per_bar');
  const [session, setSession] = useState(editing?.session || 'regular');
  const [openEnded, setOpenEnded] = useState(editing ? editing.expiresAt == null : false);
  const [expiry, setExpiry] = useState(() => editing?.expiresAt ? editing.expiresAt.slice(0, 10) : ymd(new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 86_400_000)));
  const [message, setMessage] = useState(editing?.message || DEFAULT_MESSAGE);
  const [name, setName] = useState(editing?.name || '');
  // zzz1064 — `push` (phone notifications): missing on older alerts = on. A NEW alert ticks it when this device has push on.
  const [notify, setNotify] = useState<PriceAlert['notify'] & { push?: boolean }>(() => (editing?.notify
    ? { ...editing.notify, push: (editing.notify as { push?: boolean }).push !== false }
    : { app: true as const, toast: true, browser: false, telegram: false, email: false, push: pushOnThisDevice() }));
  const dialogRef = useRef<HTMLDivElement>(null);
  const [channels, setChannels] = useState<{ telegram: boolean; email: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // zzz1062 — a NEW alert ticks Telegram / email by default when that channel is set up on the server (edits keep their choice).
  useEffect(() => {
    void loadChannels().then((c) => {
      setChannels(c);
      if (c && !editing) setNotify((n) => ({ ...n, telegram: n.telegram || c.telegram, email: n.email || c.email }));
    });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // zzz1064 — keyboard: Esc closes, Tab stays inside the dialog, focus goes back to the button that opened it.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const onClose = () => closeRef.current();
    const opener = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const box = dialogRef.current;
    const focusables = () => (box ? Array.from(box.querySelectorAll<HTMLElement>('button:not([disabled]),select:not([disabled]),input:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null || el === document.activeElement) : []);
    const first = box?.querySelector<HTMLElement>('#mcpa-target') || focusables()[0];
    try { first?.focus(); } catch { /* ignore */ }
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const items = focusables();
      const next = trapFocusTarget(items, document.activeElement as HTMLElement | null, e.shiftKey);
      if (next) { e.preventDefault(); next.focus(); }
    };
    window.addEventListener('keydown', k);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', k);
      document.body.style.overflow = prevOverflow;
      try { if (opener && document.contains(opener)) opener.focus(); } catch { /* ignore */ }
    };
  }, []);

  const effectiveTarget: AlertTarget | null = useMemo(() => {
    if (target.kind !== 'ticker') return target;
    const mid = tickerFormMid(tform);
    return mid ? { kind: 'ticker', id: mid, label: parseMid(mid)?.ticker } : null;
  }, [target, tform]);

  const condText = conds.map((c) => condLabel(c, interval)).join(' and ');
  const previewTicker = effectiveTarget?.kind === 'ticker' ? parseMid(effectiveTarget.id)?.ticker || 'HAL' : 'HAL';
  const preview = renderMessage(message, { ticker: previewTicker, name: null, price: null, change: null, condition: condText, list: effectiveTarget?.kind === 'ticker' ? null : effectiveTarget?.label || targetKindLabel(target.kind), time: new Date(), interval, exchange: tickerMkt === 'US' ? 'US' : tform.exchange, market: tickerMkt });

  const onTargetChange = (v: string) => {
    if (v.startsWith('chart-list:')) { const id = v.slice(11); setTarget({ kind: 'chart-list', id, label: chartLists.find((l) => l.id === id)?.name }); }
    else setTarget({ kind: v as TargetKind, label: targetKindLabel(v as TargetKind) });
  };
  const patch = (i: number, p: Partial<AlertCondition>) => setConds((cs) => cs.map((c, k) => (k === i ? { ...c, ...p } : c)));

  const applyTemplate = (id: string) => {
    const t = ALERT_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setConds(t.conditions.map((c) => ({ ...c })));
    setTrigger('per_bar');
    setInterval_('D');
    setName('');
    // "on my list": leave a chosen list as it is; from a blank one-ticker start, switch to the first chart watchlist
    if (target.kind === 'ticker' && !tickerText && chartLists[0]) setTarget({ kind: 'chart-list', id: chartLists[0].id, label: chartLists[0].name });
  };

  async function save() {
    setErr(null);
    if (!effectiveTarget) { setErr('Enter a valid ticker (India: NSE symbol or BSE code; USA: symbol).'); return; }
    const input: AlertInput = {
      name: name.trim(), target: effectiveTarget, conditions: conds, interval, trigger, session,
      expiresAt: openEnded ? null : new Date(`${expiry}T23:59:00`).toISOString(), message, notify,
    };
    setSaving(true);
    const r = editing ? await updateAlertApi(editing.id, editing.version, input) : await createAlertApi(input);
    setSaving(false);
    if (!r.ok || !r.alert) {
      setErr(r.conflict ? 'This alert was changed in another tab — close and reopen it, then save again.' : r.error || 'Not saved.');
      return;
    }
    onSaved?.(r.alert);
    onClose();
  }

  const askBrowser = async (on: boolean) => {
    if (on && typeof Notification !== 'undefined' && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* ignore */ } }
    setNotify((n) => ({ ...n, browser: on }));
  };

  return (
    <div className="mcpa-back" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{CSS}</style>
      <div className="mcpa" role="dialog" aria-modal="true" aria-labelledby="mcpa-title" ref={dialogRef}>
        <div className="mcpa-head">
          <h2 id="mcpa-title">{editing ? 'Edit alert' : 'Create alert'}</h2>
          <button type="button" className="mcpa-x" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="mcpa-body">
          {!editing && (
            <div className="mcpa-tpl" role="group" aria-label="Quick templates">
              <span className="mcpa-hint" style={{ width: '100%' }}>Quick start — sets the condition; then pick your list under &ldquo;Create alert on&rdquo;:</span>
              {ALERT_TEMPLATES.map((t) => (
                <button key={t.id} type="button" className="mcpa-chip" title={t.help} onClick={() => applyTemplate(t.id)}>{t.label}</button>
              ))}
            </div>
          )}
          <div className="mcpa-row">
            <label htmlFor="mcpa-target">Create alert on</label>
            <div style={{ display: 'grid', gap: 6 }}>
              <select id="mcpa-target" value={targetValue(target)} onChange={(e) => onTargetChange(e.target.value)}>
                <option value="ticker">One ticker{curMid ? ` (${currentTicker!.t})` : ''}</option>
                {chartLists.length > 0 && <optgroup label="Chart watchlists">{chartLists.map((l) => <option key={l.id} value={`chart-list:${l.id}`}>{l.name} ({l.count})</option>)}</optgroup>}
                <optgroup label="Other lists">
                  {(['watchlist', 'book-in', 'book-us', 'cb-in', 'cb-us'] as TargetKind[]).map((k) => <option key={k} value={k}>{targetKindLabel(k)}</option>)}
                </optgroup>
              </select>
              {target.kind === 'ticker' ? (
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <select aria-label="Market" value={tickerMkt} onChange={(e) => setTform((f) => tickerFormMarket(f, e.target.value as 'IN' | 'US'))}><option value="IN">India</option><option value="US">USA</option></select>
                    {tickerMkt === 'IN' && (
                      <div className="mcpa-seg" role="group" aria-label="Exchange">
                        <button type="button" aria-pressed={tform.exchange === 'NSE'} onClick={() => setTform((f) => ({ ...f, exchange: 'NSE' }))}>NSE</button>
                        <button type="button" aria-pressed={tform.exchange === 'BSE'} onClick={() => setTform((f) => ({ ...f, exchange: 'BSE' }))}>BSE</button>
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input aria-label="Ticker" value={tickerText} onChange={(e) => setTform((f) => tickerFormInput(f, e.target.value))} placeholder={tickerMkt === 'IN' ? (tform.exchange === 'BSE' ? 'TATVA or 543262' : 'HAL') : 'NVDA'} style={{ flex: 1 }} />
                    <span className="mcpa-badge" title="The exchange this alert uses">{exchangeBadge(tform)}</span>
                  </div>
                  {effectiveTarget?.kind === 'ticker' && effectiveTarget.id && <span className="mcpa-hint">Saved as {effectiveTarget.id.replace(/^IN:BSE:/, 'BSE: ').replace(/^IN:/, 'NSE: ').replace(/^US:/, 'USA: ')}</span>}
                </div>
              ) : (
                <span className="mcpa-hint">A list alert follows the list as it is at each check: tickers you add later are watched too, removed ones stop.</span>
              )}
            </div>
          </div>

          <div className="mcpa-row">
            <span className="mcpa-lab">Condition{conds.length > 1 ? 's (all)' : ''}</span>
            <div style={{ display: 'grid', gap: 6 }}>
              {conds.map((c, i) => {
                const range = valueRange(c.type);
                return (
                  <div className="mcpa-cond" key={i}>
                    <select aria-label={`Condition ${i + 1}`} value={c.type} onChange={(e) => setConds((cs) => cs.map((x, k) => (k === i ? defaultCond(e.target.value as CondType) : x)))}>
                      {TYPE_GROUPS.map((g) => <optgroup key={g.label} label={g.label}>{g.types.filter((t) => COND_TYPES.includes(t)).map((t) => <option key={t} value={t}>{condName(t)}</option>)}</optgroup>)}
                    </select>
                    {c.trendline && <div style={{display:'grid',gap:6,width:'100%'}}>
                      <label>First daily candle <input type="date" value={c.trendline.d0} onChange={e=>patch(i,{trendline:{...c.trendline!,d0:e.target.value}})}/></label>
                      <label>First price <input aria-label="First anchor price" type="number" min="0.0001" step="any" value={Number.isFinite(c.trendline.p0)?c.trendline.p0:''} onChange={e=>patch(i,{trendline:{...c.trendline!,p0:e.target.value===''?NaN:Number(e.target.value)}})}/></label>
                      <label>Second daily candle <input type="date" value={c.trendline.d1} onChange={e=>patch(i,{trendline:{...c.trendline!,d1:e.target.value}})}/></label>
                      <label>Second price <input aria-label="Second anchor price" type="number" min="0.0001" step="any" value={Number.isFinite(c.trendline.p1)?c.trendline.p1:''} onChange={e=>patch(i,{trendline:{...c.trendline!,p1:e.target.value===''?NaN:Number(e.target.value)}})}/></label>
                      <label>Scale <select value={c.trendline.scale} onChange={e=>patch(i,{trendline:{...c.trendline!,scale:e.target.value==='log'?'log':'linear'}})}><option value="linear">Linear</option><option value="log">Logarithmic</option></select></label>
                      <small>Use the exact dates and prices of two daily chart candles. A manual line is fixed, not a recalculated auto-trendline. Use Daily interval and a single ticker.</small>
                    </div>}
                    {(c.type === 'pattern_breakout' || c.type === 'pattern_near_pivot') && (
                      <select aria-label="Pattern timeframe" value={c.tf ?? 'D'} onChange={(e) => patch(i, { tf: e.target.value as PatternTf })}>
                        <option value="D">daily</option><option value="W">weekly</option><option value="M">monthly</option>
                      </select>
                    )}
                    {c.type.startsWith('ma_') && (<>
                      <select aria-label="Average type" value={c.ma} onChange={(e) => patch(i, { ma: e.target.value as 'SMA' | 'EMA' })}><option>SMA</option><option>EMA</option></select>
                      <select aria-label="Average length" value={c.len} onChange={(e) => patch(i, { len: Number(e.target.value) as AlertCondition['len'] })}>{MA_LENGTHS.map((n) => <option key={n} value={n}>{n}</option>)}</select>
                    </>)}
                    {range && (<span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <input className="mcpa-num" type="number" inputMode="decimal" step="any" min={range[0]} max={range[1]} aria-label="Value" value={c.value ?? ''} onChange={(e) => patch(i, { value: e.target.value === '' ? undefined : Number(e.target.value) })} />
                      {UNIT[c.type] && <span>{UNIT[c.type]}</span>}
                    </span>)}
                    {(c.type === 'move_up_pct' || c.type === 'move_down_pct') && (<span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      in <input className="mcpa-num" style={{ width: 60 }} type="number" min={1} max={50} step={1} aria-label="Bars" value={c.bars ?? 1} onChange={(e) => patch(i, { bars: Math.max(1, Math.round(Number(e.target.value) || 1)) })} /> {interval === 'W' ? 'week(s)' : 'bar(s)'}
                    </span>)}
                    {conds.length > 1 && <button type="button" className="mcpa-x" aria-label={`Remove condition ${i + 1}`} onClick={() => setConds((cs) => cs.filter((_, k) => k !== i))}>✕</button>}
                    <span className="mcpa-desc">{condHelp(c.type).desc} <i>{condHelp(c.type).updates}</i></span>
                  </div>
                );
              })}
              {conds.length < 5 && <button type="button" className="mcpa-link" onClick={() => setConds((cs) => [...cs, defaultCond('price_above')])}>+ Add condition</button>}
              <span className="mcpa-hint">{condText}. Moving averages, RSI, 52-week and volume use daily bars with today&apos;s live price as the current bar. &ldquo;1 bar&rdquo; on 1 day = since the previous close.</span>
              {conds.some(isSignalCond) && (
                <span className="mcpa-hint">Stage, setup, accumulation and results conditions fire when the signal <b>appears</b> (false → true since the previous reading) — never just because it was already true when you created the alert. Each change fires once; any other conditions must hold in the same {interval === 'W' ? 'week' : 'day'}. Checked while the market is open.</span>
              )}
            </div>
          </div>

          <div className="mcpa-row">
            <span className="mcpa-lab">Interval</span>
            <div className="mcpa-seg" role="group" aria-label="Interval">
              <button type="button" aria-pressed={interval === 'D'} onClick={() => setInterval_('D')}>1 day</button>
              <button type="button" aria-pressed={interval === 'W'} onClick={() => setInterval_('W')}>1 week</button>
            </div>
          </div>
          <div className="mcpa-row">
            <span className="mcpa-lab">Trigger</span>
            <div style={{ display: 'grid', gap: 4 }}>
              <div className="mcpa-seg" role="group" aria-label="Trigger">
                <button type="button" aria-pressed={trigger === 'once'} onClick={() => setTrigger('once')}>Only once</button>
                <button type="button" aria-pressed={trigger === 'per_bar'} onClick={() => setTrigger('per_bar')}>Once per bar</button>
                <button type="button" aria-pressed={trigger === 'per_minute'} onClick={() => setTrigger('per_minute')}>Once per minute</button>
              </div>
              <span className="mcpa-hint">Counted per ticker. {trigger === 'once' ? 'Each ticker fires once; a one-ticker alert then stops.' : trigger === 'per_bar' ? `At most once per ${interval === 'W' ? 'week' : 'day'} per ticker.` : 'At most once a minute per ticker while it stays true.'}</span>
            </div>
          </div>
          <div className="mcpa-row">
            <span className="mcpa-lab">Session</span>
            <div style={{ display: 'grid', gap: 4 }}>
              <div className="mcpa-seg" role="group" aria-label="Session">
                <button type="button" aria-pressed={session === 'regular'} onClick={() => setSession('regular')}>Regular</button>
                <button type="button" aria-pressed={session === 'extended'} onClick={() => setSession('extended')}>Extended</button>
              </div>
              <span className="mcpa-hint">Regular: NSE 09:15–15:30 IST, US 09:30–16:00 New York. Extended: NSE 09:00–16:00, US 04:00–20:00 (pre / after-hours prices). Exchange holidays are skipped.</span>
            </div>
          </div>
          <div className="mcpa-row">
            <label htmlFor="mcpa-exp">Expiration</label>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input id="mcpa-exp" type="date" value={expiry} disabled={openEnded} min={ymd(new Date())} onChange={(e) => setExpiry(e.target.value)} />
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 500 }}><input type="checkbox" checked={openEnded} onChange={(e) => setOpenEnded(e.target.checked)} /> Open-ended</label>
            </div>
          </div>
          <div className="mcpa-row">
            <label htmlFor="mcpa-name">Name</label>
            <input id="mcpa-name" value={name} maxLength={80} placeholder="(optional — made from the target and conditions)" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="mcpa-row">
            <label htmlFor="mcpa-msg">Message</label>
            <div style={{ display: 'grid', gap: 4 }}>
              <textarea id="mcpa-msg" rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
              <span className="mcpa-hint">Placeholders: {'{{ticker}} {{name}} {{price}} {{change}} {{condition}} {{list}} {{time}} {{interval}} {{exchange}}'}</span>
              <span className="mcpa-prev" aria-label="Message preview">{preview}</span>
            </div>
          </div>
          <div className="mcpa-row">
            <span className="mcpa-lab">Notifications</span>
            <div style={{ display: 'grid', gap: 4 }}>
              <div className="mcpa-checks">
                <label><input type="checkbox" checked disabled /> In app</label>
                <label><input type="checkbox" checked={notify.toast} onChange={(e) => setNotify((n) => ({ ...n, toast: e.target.checked }))} /> Toast</label>
                <label><input type="checkbox" checked={notify.browser} onChange={(e) => void askBrowser(e.target.checked)} /> Browser</label>
                <label><input type="checkbox" checked={notify.telegram} onChange={(e) => setNotify((n) => ({ ...n, telegram: e.target.checked }))} /> Telegram</label>
                <label><input type="checkbox" checked={notify.email} onChange={(e) => setNotify((n) => ({ ...n, email: e.target.checked }))} /> Email</label>
                <label title="Phone notifications on every device where you turned them on (Price alerts page → Phone notifications)"><input type="checkbox" checked={notify.push !== false} onChange={(e) => setNotify((n) => ({ ...n, push: e.target.checked }))} /> 📱 Phone</label>
              </div>
              {notify.push !== false && !pushOnThisDevice() && <span className="mcpa-hint">Phone notifications go to devices where you turned them on — open Price alerts → Phone notifications on your phone once.</span>}
              {channels && ((notify.telegram && !channels.telegram) || (notify.email && !channels.email)) && (
                <span className="mcpa-hint" style={{ color: '#b45309' }}>{[notify.telegram && !channels.telegram ? 'Telegram' : '', notify.email && !channels.email ? 'Email' : ''].filter(Boolean).join(' and ')} is not set up on the server yet — the alert still shows in the app.</span>
              )}
              <span className="mcpa-hint">Toast and browser notifications appear while a Market Cockpit tab is open; Phone, Telegram and email work with the app closed.</span>
            </div>
          </div>
        </div>
        <div className="mcpa-foot">
          {err && <span className="mcpa-err" role="alert">{err}</span>}
          <button type="button" className="mcpa-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="mcpa-btn pri" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : editing ? 'Save' : 'Create'}</button>
        </div>
      </div>
    </div>
  );
}
