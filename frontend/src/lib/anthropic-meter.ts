// ═══════════════════════════════════════════════════════════════════════════
// THE MODEL METER — one wrapper, two providers.                (zzz747, zzz750)
//
// Every model call in this codebase goes through `anthropicMessages()`. The
// name is historical: the callers speak Anthropic's Messages shape (system,
// messages, tools with input_schema, forced tool_choice) and read Anthropic's
// response shape (content blocks, usage, stop_reason). zzz750 adds OpenAI as
// a provider BEHIND that shape: the request is translated to Chat Completions
// on the way out and the answer translated back on the way in, so the eight
// callers, their prompts, tool schemas, quote gates and tests are untouched.
//
//   AI_PROVIDER=openai | anthropic   (default: openai when OPENAI_API_KEY is
//                                     set, else anthropic)
//   OPENAI_MODEL                     (default gpt-5-mini; every caller's
//                                     Claude model id maps to this one)
//   OPENAI_REASONING_EFFORT          (default minimal — these are extraction
//                                     calls, not essays)
//
// It does three things the raw fetch did not:
//
//   1. RECORDS what each call actually cost, from the API's own `usage`
//      block (input/output/cache tokens) priced with the table below — not an
//      estimate from character counts. Spend is kept per calendar month, per
//      feature, in KV, so /system-status can show "this month: $X, of which
//      gainers $a, catalysts $b, …".
//
//   2. Reserve usage before dispatch, including retries. The active cap
//      is AI_MONTHLY_CAP_USD with ANTHROPIC_MONTHLY_CAP_USD as a legacy
//      fallback. ai-quotas adds daily, feature, request and token limits.
//      Refuse paid work if accounting or the workload controls are down.
//
//   3. Read provider keys server-side. The sharded ledger supports reporting.
//      Missing provider usage leaves the estimated reservation outstanding.
//
// Pricing is per million tokens in USD, from Anthropic's public price list.
// Update the table when prices change; the version tag makes old months'
// figures comparable.
// ═══════════════════════════════════════════════════════════════════════════

import { withUntrustedRule } from './ai-fence';
import { budgetSummary, quotaRules, validCounters, type AiBudgetStatus } from './ai-quotas';
import { kvGet, kvGetStrict, kvSet, isRedisAvailable, kvIncrByFloat } from '@/lib/kv';
import { toStrictSchema } from './ai-schemas';
import type { AiRunOutcome } from './ai-runs';
import { reserveBudget, settleBudget, type Reservation } from './ai-budget';
export type { Reservation } from './ai-budget';

// zzz978b — a key pasted with a space, a line break or quote marks around it is rejected by the provider as invalid.
// Clean both keys once, before anything reads them. The value itself is never logged.
export function cleanKeyValue(v: string | undefined): string | undefined {
  if (typeof v !== 'string') return v;
  const c = v.replace(/[\u200B-\u200D\uFEFF]/g, '').trim().replace(/^["'`]+|["'`]+$/g, '').trim().replace(/^(?:ANTHROPIC_API_KEY|OPENAI_API_KEY)\s*=\s*/i, '').trim();
  return c;
}
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] as const) {
  const v = process.env[k];
  const c = cleanKeyValue(v);
  if (v && c !== v) process.env[k] = c;
}
/** What the Anthropic key looks like, without revealing it: its length and whether it has the usual sk-ant- start. */
export function anthropicKeyShape(): string {
  const k = process.env.ANTHROPIC_API_KEY || '';
  if (!k) return 'no key set';
  return `${k.length} characters, ${/^sk-ant-/.test(k) ? 'starts with sk-ant- as an Anthropic key should' : 'does NOT start with sk-ant- (not an Anthropic API key?)'}`;
}

export const METER_VERSION = 'v1';

/** USD per million tokens. */
export const PRICING: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-haiku-4-5':  { input: 1,    output: 5,    cacheRead: 0.10,  cacheWrite: 1.25 },
  'claude-sonnet-4-5': { input: 3,    output: 15,   cacheRead: 0.30,  cacheWrite: 3.75 },
  'claude-opus-4-1':   { input: 15,   output: 75,   cacheRead: 1.50,  cacheWrite: 18.75 },
  // OpenAI (per M tokens; cached input is billed at the cacheRead rate,
  // there is no cache-write premium). Verify against the pricing page.
  'gpt-5-nano':        { input: 0.05, output: 0.40, cacheRead: 0.005, cacheWrite: 0.05 },
  'gpt-5-mini':        { input: 0.25, output: 2.00, cacheRead: 0.025, cacheWrite: 0.25 },
  'gpt-5':             { input: 1.25, output: 10,   cacheRead: 0.125, cacheWrite: 1.25 },
  // zzz1182 — GPT-6 family (owner, 26 Oct 2026: "gpt-6.1-terra $1 in / $0.05 cached / $5 out"). The stronger pass uses it
  // instead of gpt-5 (cheaper and stronger); routine calls stay on gpt-5-mini, which is cheaper still. Verify on the pricing page.
  'gpt-6.1-terra':     { input: 1,    output: 5,    cacheRead: 0.05,  cacheWrite: 1 },
  'gpt-4.1-nano':      { input: 0.10, output: 0.40, cacheRead: 0.025, cacheWrite: 0.10 },
  'gpt-4.1-mini':      { input: 0.40, output: 1.60, cacheRead: 0.10,  cacheWrite: 0.40 },
  'gpt-4.1':           { input: 2,    output: 8,    cacheRead: 0.50,  cacheWrite: 2 },
  'gpt-4o-mini':       { input: 0.15, output: 0.60, cacheRead: 0.075, cacheWrite: 0.15 },
  // zzz1051 — document search embeddings (input only)
  'text-embedding-3-small': { input: 0.02, output: 0, cacheRead: 0, cacheWrite: 0 },
};

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/** Price table row for a model id like `claude-haiku-4-5-20251001`. */
export function pricingFor(model: string) {
  const m = String(model || '').toLowerCase();
  const key = Object.keys(PRICING).filter((k) => m.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return key ? PRICING[key] : null;
}

/** zzz1182 — an OpenAI / Anthropic model the table does not know is charged at a deliberately HIGH rate, never 0: an
 *  unpriced model (a new OPENAI_MODEL set in the host) must still count against the daily and monthly caps. */
const UNKNOWN_MODEL_RATE = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3 };

