'use client';
import { DecisionStrip } from '@/components/research/DecisionStrip';
// zzz1490 — what the rules of Multibagger Bets did on past prices (scripts/bets-proof → data/bets-proof.json) and the rules in words.
import { SavedProof } from './SavedProof';
import proof from '@/data/bets-proof.json';
import { chanceStudy } from '@/lib/bets-chance';
import { QUESTIONS, STAGES, type BetMarket } from '@/lib/bets';

interface H { n: number; avg: number | null; med: number | null; ahead: number | null; lo: number | null; hi: number | null; st: string }
interface P { stocks: number; from: string; to: string; cost: number; steps: Array<{ id: string; name: string; n: number; h: H[] }>; exits: Array<{ id: string; n: number; avg: number; med: number; worst: number; big: number; days: number }>; bases: Array<{ id: string; n: number; med: number | null }> }
const pt = (v: number | null) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`), my = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const ST: Record<string, string> = { WORKS: 'Helped', NO_EDGE: 'No proven gain', RETIRED: 'Did harm', EARLY: 'Too few cases' };
const EXIT: Record<string, string> = { hold: 'No exit, hold 250 sessions', site: 'Your sell rule on the Exits page', pdf: 'Playbook: three daily closes, then the low of the third day', week: 'Strategy text: four weekly closes', 'site+stop': 'Your sell rule plus the first stop', 'pdf+stop': 'Playbook plus the first stop', 'week+stop': 'Four weekly closes plus the first stop', 'hold+stop': 'Only the first stop' };
const BASE: Record<string, string> = { cup: 'Cup', cup_handle: 'Cup with handle', flat_base: 'Flat base', vcp: 'VCP' };

export function BetsProof({ m }: { m: BetMarket }) {
  const x = (proof as unknown as { made: string; markets: Record<BetMarket, P> }).markets[m], best = [...x.exits].filter((e) => e.id !== 'hold').sort((a, b) => b.avg - a.avg)[0], full = x.steps.find((s) => s.id === 'all')!, sc = x.steps.find((s) => s.id === 'score')!;
  const c = chanceStudy(m), a = c?.after;
  return <>
    <DecisionStrip title="What the study supports" scope={x.from+' → '+x.to+' · Surviving companies only'}
      cards={[
        {label:'60 sessions · volume score 70+',name:ST[sc.h[1].st]??'Review outcomes',numbers:pt(sc.h[1].med)+' pp median excess · '+sc.h[1].n+' cases',check:'Estimated range '+pt(sc.h[1].lo)+' to '+pt(sc.h[1].hi)+' pp vs the median share.',risk:sc.h[1].st!=='WORKS'},
        {label:'All chart checks',name:full.n+' signals',numbers:x.stocks+' companies',check:'Treat small samples cautiously. Company evidence was unavailable on those dates.',risk:full.h[1]?.st!=='WORKS'},
        ...(a?[{label:'Share above entry at 60 sessions',name:a['60'].up+'% vs '+a['60'].upAll+'%',numbers:'Signal group vs all shares',check:'A signal within 20 sessions measures timing, not the chance of a profit.'}]:[])
      ]}/>
    <SavedProof key={m} m={m}/>
    <div className="rb-card"><h3>Historical chart study · built {proof.made}</h3>
      <p>The chart rules alone did not pick better shares in {m === 'IN' ? 'India' : 'the USA'}. After an uptrend breakout with strong volume, a strong close and a Volume Score of 70 or more, the middle result after 60 sessions was {pt(sc.h[1].med)} points against the middle small or mid cap bought on the same day. The likely range is {pt(sc.h[1].lo)} to {pt(sc.h[1].hi)}, so it includes zero.</p>
      <p>All chart rules together came up {full.n} times in {x.stocks} companies. That is far too few to judge. So the chart is here to give a clear price, stop and size, and the choice of company has to do the work.</p>
      <p>Past forecasts, orders and plants were unavailable on those dates. This study covers only companies that survived to the sampling date. The original decisions above are tracked separately.</p></div>
    {c && a && <div className="rb-card"><h3>What the chance on the list means</h3>
      <p>For {c.shares} companies we looked at every fifth trading day between {my(c.from)} and {my(c.to)}, wrote down where the price stood, and counted how often an entry signal inside a full uptrend followed. On an ordinary day that happened in {c.all20}% of cases within 20 trading days.</p>
      <p>What came after the {c.signals} signals is a separate question, and the answer is sober:</p>
      <table className="rb-ev"><thead><tr><th>After a signal</th><th>Cases</th><th>Higher than the buy price</th><th className="wd">All shares</th><th>Beat the middle share</th></tr></thead><tbody>{(['60', '120', '250'] as const).map((k) => <tr key={k}><td>{k} sessions</td><td>{a[k].n}</td><td>{a[k].up}%</td><td className="wd">{a[k].upAll}%</td><td>{a[k].beat}%</td></tr>)}</tbody></table>
      <p>Doubled within 250 sessions: {c.doubled.p}% after a signal, {c.doubled.all}% of all shares. And three years after a purchase, {m === 'IN' ? 'about 19 of 100 Indian' : 'about 6 of 100 US'} companies had tripled, with every grade about the same. So no honest chance of a multibagger can be given for one company.</p></div>}
    <div className="rb-card"><h3>Entry rules, one after the other</h3>
      <p className="sm mut">Points against the middle small or mid cap of the same day, bought at the next open, after {x.cost}% costs. {my(x.from)} to {my(x.to)}, {x.stocks} companies drawn at random.</p>
      <p className="sm mut">Each horizon shows median excess and cases measured. Missing prices or a comparison group below 50 reduce coverage. The historical file contains no drawdown series.</p>
      <table className="rb-ev"><thead><tr><th>Rule</th><th>Signals</th><th className="wd">20 sessions</th><th>60 sessions</th><th className="wd">Likely range</th><th className="wd">120 sessions</th><th>Verdict, 60 sessions</th></tr></thead>
        <tbody>{x.steps.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.n.toLocaleString('en-US')}</td><td className="wd">{pt(s.h[0].med)} · n={s.h[0].n}</td><td>{pt(s.h[1].med)} · n={s.h[1].n}</td><td className="wd">{pt(s.h[1].lo)} to {pt(s.h[1].hi)}</td><td className="wd">{pt(s.h[2].med)} · n={s.h[2].n}</td><td>{ST[s.h[1].st]}</td></tr>)}</tbody></table>
      <p className="sm mut" style={{ marginTop: 10 }}>By base in an uptrend, 60 sessions: {x.bases.map((b) => `${BASE[b.id]} ${pt(b.med)} (${b.n})`).join(', ')}. The differences are small and not proven.</p></div>
    <div className="rb-card"><h3>Which exit kept most of the gain</h3>
      <p>The same {x.exits[0].n} purchases, each followed for 250 sessions. Among exits, the highest average came from “{EXIT[best.id].toLowerCase()}”. The playbook’s fast exit (three daily closes under the line) gave up the most: {pt(x.exits.find((e) => e.id === 'pdf')!.avg)}% on average against {pt(x.exits.find((e) => e.id === 'site')!.avg)}% with your present sell rule. So the page keeps your present rule.</p>
      <table className="rb-ev"><thead><tr><th>Exit</th><th>Average</th><th>Middle</th><th className="wd">5th percentile</th><th>Doubled</th><th className="wd">Days held</th></tr></thead>
        <tbody>{x.exits.map((e) => <tr key={e.id}><td>{EXIT[e.id]}</td><td>{pt(e.avg)}%</td><td>{pt(e.med)}%</td><td className="wd">{pt(e.worst)}%</td><td>{e.big}%</td><td className="wd">{e.days}</td></tr>)}</tbody></table>
      <p className="sm mut" style={{ marginTop: 10 }}>Money stays in cash after an exit. The first stop cuts the worst losses to about a half, and also ends most positions early.</p></div>
    <div className="rb-card"><h3>What this test cannot tell</h3><ul><li>The companies are today’s small and mid caps. Those that failed are missing, so all results look too good, holding most of all.</li><li>Pivots were marked every fifth session by our own pattern reader, not by eye.</li><li>Two purchases in one company, or in one month, are not independent. The ranges allow for the month.</li></ul></div>
  </>;
}

const RULE: Record<string, string> = {
  theme: 'Three points: a long-running spending theme (data centres, power, defence, rail, electronics, medicine makers), an industry that grows clearly faster than the middle industry, and money moving into the group. Two of three is yes. It is no only when all three are missing and the industry falls well behind, and it never fails a company by itself.',
  edge: 'An order, plant, approval, takeover, product, purchase by the owners or a raised guidance, read from the filings, the newest earnings call and presentation (India), SEC press releases (USA) and our other pages. Yes when it is done, from the company itself and large: 25% of yearly sales or of the plants, or 10% of the market value. Anything else found is partly.',
  growth: 'Sales up 15% or more, profit a share up 25% or more, not slower than the last 12 months, no Avoid grade and no guidance cut. Profit growth from a tiny profit a year ago is not counted; sales decide then.',
  change: 'The figures decide: operating margin up by one point or more and return on capital not falling. No when the margin falls by three points or the return by five. The story in its papers is shown beside it.',
  trust: 'Forensic score 72 or more; 60 or less is no. Pledged shares, new shares and the guidance record count too.',
  cash: 'Three-year cash 0.8 or more of profit, return on capital 18% or more, debt under 0.75 times equity.',
  triple: 'Growth of 24.6% a year is needed to triple in five years. The low end of guidance is used; without guidance the pace of 12 months, where profit may outrun sales only by half. Growth above 40% is counted as 40%. P/E above 60 counts as partly.',
  trend: 'Price above the 50-day, the 50-day above the 200-day, both higher than 20 sessions ago, stronger than the index over 20 sessions.',
  base: 'Cup, cup with handle, flat base (at least five weeks, at most 15% deep) or VCP, with volume at 0.85 or less of the weeks before. More than 10% above the pivot, or a fall on heavy volume, ends the base.',
  break: 'Close above the pivot, at most 3% above it, volume 1.5 times average, close in the top quarter of the day, Volume Score 70 or more, stop within 8%. A first return to the pivot or to the 50-day average with a green score counts too.',
};
export function BetsRules() {
  return <>
    <DecisionStrip title="What rules out an entry" scope="Company evidence first · setup second"
      cards={[
        {label:'Business',name:'Four required checks',numbers:'Growth · trust · cash · 3× test',check:'Keep an unanswered check open until a filing confirms it.'},
        {label:'Setup',name:'Trend, base and signal',numbers:'All three required',check:'Wait for confirmation if any chart check is open.'},
        {label:'Risk',name:'8% maximum stop distance',numbers:'0.5% capital risk at the trigger',check:'Recheck the stop and size if the price moves beyond the trigger.',risk:true},
      ]}/>
    <div className="rb-card"><h3>The ten questions</h3>{QUESTIONS.map((q, i) => <div className="bt-q" key={q.id}><span className="k mut">{i + 1}</span><div><b>{q.q}</b><p>{RULE[q.id]}</p></div></div>)}
      <p>One line that is no makes the whole answer no. Something not known is never a yes and never a no. There is no total score on purpose.</p></div>
    <div className="rb-card"><h3>What follows from the answers</h3><ul><li>Company and chart pass: every rule met.</li><li>Closest to a buy: an entry signal today, or a chance of one at least four times the usual, and nothing about the company is no.</li><li>Company passes, chart does not: watch it and wait for the base.</li><li>Chart passes, company does not: leave it alone.</li><li>Your own tick can settle an open question on tailwind, catalyst or change. It cannot turn a no into a yes, and it does not change a chart rule.</li></ul></div>
    <div className="rb-card"><h3>Where your two texts differ</h3><ul><li>Breakout volume: the text asks for 1.5 times average, the playbook for a Volume Score of 70. The page asks for both.</li><li>Exit: the text uses four weekly closes, the playbook three daily closes and then the low of the third day. The site keeps your present sell rule, because it kept more of the gain in our test than the playbook’s.</li><li>A full recovery above the 200-day average needs a new base first. The page lists it as waiting.</li></ul></div>
    <div className="rb-card"><h3>The six stages</h3><ol style={{ margin: 0, paddingLeft: 20 }}>{STAGES.slice(1).map((s) => <li key={s}>{s}</li>)}</ol><p style={{ marginTop: 8 }}>The step from 3 to 4 is the one to look for: orders are known, sales are only starting.</p></div>
  </>;
}
