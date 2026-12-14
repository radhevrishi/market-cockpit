'use client';

// ═══════════════════════════════════════════════════════════════════════════
// VALUATION CALCULATORS (PATCH 0628) — zzz1331 v2: six groups with sub-tabs
//
//   🎯 Multiples  · P/E · P/S · EV/EBITDA · PEG · P/B
//   🧠 Intrinsic  · DCF · Reverse DCF · Fair value (Excel) · Sum of parts · Dividend model · FCF yield
//   ⚖️ Decide     · Scenarios & expected value · Entry price for a target return · Sensitivity grid   (new)
//   🏁 Football field — every saved method for one company on one chart, blended value                (new)
//   📊 My valuations · Saved · Analytics
//   📚 Learn · Guidance patterns & worked examples · Sector → method map
//
// The sub-tab lives in the address (?calc=…), so refresh and bookmarks keep it. Old calculators are unchanged.
// Worked examples ship in /lib/valuation-calculators.ts.
// ═══════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useCallback } from 'react';
import { type SavedValuation } from '@/lib/valuation-calculators';
import { SectorLookupPanel, LearnTab, DCFCalculator, PEGCalculator, PBCalculator, FCFYieldCalculator, SumOfPartsCalculator, DividendDiscountCalculator } from './methodPanels';
import { ForwardFairValueCalculator } from './ForwardFairValueCalculator';
import { ReverseDcfCalculator } from './ReverseDcfCalculator';
import { SavedValuationsPanel } from './SavedValuationsPanel';
import { ValuationAnalyticsPanel } from './ValuationAnalyticsPanel';
import { PSCalculator, PECalculator, EvEbitdaCalculator } from './components';
import { ScenarioCalculator, EntryPriceCalculator, SensitivityGridCalculator, FootballFieldPanel } from './DecisionTools';
import { BG, CARD, BORDER, TEXT, DIM } from './constants';
import { CALC_GROUPS, groupOf, subFromQuery, type CalcSub } from './groups';

export default function ValuationCalcPage() {
  const [sub, setSubState] = useState<CalcSub>('PE');
  // the address decides the first sub-tab (?calc=…); old links without it open P/E as before
  useEffect(() => { const s = subFromQuery(window.location.search); if (s) setSubState(s); }, []);
  const setSub = useCallback((s: CalcSub) => {
    setSubState(s);
    try { const q = new URLSearchParams(window.location.search); q.set('calc', s.toLowerCase()); window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}${window.location.hash}`); } catch {}
  }, []);
  // PATCH 0636 — EDIT on a saved valuation opens its calculator. zzz1331: the calculator mounts after the switch, so the
  // event is sent again once it is on screen (before, an edit from another tab opened an empty calculator).
  useEffect(() => {
    const h = (e: any) => {
      const v = e?.detail as (SavedValuation & { _replay?: boolean }) | undefined;
      if (!v || v._replay) return;
      setSub(v.calcKind);
      setTimeout(() => window.dispatchEvent(new CustomEvent('mc:load-valuation', { detail: { ...v, _replay: true } })), 60);
    };
    window.addEventListener('mc:load-valuation', h);
    return () => window.removeEventListener('mc:load-valuation', h);
  }, [setSub]);

  const g = groupOf(sub);
  const tabBtn = (on: boolean, big: boolean): React.CSSProperties => ({
    fontSize: big ? 13.5 : 12.5, padding: big ? '10px 16px' : '5px 12px', cursor: 'pointer', fontWeight: big ? 800 : 700,
    background: !big && on ? 'color-mix(in srgb, var(--mc-cyan) 12%, transparent)' : 'transparent',
    border: big ? 'none' : `1px solid ${on ? 'var(--mc-cyan)' : BORDER}`, borderRadius: big ? 0 : 999,
    borderBottom: big ? (on ? '2px solid var(--mc-cyan)' : '2px solid transparent') : undefined,
    color: on ? 'var(--mc-cyan)' : DIM,
  });
  return (
    <div style={{ minHeight: '100%', background: BG, color: TEXT, padding: '24px 28px' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 900, color: TEXT }}>🧮 Valuation Calculators</h1>
          <div style={{ marginTop: 4, fontSize: 13, color: DIM, lineHeight: 1.55 }}>
            Value a company three ways — by multiples, by its cash flows, and by the odds — then decide what price is worth paying. Save a result and it shows up on the football field next to your other methods.
          </div>
        </div>

        <div className="mc-method-groups" style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${BORDER}`, flexWrap: 'wrap' }}>
          {CALC_GROUPS.map((gr) => (
            <button key={gr.id} type="button" title={gr.hint} onClick={() => setSub(gr.id === g.id ? sub : gr.subs[0].id)} style={tabBtn(gr.id === g.id, true)}>{gr.emoji} {gr.label}</button>
          ))}
        </div>
        <select className="mc-method-picker md:hidden" value={sub} aria-label="Valuation method" onChange={e => setSub(e.target.value as CalcSub)}>
          {CALC_GROUPS.map(group => <optgroup key={group.id} label={group.label}>
            {group.subs.map(method => <option value={method.id} key={method.id}>{method.label}</option>)}
          </optgroup>)}
        </select>
        {g.subs.length > 1 && (
          <div className="mc-method-groups" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {g.subs.map((s) => <button key={s.id} type="button" title={s.hint} onClick={() => setSub(s.id)} style={tabBtn(s.id === sub, false)}>{s.label}</button>)}
            <span style={{ fontSize: 12, color: DIM, marginLeft: 6 }}>{g.subs.find((s) => s.id === sub)?.hint}</span>
          </div>
        )}

        <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 8, padding: 'clamp(10px, 3vw, 22px)' }}>
          {sub === 'PE' && <PECalculator />}
          {sub === 'PS' && <PSCalculator />}
          {sub === 'EV_EBITDA' && <EvEbitdaCalculator />}
          {sub === 'PEG' && <PEGCalculator />}
          {sub === 'PB' && <PBCalculator />}
          {sub === 'DCF' && <DCFCalculator />}
          {sub === 'REVERSE_DCF' && <ReverseDcfCalculator />}
          {sub === 'FAIR_VALUE' && <ForwardFairValueCalculator />}
          {sub === 'SOTP' && <SumOfPartsCalculator />}
          {sub === 'DDM' && <DividendDiscountCalculator />}
          {sub === 'FCF_YIELD' && <FCFYieldCalculator />}
          {sub === 'SCENARIO' && <ScenarioCalculator />}
          {sub === 'ENTRY' && <EntryPriceCalculator />}
          {sub === 'GRID' && <SensitivityGridCalculator />}
          {sub === 'FIELD' && <FootballFieldPanel />}
          {sub === 'SAVED' && <SavedValuationsPanel />}
          {sub === 'ANALYTICS' && <ValuationAnalyticsPanel />}
          {sub === 'LEARN' && <LearnTab />}
          {sub === 'SECTORS' && <SectorLookupPanel />}
        </div>

        {/* PATCH 0633 — saved valuations stay one glance away under the multiples calculators */}
        {g.id === 'multiples' && <SavedValuationsPanel />}

        <div style={{ fontSize: 11, color: DIM, padding: '12px 0', lineHeight: 1.6, fontStyle: 'italic' }}>
          All calculators run in your browser — no data leaves it. Edit assumptions freely. Worked examples (Rubicon, Bajaj Consumer, TD Power, Sterlite, Aeroflex, Atlanta Electricals, DEE Dev) are built in. These are maths on your own inputs, not advice.
        </div>
      </div>
    </div>
  );
}