/** Cost of one call in USD from its usage block. An unknown gpt-* / claude-* model is charged at a high fallback rate. */
export function costOf(model: string, u: Usage | null | undefined): number {
  const p = pricingFor(model) || (/^(?:gpt-|o\d|claude-)/i.test(String(model || '')) ? UNKNOWN_MODEL_RATE : null);
  if (!p || !u) return 0;
  const n = (x: any) => (Number.isFinite(Number(x)) && Number(x)>0 ? Number(x) : 0);
  return (
    (n(u.input_tokens) * p.input +
      n(u.output_tokens) * p.output +
      n(u.cache_read_input_tokens) * p.cacheRead +
      n(u.cache_creation_input_tokens) * p.cacheWrite) / 1_000_000
  );
}

export interface FeatureSpend {
  calls: number;
  blocked: number;
  /** Calls the API refused (4xx/5xx) or that did not answer. Not billed. */
  failed: number;
  input_tokens: number;
  output_tokens: number;
  usd: number;
  last_at: string | null;
  last_error: { at: string; status: number; message: string } | null;
  /** zzz1050: answers that came back without the forced tool / schema the call asked for (counted, never hidden). Absent on older ledgers. */
  schema_failures?: number;
}

export interface SpendLedger {
  month: string;
  total_usd: number;
  calls: number;
  blocked: number;
  failed: number;
  unrecorded: number;
  by_feature: Record<string, FeatureSpend>;
  updated_at: string | null;
  /** The most recent refusal from the API, whatever the feature. */
  last_error: { at: string; status: number; message: string; feature: string } | null;
  /** zzz1153: the most recent answered call (any feature) — tells "the provider stopped answering" apart from an old error */
  last_ok_at?: string | null;
  /** zzz1050: answers without the forced tool / schema, all features. Absent on older ledgers. */
  schema_failures?: number;
}

export const SHARDS = 8;
export const monthOf = (d = new Date()) => d.toISOString().slice(0, 7);
export const shardKey = (month: string, shard: number) => `anthropic:spend:${METER_VERSION}:${month}:${shard}`;

export function emptyLedger(month: string): SpendLedger {
  return { month, total_usd: 0, calls: 0, blocked: 0, failed: 0, unrecorded: 0, by_feature: {}, updated_at: null, last_error: null };
}

const emptyFeature = (): FeatureSpend => ({ calls: 0, blocked: 0, failed: 0, input_tokens: 0, output_tokens: 0, usd: 0, last_at: null, last_error: null });

/** Pure: fold one call into a ledger. `failure` = the API refused or did not answer. */
export function applyCall(l: SpendLedger, feature: string, usd: number, u: Usage | null, at: string, blocked = false, failure?: { status: number; message: string }): SpendLedger {
  const f = l.by_feature[feature] || emptyFeature();
  if (f.failed == null) { f.failed = 0; f.last_error = null; }   // ledgers written before failures were tracked
  if (l.failed == null) { l.failed = 0; l.last_error = null; }
  if (blocked) { f.blocked += 1; l.blocked += 1; }
  else if (failure) {
    f.failed += 1; l.failed += 1;
    f.last_error = { at, status: failure.status, message: failure.message.slice(0, 300) };
    l.last_error = { ...f.last_error, feature };
  } else {
    f.calls += 1; l.calls += 1;
    l.last_ok_at = at;
    f.input_tokens += Number(u?.input_tokens || 0) + Number(u?.cache_read_input_tokens || 0) + Number(u?.cache_creation_input_tokens || 0);
    f.output_tokens += Number(u?.output_tokens || 0);
    f.usd += usd; l.total_usd += usd;
  }
  f.last_at = at;
  l.by_feature[feature] = f;
  l.updated_at = at;
  return l;
}

/** Pure: count one answer that came back without the schema it was asked for (zzz1050). */
export function applySchemaFailure(l: SpendLedger, feature: string, at: string): SpendLedger {
  const f = l.by_feature[feature] || emptyFeature();
  f.schema_failures = (f.schema_failures || 0) + 1;
  l.schema_failures = (l.schema_failures || 0) + 1;
  l.by_feature[feature] = f; l.updated_at = at;
  return l;
}

/** Pure: sum shards into one ledger. */
export function mergeLedgers(month: string, parts: Array<SpendLedger | null>): SpendLedger {
  const out = emptyLedger(month);
  for (const p of parts) {
    if (!p) continue;
    out.total_usd += p.total_usd; out.calls += p.calls; out.blocked += p.blocked; out.failed += p.failed || 0; out.unrecorded += p.unrecorded;
    if (p.schema_failures) out.schema_failures = (out.schema_failures || 0) + p.schema_failures;
    if (p.updated_at && (!out.updated_at || p.updated_at > out.updated_at)) out.updated_at = p.updated_at;
    if (p.last_error && (!out.last_error || p.last_error.at > out.last_error.at)) out.last_error = p.last_error;
    if (p.last_ok_at && (!out.last_ok_at || p.last_ok_at > out.last_ok_at)) out.last_ok_at = p.last_ok_at;
    for (const [k, f] of Object.entries(p.by_feature)) {
      const o = out.by_feature[k] || emptyFeature();
      o.calls += f.calls; o.blocked += f.blocked; o.failed += f.failed || 0; o.input_tokens += f.input_tokens; o.output_tokens += f.output_tokens; o.usd += f.usd;
      if (f.schema_failures) o.schema_failures = (o.schema_failures || 0) + f.schema_failures;
      if (f.last_at && (!o.last_at || f.last_at > o.last_at)) o.last_at = f.last_at;
      if (f.last_error && (!o.last_error || f.last_error.at > o.last_error.at)) o.last_error = f.last_error;
      out.by_feature[k] = o;
    }
  }
  return out;
}

/**
 * zzz1153 — the AI PROVIDER account itself refuses (Anthropic "credit balance is too low", OpenAI enforced spend limit / quota),
 * newer than the last answered call: a plain sentence for the page. Display only — the runs keep trying, so topping up the account
 * is picked up by the next run without any change here. Pure.
 */
export function providerStopNote(l: Pick<SpendLedger, 'last_error' | 'last_ok_at'> | null, provider: string): string | null {
  const e = l?.last_error;
  if (!e || !/credit balance is too low|purchase credits|spend limit|insufficient[_ ]quota|exceeded your current quota|billing/i.test(String(e.message || ''))) return null;
  if (l?.last_ok_at && l.last_ok_at > e.at) return null;
  // zzz1154 — the refusal must come from the provider in use now: after switching Anthropic → OpenAI the old "credit balance is too
  // low" (Anthropic's words) was shown as an OpenAI stop before OpenAI had been asked anything
  const from = /anthropic|credit balance is too low|plans & billing/i.test(String(e.message)) ? 'anthropic' : /openai|spend limit|insufficient[_ ]quota|exceeded your current quota/i.test(String(e.message)) ? 'openai' : null;
  if (from && from !== provider) return null;
  const where = provider === 'openai' ? 'OpenAI (platform.openai.com → Billing / project limits)' : 'Anthropic (console.anthropic.com → Plans & Billing)';
  return `the AI provider account has no credit left — ${where}; since ${String(e.at).slice(0, 16).replace('T', ' ')} UTC every call is refused`;
}

