// zzz1331 — the Valuation Calculators' groups and sub-tabs (pure, tested in zzz1331-valuation-groups).
export type CalcSub =
  | 'PE' | 'PS' | 'EV_EBITDA' | 'PEG' | 'PB'
  | 'DCF' | 'REVERSE_DCF' | 'FAIR_VALUE' | 'SOTP' | 'DDM' | 'FCF_YIELD'
  | 'SCENARIO' | 'ENTRY' | 'GRID'
  | 'FIELD'
  | 'SAVED' | 'ANALYTICS'
  | 'LEARN' | 'SECTORS';

export interface CalcGroup { id: string; emoji: string; label: string; hint: string; subs: Array<{ id: CalcSub; label: string; hint: string }> }

export const CALC_GROUPS: CalcGroup[] = [
  { id: 'multiples', emoji: '🎯', label: 'Multiples', hint: 'Forward profit / revenue / EBITDA × a multiple band → bear, base, bull price.', subs: [
    { id: 'PE', label: '📈 P/E', hint: 'Profit-led businesses: FMCG, quality compounders, most manufacturers.' },
    { id: 'PS', label: '💰 P/S', hint: 'Fast growers with thin or young margins, platforms, early capex stories.' },
    { id: 'EV_EBITDA', label: '🏭 EV/EBITDA', hint: 'Cyclicals, capital-heavy or indebted companies — debt counted.' },
    { id: 'PEG', label: '⚡ PEG', hint: 'P/E ÷ growth: is the multiple paid for by the growth?' },
    { id: 'PB', label: '🏦 P/B', hint: 'Banks, NBFCs and asset-heavy firms; pair with ROE.' },
  ] },
  { id: 'intrinsic', emoji: '🧠', label: 'Intrinsic', hint: 'Value from cash flows and parts, not from what others pay.', subs: [
    { id: 'DCF', label: '💵 DCF', hint: 'Two-stage discounted cash flow.' },
    { id: 'REVERSE_DCF', label: '🔎 Reverse DCF', hint: 'The growth today\'s price already assumes.' },
    { id: 'FAIR_VALUE', label: '🧾 Fair value (Excel)', hint: 'Screener.in data sheet → forward P&L → EPS × P/E band.' },
    { id: 'SOTP', label: '🧩 Sum of parts', hint: 'Holding companies and groups with listed stakes.' },
    { id: 'DDM', label: '🪙 Dividend model', hint: 'Steady dividend payers.' },
    { id: 'FCF_YIELD', label: '🌊 FCF yield', hint: 'Mature cash generators against the bond yield.' },
  ] },
  { id: 'decide', emoji: '⚖️', label: 'Decide', hint: 'Is it worth today\'s price? Odds, entry price, and what has to go right.', subs: [
    { id: 'SCENARIO', label: '⚖️ Scenarios & expected value', hint: 'Bear / base / bull with chances → expected return, chance of loss, reward : risk.' },
    { id: 'ENTRY', label: '🎯 Entry price', hint: 'Target price + the return you want → most you can pay today.' },
    { id: 'GRID', label: '🧊 Sensitivity grid', hint: 'Growth × exit multiple → price and yearly return; the mix today\'s price assumes.' },
  ] },
  { id: 'field', emoji: '🏁', label: 'Football field', hint: 'All your methods for one company on one chart, with a blended value.', subs: [
    { id: 'FIELD', label: '🏁 Football field', hint: '' },
  ] },
  { id: 'mine', emoji: '📊', label: 'My valuations', hint: 'Everything you saved, and how it stands today.', subs: [
    { id: 'SAVED', label: '💾 Saved', hint: 'Edit, re-run or delete a saved valuation.' },
    { id: 'ANALYTICS', label: '📊 Analytics', hint: 'Upside across your saved valuations, top and riskiest.' },
  ] },
  { id: 'learn', emoji: '📚', label: 'Learn', hint: 'How managements guide, and which method fits which sector.', subs: [
    { id: 'LEARN', label: '📚 Guidance patterns', hint: '12 ways managements guide, each with a worked example.' },
    { id: 'SECTORS', label: '🗺️ Sector → method', hint: 'Which calculator and multiple band suits each sector.' },
  ] },
];

const ALL = CALC_GROUPS.flatMap((g) => g.subs.map((s) => s.id));

export function groupOf(sub: CalcSub): CalcGroup {
  return CALC_GROUPS.find((g) => g.subs.some((s) => s.id === sub)) || CALC_GROUPS[0];
}

/** ?calc=pe / ?calc=reverse_dcf … → the sub-tab; the old flat names ("MORE") still land somewhere sensible. */
export function subFromQuery(search: string): CalcSub | null {
  const raw = new URLSearchParams(search).get('calc');
  if (!raw) return null;
  const v = raw.toUpperCase().replace(/-/g, '_');
  if ((ALL as string[]).includes(v)) return v as CalcSub;
  if (v === 'MORE') return 'DCF';
  return null;
}