export function monthlyCapUsd(): number {
  const raw=process.env.AI_MONTHLY_CAP_USD || process.env.ANTHROPIC_MONTHLY_CAP_USD;
  if(!raw)return 60;
  const n=Number(raw);
  return Number.isFinite(n)&&n>0?n:0;
}

export type Provider = 'anthropic' | 'openai';
export function provider(): Provider {
  const p = String(process.env.AI_PROVIDER || '').toLowerCase();
  if (p === 'openai' || p === 'anthropic') return p;
  return process.env.OPENAI_API_KEY ? 'openai' : 'anthropic';
}
export const openaiModel = () => process.env.OPENAI_MODEL || 'gpt-5-mini';
/** True when the active provider has a key. Callers ask THIS, never the env. */
export const modelConfigured = () => (provider() === 'openai' ? !!process.env.OPENAI_API_KEY : !!process.env.ANTHROPIC_API_KEY);
/** The env var a human must set for the active provider — for error text. */
export const modelKeyName = () => (provider() === 'openai' ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY');
/** The model that actually answers a call, for records and cards. */
export const activeModel = (requested = 'claude-haiku-4-5-20251001') => (provider() === 'openai' ? openaiModel() : requested);

const SHARD_TTL_S = 400 * 24 * 3600;   // 13 months: last year's months stay comparable

export async function readSpend(month = monthOf()): Promise<SpendLedger> {
  if (!isRedisAvailable()) return emptyLedger(month);
  const parts = await Promise.all(Array.from({ length: SHARDS }, (_, i) => kvGet<SpendLedger>(shardKey(month, i)).catch(() => null)));
  return mergeLedgers(month, parts);
}

async function record(feature: string, usd: number, u: Usage | null, blocked: boolean, failure?: { status: number; message: string }, reservation?: Reservation): Promise<void> {
  if (!isRedisAvailable()) return;
  const month = reservation?.month || monthOf();
  const shard = Math.floor(Math.random() * SHARDS);
  const key = shardKey(month, shard);
  // zzz883: an ATOMIC monthly total next to the per-feature shards — the shards can lose an update when two calls land together,
  // the total cannot, and the spend cap reads the larger of the two
  // Never create a gap between releasing reserved money and recording actual spend. A failed settlement keeps the
  // reservation in place; it does not pretend that accounting succeeded. Unreserved/rollback callers keep legacy accounting.
  if (reservation){
    if(reservation.quotas){
      const tokens=u?usageTokens(u):failure?0:null;
      if(tokens==null)return; // unreadable provider accounting stays reserved
      reservation.quotas.actualTokens=tokens;
    }
    await settleReservation(reservation,usd);
  }
  else if (usd > 0) await kvIncrByFloat(totalKey(month), usd, SHARD_TTL_S).catch(() => null);
  try {
    const cur = (await kvGet<SpendLedger>(key)) || emptyLedger(month);
    await kvSet(key, applyCall(cur, feature, usd, u, new Date().toISOString(), blocked, failure), SHARD_TTL_S);
  } catch {
    // Counted, not hidden: the next successful write carries the miss.
    try {
      const cur = (await kvGet<SpendLedger>(key)) || emptyLedger(month);
      cur.unrecorded += 1;
      await kvSet(key, cur, SHARD_TTL_S);
    } catch { /* KV is down; the call itself already went through */ }
  }
}

/** zzz1050: count an answer that came back without the schema it was asked for — by this meter (forced tool missing) or by a
 *  caller whose own validation refused the answer's shape. Best-effort, like every ledger write. */
export async function noteSchemaFailure(feature: string): Promise<void> {
  if (!isRedisAvailable()) return;
  const key = shardKey(monthOf(), Math.floor(Math.random() * SHARDS));
  try {
    const cur = (await kvGet<SpendLedger>(key)) || emptyLedger(monthOf());
    await kvSet(key, applySchemaFailure(cur, feature, new Date().toISOString()), SHARD_TTL_S);
  } catch { /* KV down: the run record still says schema_fail */ }
}

/** zzz1050: what a call's run record should say about the document it read. `false` = the caller writes its own record. */
export interface RunContext { promptVersion?: string | null; docId?: string | null; ticker?: string | null; batchId?: string | null }
export interface MeterOpts {
  signal?: AbortSignal; apiKey?: string; anthropicOnly?: boolean;
  /** zzz1050: answer with this OpenAI model instead of OPENAI_MODEL (the guidance router's stronger pass). Must be priced. */
  openaiModel?: string;
  /** zzz1050: reasoning effort for this call (default OPENAI_REASONING_EFFORT / minimal) */
  reasoningEffort?: string;
  /** zzz1050: run record context; false = do not write a record here (the caller writes a richer one) */
  run?: RunContext | false;
}

/** Pure: the forced tool's name when the request forces one. */
export const forcedToolName = (body: Pick<MessagesBody, 'tool_choice'>): string | null => (body.tool_choice?.type === 'tool' && body.tool_choice.name ? String(body.tool_choice.name) : null);
/** Pure: true when an Anthropic-shaped answer carries a tool_use block for that tool. */
export const answeredWithTool = (answer: any, name: string): boolean => Array.isArray(answer?.content) && answer.content.some((b: any) => b?.type === 'tool_use' && b?.name === name && b?.input && typeof b.input === 'object');

function track(feature: string, run: MeterOpts['run'], model: string | null, startedAt: Date, usage: Usage | null, usd: number, outcome: AiRunOutcome, error?: string): void {
  if (run === false || feature === 'health-probe') return;
  const ctx = run || {};
  const runRecorder: ((r: RunRecorderInput) => void) | null = (globalThis as any).__mcAiRunRecorder || null;
  if (!runRecorder) return;   // registered by the server at start (instrumentation.ts); never in a browser bundle
  try {
    runRecorder({
      job: feature, model, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(),
      inputTokens: Number(usage?.input_tokens || 0) + Number(usage?.cache_read_input_tokens || 0) + Number(usage?.cache_creation_input_tokens || 0),
      outputTokens: Number(usage?.output_tokens || 0), costUsd: usd, outcome, error: error || null,
      promptVersion: ctx.promptVersion ?? null, docId: ctx.docId ?? null, ticker: ctx.ticker ?? null, batchId: ctx.batchId ?? null,
    });
  } catch { /* best-effort */ }
}
/** zzz1050 — the run-record writer, registered by the server (instrumentation.ts → lib/ai-runs). The meter does not import
 *  lib/ai-runs itself: that module reaches Postgres (pg), and the meter is also bundled into client pages. */
type RunRecorderInput = { job: string; model: string | null; startedAt: string; finishedAt: string; inputTokens: number; outputTokens: number; costUsd: number; outcome: AiRunOutcome; error: string | null; promptVersion: string | null; docId: string | null; ticker: string | null; batchId: string | null };
// zzz1193 — on globalThis: instrumentation and the routes are separate server bundles (a module variable is not shared)
export function setRunRecorder(f: ((r: RunRecorderInput) => void) | null): void { (globalThis as any).__mcAiRunRecorder = f; }

export interface GateResult { allowed: boolean; spent: number; cap: number; message?: string; reservation?: Reservation }

const totalKey = (month: string) => `anthropic:spend-total:${METER_VERSION}:${month}`;
// zzz1197 — cost audit item 5: the gate used to read what was spent and let the call go; ten calls arriving together all saw the
// same remaining allowance. Each metered call now reserves an estimated input cost plus the full output allowance before
// it is sent. Admission reads actual spend and outstanding reservations atomically; settlement exchanges a reservation
// for reported usage atomically. Unknown usage (timeout / unreadable response) stays reserved against that month's budget.
// This is an application estimate, not a provider-enforced dollar limit. If durable accounting fails, new paid work waits.
// Both stores enforce the quotas before dispatch. No environment flag bypasses accounting.
const reservedKey = (month: string) => `anthropic:spend-reserved:${METER_VERSION}:${month}`;
/** Planning estimate, not an exact tokenizer or a provider-enforced spending limit (PDFs/search can add processed input). */
export function estimateCallUsd(model: string, body: { max_tokens?: number; system?: any; messages?: any; tools?: any }): number {
  let chars = 0;
  try { chars = JSON.stringify([body.system ?? '', body.messages ?? [], body.tools ?? []]).length; } catch { chars = 0; }
  return costOf(model, { input_tokens: Math.min(400_000, Math.ceil(chars / 3)), output_tokens: Math.max(0, Number(body.max_tokens) || 4096) });
}
/** Pure: may a reservation stand? `reservedAfter` = the counter after adding this call. */
export function reservationFits(spent: number, reservedAfter: number, cap: number): boolean { return spent + Math.max(0, reservedAfter) <= cap; }
/** Atomically exchanges the reservation for actual usage, once. No response/unknown usage must keep its reservation. */
export async function settleReservation(r: Reservation | undefined, actualUsd = 0): Promise<void> {
  await settleBudget(r, actualUsd, SHARD_TTL_S);
}
async function aiPaused():Promise<boolean>{
  if(typeof window!=='undefined'||process.env.AI_PAUSED==='1')return true;
  try {
    const {optionalPaused}=await import('./ops-controls');
    return await optionalPaused('ai');
  }catch{return true;}
}

/** Owner-only aggregate. Includes in-flight/unknown reservations and never exposes provider errors or prompts. */
export async function aiBudgetStatus():Promise<AiBudgetStatus>{
  const day=new Date().toISOString().slice(0,10),month=day.slice(0,7);
  const unavailable:AiBudgetStatus={state:'unavailable',day,month,metrics:[]};
  const cap=monthlyCapUsd(),q=quotaRules(day,'status',0,0,cap,process.env);
  if(!isRedisAvailable())return unavailable;
  try{
    const [spent,held,counters,paused]=await Promise.all([
      kvGetStrict<number|string>(totalKey(month)),kvGetStrict<number|string>(reservedKey(month)),
      kvGetStrict<Record<string,number>>(q.key),aiPaused(),
    ]);
    const values=[spent,held].map(v=>Number(v??0));
    if(!validCounters(counters??{})||!values.every(v=>Number.isFinite(v)&&v>=0))return unavailable;
    return budgetSummary(day,cap,values[0]+values[1],q,counters??{},paused);
  }catch{return unavailable;}
}

function usageTokens(u:Usage):number|null{
  const values=[u.input_tokens,u.output_tokens,u.cache_read_input_tokens??0,u.cache_creation_input_tokens??0];
  const count=values.reduce<number>((sum,x)=>sum+(x??0),0);
  return values.every(v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)&&Number.isSafeInteger(count)&&count>0?count:null;
}
function hasUsageBlock(u:any):boolean{
  return u!=null&&usageTokens({input_tokens:u.prompt_tokens,output_tokens:u.completion_tokens})!=null
    && (u.prompt_tokens_details?.cached_tokens??0)<=u.prompt_tokens;
}

/** All paid entry points, including fallbacks and retries, pass here before dispatch. */
function paidGate(feature:string,model:string,body:{max_tokens:number;system?:any;messages?:any;tools?:any},searches=0):Promise<GateResult>{
  // Do not mistake a new, more expensive model for an existing prefix.
  // Pinned, dated revisions of a listed model use its configured tariff.
  const key=String(model||'').toLowerCase().replace(/-20\d\d-?\d\d-?\d\d$/,'');
  const p=Object.hasOwnProperty.call(PRICING,key)?PRICING[key]:null;
  const output=body.max_tokens;
  if(!p||!Number.isSafeInteger(output)||output<0||(!output&&p.output>0))
    return Promise.resolve({allowed:false,spent:0,cap:monthlyCapUsd(),message:'AI request needs a priced model and bounded output.'});
  const chars=JSON.stringify([body.system??'',body.messages??[],body.tools??[]]).length;
  const input=Math.min(400_000,Math.ceil(chars/3))+searches*8000;
  const usd=costOf(model,{input_tokens:input,output_tokens:output})+searches*WEB_SEARCH_USD;
  return spendGate(usd,feature,input+output);
}

export async function spendGate(estUsd=0,feature='other',tokens=0):Promise<GateResult>{
  const cap=monthlyCapUsd(),day=new Date().toISOString().slice(0,10),month=day.slice(0,7);
  const stop=(message:string,spent=0):GateResult=>({allowed:false,spent,cap,message});
  if(await aiPaused())return stop('Optional AI processing is paused or its controls are unavailable.');
  if(!cap)return stop('Monthly AI spending is disabled by configuration.');
  if(!isRedisAvailable())return stop('AI accounting is unavailable. Paid work is paused.');
  const led=await readSpend(month);
  const quotas=quotaRules(day,feature,estUsd,tokens,cap,process.env);
  const budget=await reserveBudget({spentKey:totalKey(month),reservedKey:reservedKey(month),month,
    spentFloor:led.total_usd,estimate:estUsd,cap,ttl:SHARD_TTL_S,quotas});
  if(!budget.allowed){
    const labels=['daily USD','daily request','daily token','monthly request','monthly token','daily feature USD'];
    if(budget.quota)return stop('AI '+labels[quotas.rules.findIndex(q=>q.field===budget.quota)]+' limit reached. Paid work is paused.',budget.spent);
    return stop(budget.reason==='cap'?'Monthly AI cap reached, including outstanding reservations.':'AI accounting is unavailable. Paid work is paused.',budget.spent);
  }
  return {allowed:true,spent:budget.spent,cap,reservation:budget.reservation};
}

export interface MessagesBody {
  model: string;
  max_tokens: number;
  system?: string | Array<Record<string, any>>;
  messages: Array<{ role: 'user' | 'assistant'; content: any }>;
  tools?: any[];
  tool_choice?: any;
  temperature?: number;
}

// ── OpenAI translation (pure, tested) ───────────────────────────────────────

function systemText(sys: MessagesBody['system']): string {
  if (!sys) return '';
  if (typeof sys === 'string') return sys;
  return sys.map((b: any) => (typeof b === 'string' ? b : String(b?.text || ''))).join('\n');
}

function contentText(c: any): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((b: any) => (typeof b === 'string' ? b : b?.type === 'text' ? String(b.text || '') : '')).join('\n');
  return String(c ?? '');
}

/** Anthropic Messages request → OpenAI Chat Completions request. */
export function toOpenAIRequest(body: MessagesBody, model: string, reasoningEffort = 'low'): Record<string, any> {
  const messages: any[] = [];
  const sys = systemText(body.system);
  if (sys) messages.push({ role: 'system', content: sys });
  for (const m of body.messages) {
    // zzz783: a native PDF `document` block (OCR of a scanned filing) is sent
    // to OpenAI as a Chat Completions `file` part — base64 inline, same bytes.
    const parts = Array.isArray(m.content) ? m.content as any[] : null;
    const pdfs = parts ? parts.filter((c) => c?.type === 'document' && c?.source?.type === 'base64' && /pdf/i.test(String(c?.source?.media_type || ''))) : [];
    if (m.role === 'user' && pdfs.length) {
      const content: any[] = pdfs.map((c, i) => ({ type: 'file', file: { filename: `filing-${i + 1}.pdf`, file_data: `data:application/pdf;base64,${c.source.data}` } }));
      const txt = parts!.filter((c) => c?.type === 'text').map((c) => String(c.text || '')).join('\n');
      if (txt) content.push({ type: 'text', text: txt });
      messages.push({ role: m.role, content });
    } else messages.push({ role: m.role, content: contentText(m.content) });
  }
  const reasoning = /^gpt-(?:[5-9]|\d{2})/.test(model) || /^o\d/.test(model);   // zzz1182 — GPT-6 is a reasoning model too
  // A caller's max_tokens is a budget for the VISIBLE answer. On reasoning
  // models the same budget also pays for hidden reasoning tokens, and the
  // first live call proved it: 2,600 completion tokens = the cap, and the
  // function arguments arrived cut off mid-JSON. So reasoning models get
  // headroom, and extraction runs at minimal effort — the prompts already
  // say exactly what to file.
  const out: Record<string, any> = { model, messages, max_completion_tokens: reasoning ? body.max_tokens * 2 + 4000 : body.max_tokens };
  // gpt-5 models take reasoning_effort and refuse a non-default temperature;
  // older models take temperature and ignore reasoning.
  // zzz1183 — GPT-6 on /v1/chat/completions refuses function tools together with reasoning_effort (live error, 26 Oct:
  // "use /v1/responses or set reasoning_effort to 'none'"). Tool calls to GPT-6+ go with 'none'.
  const gpt6Tools = /^gpt-(?:[6-9]|\d{2})/.test(model) && !!body.tools?.length;
  if (reasoning) out.reasoning_effort = gpt6Tools ? 'none' : reasoningEffort;
  else if (typeof body.temperature === 'number') out.temperature = body.temperature;
  if (body.tools?.length) {
    // zzz1050: Structured Outputs — a tool whose schema is strict-valid (every property required, objects closed) is sent with
    // strict: true, so OpenAI guarantees the arguments parse and match it. Other schemas go as before.
    let anyStrict = false;
    out.tools = body.tools.map((t: any) => {
      const strict = t.input_schema ? toStrictSchema(t.input_schema) : null;
      if (strict) anyStrict = true;
      return { type: 'function', function: { name: t.name, description: t.description || '', parameters: strict || t.input_schema || { type: 'object', properties: {} }, ...(strict ? { strict: true } : {}) } };
    });
    if (anyStrict) out.parallel_tool_calls = false;   // strict mode is not guaranteed for parallel calls
    const tc = body.tool_choice;
    if (tc?.type === 'tool' && tc.name) out.tool_choice = { type: 'function', function: { name: tc.name } };
    else if (tc?.type === 'any') out.tool_choice = 'required';
    else if (tc?.type === 'none') out.tool_choice = 'none';
  }
  return out;
}

/** OpenAI Chat Completions response → Anthropic Messages response shape. */
export function fromOpenAIResponse(j: any): Record<string, any> {
  const choice = j?.choices?.[0] || {};
  const msg = choice.message || {};
  const content: any[] = [];
  const text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map((p: any) => p?.text || '').join('') : '';
  if (text) content.push({ type: 'text', text });
  for (const tc of msg.tool_calls || []) {
    if (tc?.type !== 'function') continue;
    let input: any = null;
    try { input = JSON.parse(tc.function?.arguments || ''); } catch { input = null; }
    // Unparseable arguments are dropped: callers treat "no tool_use block" as
    // "the model answered without filing a result", which is the truth.
    if (input && typeof input === 'object') content.push({ type: 'tool_use', id: tc.id, name: tc.function?.name, input });
  }
  const fr = String(choice.finish_reason || '');
  const stop_reason = fr === 'length' ? 'max_tokens' : fr === 'tool_calls' ? 'tool_use' : 'end_turn';
  const u = j?.usage || {};
  const cached = Number(u?.prompt_tokens_details?.cached_tokens || 0);
  const usage: Usage = {
    input_tokens: Math.max(0, Number(u.prompt_tokens || 0) - cached),
    cache_read_input_tokens: cached,
    output_tokens: Number(u.completion_tokens || 0),
  };
  return { id: j?.id, type: 'message', role: 'assistant', model: j?.model, content, stop_reason, usage };
}

/**
 * The model call, metered and capped. Callers send and receive Anthropic's
 * Messages shape whatever the provider. Returns a `Response` so every caller
 * keeps its own status / body handling. A capped call returns a synthetic
 * 402 with `{ error: { type: 'spend_cap', message } }`.
 */
export async function anthropicMessages(feature: string, body: MessagesBody, opts: MeterOpts = {}): Promise<Response> {
  // zzz883: every model call carries the untrusted-data rule in its system prompt
  if (feature !== 'health-probe') body = { ...body, system: withUntrustedRule((body as any).system) as any };
  const prov = provider();
  // anthropicOnly: a request that only the Messages API can carry (a native
  // PDF `document` block for OCR) is never translated to Chat Completions,
  // which would silently drop the document. (zzz765)
  // zzz783: OpenAI now carries the PDF as a `file` part, so an anthropicOnly
  // request goes to OpenAI too when there is no Anthropic key.
  if (prov === 'openai' && (!opts.anthropicOnly || !process.env.ANTHROPIC_API_KEY)) return openaiMessages(feature, body, opts);
  const apiKey = opts.apiKey || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ error: { type: 'no_key', message: 'No ANTHROPIC_API_KEY is configured' } }), { status: 401, headers: { 'content-type': 'application/json' } });
  }
  const startedAt = new Date();
  const gate = await paidGate(feature,body.model,body);
  if (!gate.allowed) {
    await record(feature, 0, null, true);
    track(feature, opts.run, body.model, startedAt, null, 0, 'cap_reached', gate.message);
    return new Response(JSON.stringify({ error: { type: 'spend_cap', message: gate.message } }), { status: 402, headers: { 'content-type': 'application/json' } });
  }
  let resp: Response;
  try {
    resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (e: any) {
    // zzz1197: no answer — the reservation stays (it may have been billed)
    // No answer at all (timeout, DNS, reset). Recorded as a failure so the
    // data watch can tell "nobody asked" from "everybody asked and was refused".
    await record(feature, 0, null, false, { status: 0, message: String(e?.message || e) });
    track(feature, opts.run, body.model, startedAt, null, 0, 'failed', String(e?.message || e));
    throw e;
  }
  if (resp.ok) {
    // The clone is read for accounting; the caller reads the original.
    let usage: Usage | null = null; let answer: any = null;
    try { answer = await resp.clone().json(); usage = answer?.usage || null; } catch { usage = null; }
    const usd = costOf(body.model, usage);
    await record(feature, usd, usage, false, undefined, usage&&usageTokens(usage)!=null ? gate.reservation : undefined);
    // zzz1050: a forced tool that did not come back is a schema failure (counted; the caller reports it as before)
    const tool = forcedToolName(body);
    const schemaFail = !!tool && !answeredWithTool(answer, tool);
    if (schemaFail) await noteSchemaFailure(feature);
    track(feature, opts.run, body.model, startedAt, usage, usd, schemaFail ? 'schema_fail' : 'ok', schemaFail ? `answer did not call ${tool}${answer?.stop_reason === 'max_tokens' ? ' (cut off at the token limit)' : ''}` : undefined);
  } else {
    let message = '';
    try { const t = await resp.clone().text(); const je = JSON.parse(t); message = String(je?.error?.message || je?.message || t); } catch { message = `HTTP ${resp.status}`; }
    await record(feature, 0, null, false, { status: resp.status, message }, resp.status >= 400 && resp.status < 500 ? gate.reservation : undefined);
    track(feature, opts.run, body.model, startedAt, null, 0, 'failed', `HTTP ${resp.status}: ${message}`);
  }
  return resp;
}

const STRONG_FALLBACK = 'gpt-5';
// zzz1482: what a model refused once is remembered (until the next start), so the refused call is not repeated every time.
const refusedByModel: { effort: Set<string>; gone: Set<string> } = ((globalThis as any).__MC_MODEL_REFUSED__ ??= { effort: new Set<string>(), gone: new Set<string>() });
/** Cheap models that take over when the ordinary one is retired. Never dearer than the caps expect: both are priced. */
const ROUTINE_FALLBACKS = ['gpt-5-mini', 'gpt-4.1-mini', 'gpt-4o-mini'] as const;
/** Pure: the next cheap model not refused yet, or null. */
export function routineFallback(gone: ReadonlySet<string>): string | null {
  return ROUTINE_FALLBACKS.find((m) => !gone.has(m)) || null;
}
/** Pure: does this refusal say that the model itself is not there (any more)? */
export function modelIsGone(status: number, message: string): boolean {
  return [400, 403, 404].includes(status) && /model/i.test(message) && /(not exist|not found|does not have access|deprecated|retired|decommissioned|invalid model|unknown model|unsupported model)/i.test(message);
}

/** OpenAI behind the Anthropic shape. Same gate, same ledger, same failure accounting. */
async function openaiMessages(feature: string, body: MessagesBody, opts: MeterOpts = {}): Promise<Response> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ error: { type: 'no_key', message: 'AI_PROVIDER is openai but no OPENAI_API_KEY is configured' } }), { status: 401, headers: { 'content-type': 'application/json' } });
  }
  // zzz1050: a model override must be priced, or its cost could not be counted against the caps — refused, never sent unmetered
  let model = opts.openaiModel || openaiModel();
  if (refusedByModel.gone.has(model)) model = (opts.openaiModel && !refusedByModel.gone.has(STRONG_FALLBACK) ? STRONG_FALLBACK : routineFallback(refusedByModel.gone)) || model;
  if (opts.openaiModel && !pricingFor(opts.openaiModel)) {
    return new Response(JSON.stringify({ error: { type: 'unpriced_model', message: `model ${opts.openaiModel} has no price in the meter, so it is not used` } }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
  const startedAt = new Date();
  const req = toOpenAIRequest(body, model, refusedByModel.effort.has(model) ? 'none' : opts.reasoningEffort || process.env.OPENAI_REASONING_EFFORT || 'minimal');
  const gate = await paidGate(feature,model,{...body,max_tokens:Number(req.max_completion_tokens)||body.max_tokens});
  if (!gate.allowed) {
    await record(feature, 0, null, true);
    track(feature, opts.run, model, startedAt, null, 0, 'cap_reached', gate.message);
    return new Response(JSON.stringify({ error: { type: 'spend_cap', message: gate.message } }), { status: 402, headers: { 'content-type': 'application/json' } });
  }
  let resp: Response;
  try {
    resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(req),
      signal: opts.signal,
    });
  } catch (e: any) {
    await record(feature, 0, null, false, { status: 0, message: String(e?.message || e) });
    track(feature, opts.run, model, startedAt, null, 0, 'failed', String(e?.message || e));
    throw e;
  }
  if (!resp.ok) {
    // OpenAI's error body is `{ error: { message, type, code } }` — the same
    // shape callers already parse, so it is passed through untouched.
    let message = '';
    try { const t = await resp.clone().text(); const je = JSON.parse(t); message = String(je?.error?.message || je?.message || t); } catch { message = `HTTP ${resp.status}`; }
    await record(feature, 0, null, false, { status: resp.status, message }, resp.status >= 400 && resp.status < 500 ? gate.reservation : undefined);
    track(feature, opts.run, model, startedAt, null, 0, 'failed', `HTTP ${resp.status}: ${message}`);
    // zzz1182 — a stronger model the account cannot use (wrong name, not yet enabled) falls back once to gpt-5, so a model
    // switch never breaks the guidance escalation or the research panels
    // zzz1183 — a model that refuses the reasoning setting is asked once more without it
    if (resp.status === 400 && /reasoning_effort/i.test(message) && opts.reasoningEffort !== 'none' && !refusedByModel.effort.has(model)) {
      refusedByModel.effort.add(model);
      return openaiMessages(feature, body, { ...opts, reasoningEffort: 'none' });
    }
    if (opts.openaiModel && opts.openaiModel !== STRONG_FALLBACK && [400, 403, 404].includes(resp.status)
        && /model/i.test(message) && /(not exist|not found|does not have access|invalid|unknown|unsupported)/i.test(message)) {
      if (modelIsGone(resp.status, message)) refusedByModel.gone.add(opts.openaiModel);
      return openaiMessages(feature, body, { ...opts, openaiModel: STRONG_FALLBACK });
    }
    // zzz1482: the ordinary model is retired: a cheap one takes over, inside the same caps, and it stands in the AI run list
    if (!opts.openaiModel && !refusedByModel.gone.has(model) && modelIsGone(resp.status, message)) {
      refusedByModel.gone.add(model);
      if (routineFallback(refusedByModel.gone)) return openaiMessages(feature, body, opts);
    }
    return resp;
  }
  let translated: Record<string, any>;
  let hasUsage = false;
  try { const answer = await resp.json(); hasUsage = hasUsageBlock(answer?.usage); translated = fromOpenAIResponse(answer); }
  catch (e: any) {
    await record(feature, 0, null, false, { status: 502, message: `unreadable OpenAI answer: ${String(e?.message || e)}` });
    track(feature, opts.run, model, startedAt, null, 0, 'failed', 'OpenAI answered with something that was not JSON');
    return new Response(JSON.stringify({ error: { type: 'bad_answer', message: 'OpenAI answered with something that was not JSON' } }), { status: 502, headers: { 'content-type': 'application/json' } });
  }
  const usd = costOf(model, translated.usage);
  await record(feature, usd, translated.usage, false, undefined, hasUsage ? gate.reservation : undefined);
  const tool = forcedToolName(body);
  const schemaFail = !!tool && !answeredWithTool(translated, tool);
  if (schemaFail) await noteSchemaFailure(feature);
  track(feature, opts.run, model, startedAt, translated.usage, usd, schemaFail ? 'schema_fail' : 'ok', schemaFail ? `answer did not call ${tool}${translated.stop_reason === 'max_tokens' ? ' (cut off at the token limit)' : ''}` : undefined);
  return new Response(JSON.stringify(translated), { status: 200, headers: { 'content-type': 'application/json' } });
}

// ═══════════════════════════════════════════════════════════════════════════
// zzz963 — ONE QUESTION ANSWERED WITH A WEB SEARCH.
//
// Some facts are not in the filing: Park Aerospace cut its GE-program sales
// outlook on the CALL and in the slide deck, while the 8-K release carried no
// guidance at all. The stock fell 11% and the card had no way to know why.
// This asks the model to search (OpenAI Responses `web_search`, or Anthropic's
// `web_search` server tool), under the same monthly cap and ledger, with the
// search fee ($10 per 1,000 searches) added to the token cost.
// ═══════════════════════════════════════════════════════════════════════════
export const WEB_SEARCH_USD = 0.01;
export interface WebResearchResult { ok: boolean; text: string; urls: string[]; usd: number; error?: string }

/** zzz1050: `schema` asks OpenAI for a strict JSON answer (Responses text.format json_schema) — the search still runs. Anthropic answers in
 *  text as before (a forced tool would stop the search); the caller parses and validates either way. */
export async function webResearch(feature: string, system: string, prompt: string, opts: { maxSearches?: number; signal?: AbortSignal; schema?: { name: string; schema: Record<string, any> } } = {}): Promise<WebResearchResult> {
  const startedAt = new Date();
  const sys = withUntrustedRule(system) as string;
  const prov = provider();
  const model = prov === 'openai' ? openaiModel() : 'claude-haiku-4-5-20251001';
  const maxSearches = Math.max(1, Math.min(100, Math.trunc(Number(opts.maxSearches) || 3)));
  const gate = await paidGate(feature,model,{system:sys,messages:[{role:'user',content:prompt}],tools:opts.schema,max_tokens:prov==='openai'?4000:2000},maxSearches);
  if (!gate.allowed) { await record(feature, 0, null, true); track(feature, undefined, null, startedAt, null, 0, 'cap_reached', gate.message); return { ok: false, text: '', urls: [], usd: 0, error: gate.message || 'spend cap' }; }
  try {
    if (prov === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) { await settleReservation(gate.reservation); return { ok: false, text: '', urls: [], usd: 0, error: 'no OPENAI_API_KEY' }; }
      const strictFormat = opts.schema ? toStrictSchema(opts.schema.schema) : null;
      const resp = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, instructions: sys, input: prompt, tools: [{ type: 'web_search' }], max_tool_calls: maxSearches, reasoning: { effort: 'low' }, max_output_tokens: 4000,
          ...(strictFormat ? { text: { format: { type: 'json_schema', name: opts.schema!.name, strict: true, schema: strictFormat } } } : {}) }),
        signal: opts.signal,
      });
      if (!resp.ok) {
        const t = await resp.text().catch(() => '');
        await record(feature, 0, null, false, { status: resp.status, message: t.slice(0, 300) }, resp.status >= 400 && resp.status < 500 ? gate.reservation : undefined);
        track(feature, undefined, model, startedAt, null, 0, 'failed', `HTTP ${resp.status}`);
        return { ok: false, text: '', urls: [], usd: 0, error: `HTTP ${resp.status}` };
      }
      const j: any = await resp.json();
      const out: any[] = Array.isArray(j?.output) ? j.output : [];
      const searches = out.filter((o) => o?.type === 'web_search_call').length;
      let text = ''; const urls: string[] = [];
      for (const o of out) if (o?.type === 'message') for (const c of (o.content || [])) {
        if (c?.type === 'output_text') { text += c.text || ''; for (const a of (c.annotations || [])) if (a?.url) urls.push(a.url); }
      }
      const u = j?.usage || {};
      const cached = Number(u?.input_tokens_details?.cached_tokens) || 0;
      const usage: Usage = { input_tokens: Math.max(0, (Number(u.input_tokens) || 0) - cached), output_tokens: Number(u.output_tokens) || 0, cache_read_input_tokens: cached };
      const usd = costOf(model, usage) + searches * WEB_SEARCH_USD;
      const validUsage=j?.usage&&usageTokens(u)!=null&&Number.isSafeInteger(cached)&&cached>=0&&cached<=u.input_tokens;
      await record(feature, usd, usage, false, undefined, validUsage ? gate.reservation : undefined);
      track(feature, undefined, model, startedAt, usage, usd, 'ok');
      return { ok: true, text, urls: Array.from(new Set(urls)), usd };
    }
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) { await settleReservation(gate.reservation); return { ok: false, text: '', urls: [], usd: 0, error: 'no ANTHROPIC_API_KEY' }; }
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 2000, system: sys, messages: [{ role: 'user', content: prompt }],
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxSearches }] }),
      signal: opts.signal,
    });
    if (!resp.ok) {
      const t = await resp.text().catch(() => '');
      await record(feature, 0, null, false, { status: resp.status, message: t.slice(0, 300) }, resp.status >= 400 && resp.status < 500 ? gate.reservation : undefined);
      track(feature, undefined, model, startedAt, null, 0, 'failed', `HTTP ${resp.status}`);
      return { ok: false, text: '', urls: [], usd: 0, error: `HTTP ${resp.status}` };
    }
    const j: any = await resp.json();
    let text = ''; const urls: string[] = [];
    for (const c of (j?.content || [])) {
      if (c?.type === 'text') { text += c.text || ''; for (const ci of (c.citations || [])) if (ci?.url) urls.push(ci.url); }
    }
    const searches = Number(j?.usage?.server_tool_use?.web_search_requests) || 0;
    const usd = costOf(model, j?.usage) + searches * WEB_SEARCH_USD;
    await record(feature, usd, j?.usage || null, false, undefined, j?.usage&&usageTokens(j.usage)!=null ? gate.reservation : undefined);
    track(feature, undefined, model, startedAt, j?.usage || null, usd, 'ok');
    return { ok: true, text, urls: Array.from(new Set(urls)), usd };
  } catch (e: any) {
    await record(feature, 0, null, false, { status: 0, message: String(e?.message || e) });
    track(feature, undefined, null, startedAt, null, 0, 'failed', String(e?.message || e));
    return { ok: false, text: '', urls: [], usd: 0, error: String(e?.message || e) };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// zzz1051 — EMBEDDINGS (document search). OpenAI only (text-embedding-3-small); same monthly gate and ledger as every
// other call. The caller (lib/doc-search) keeps its own small DAILY ceiling on top. Never logs the key or the text.
// ═══════════════════════════════════════════════════════════════════════════
export interface EmbeddingsResult { ok: boolean; vectors: number[][]; tokens: number; usd: number; status: number; error?: string }
export const embeddingsConfigured = () => !!process.env.OPENAI_API_KEY;
export async function openaiEmbeddings(feature: string, inputs: string[], opts: { model?: string; dimensions?: number; signal?: AbortSignal } = {}): Promise<EmbeddingsResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { ok: false, vectors: [], tokens: 0, usd: 0, status: 401, error: 'no OPENAI_API_KEY' };
  if (!inputs.length) return { ok: true, vectors: [], tokens: 0, usd: 0, status: 200 };
  const model = opts.model || 'text-embedding-3-small';
  if (!pricingFor(model)) return { ok: false, vectors: [], tokens: 0, usd: 0, status: 400, error: 'Embedding model has no configured price' };
  const gate = await paidGate(feature,model,{messages:inputs,max_tokens:0});
  if (!gate.allowed) { await record(feature, 0, null, true); return { ok: false, vectors: [], tokens: 0, usd: 0, status: 402, error: gate.message }; }
  let resp: Response;
  try {
    resp = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, input: inputs, ...(opts.dimensions ? { dimensions: opts.dimensions } : {}), encoding_format: 'float' }),
      signal: opts.signal,
    });
  } catch (e: any) {
    await record(feature, 0, null, false, { status: 0, message: String(e?.message || e) });
    return { ok: false, vectors: [], tokens: 0, usd: 0, status: 0, error: String(e?.message || e).slice(0, 200) };
  }
  if (!resp.ok) {
    let message = '';
    try { const t = await resp.text(); const je = JSON.parse(t); message = String(je?.error?.message || t); } catch { message = `HTTP ${resp.status}`; }
    await record(feature, 0, null, false, { status: resp.status, message }, resp.status >= 400 && resp.status < 500 ? gate.reservation : undefined);
    return { ok: false, vectors: [], tokens: 0, usd: 0, status: resp.status, error: message.slice(0, 200) };
  }
  const j: any = await resp.json().catch(() => null);
  const data: any[] = Array.isArray(j?.data) ? j.data.slice().sort((a: any, b: any) => Number(a?.index) - Number(b?.index)) : [];
  const tokens = Number(j?.usage?.prompt_tokens ?? j?.usage?.total_tokens) || 0;
  const usage: Usage = { input_tokens: tokens, output_tokens: 0 };
  const usd = costOf(model, usage);
  await record(feature, usd, usage, false, undefined, j?.usage&&usageTokens(usage)!=null ? gate.reservation : undefined);
  const vectors = data.map((d) => (Array.isArray(d?.embedding) ? d.embedding.map(Number) : []));
  if (vectors.length !== inputs.length || vectors.some((v) => !v.length)) return { ok: false, vectors: [], tokens, usd, status: 502, error: 'embeddings answer did not match the inputs' };
  return { ok: true, vectors, tokens, usd, status: 200 };
}
