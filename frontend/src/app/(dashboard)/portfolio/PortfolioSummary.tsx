'use client';
import { dailyMove } from '@/lib/portfolio-performance';
import { useId, useState } from 'react';
import { Plus, Trash2, Edit3, Check, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { bookTotals, isPricedRow } from '@/lib/book-totals';
import { INCEPTION_CAPITAL_KEY, DEFAULT_INCEPTION_CAPITAL, INCEPTION_DATE_KEY, DEFAULT_INCEPTION_DATE } from './constants';
import { loadCashPositions, saveCashPositions, topSector, fmt, fmtPct } from './helpers';
import { type PortfolioRow, type CashPosition } from './types';

export function PortfolioSummary({ rows }: { rows: PortfolioRow[] }) {
  const id = useId();
  // Hooks must run unconditionally — keep them above the empty-rows guard.
  const [inceptionCapital, setInceptionCapital] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(INCEPTION_CAPITAL_KEY);
      const n = saved ? parseFloat(saved) : NaN;
      return isFinite(n) && n > 0 ? n : DEFAULT_INCEPTION_CAPITAL;
    } catch { return DEFAULT_INCEPTION_CAPITAL; }
  });
  const [inceptionDate, setInceptionDate] = useState<string>(() => {
    try { return localStorage.getItem(INCEPTION_DATE_KEY) || DEFAULT_INCEPTION_DATE; }
    catch { return DEFAULT_INCEPTION_DATE; }
  });
  const [editingInception, setEditingInception] = useState(false);
  const [tmpCapital, setTmpCapital] = useState<string>(String(inceptionCapital));
  const [tmpDate, setTmpDate] = useState<string>(inceptionDate);

  const saveInception = () => {
    const n = Number(tmpCapital);
    if (!isFinite(n) || n <= 0) { toast.error('Initial capital must be > 0'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tmpDate)) { toast.error('Date must be YYYY-MM-DD'); return; }
    setInceptionCapital(n);
    setInceptionDate(tmpDate);
    try {
      localStorage.setItem(INCEPTION_CAPITAL_KEY, String(n));
      localStorage.setItem(INCEPTION_DATE_KEY, tmpDate);
    } catch {}
    setEditingInception(false);
    toast.success('Inception updated');
  };
  const cancelInception = () => {
    setTmpCapital(String(inceptionCapital));
    setTmpDate(inceptionDate);
    setEditingInception(false);
  };

  // PATCH 1101zzz10 — Cash positions state.
  const [cashPositions, setCashPositions] = useState<CashPosition[]>(() => loadCashPositions());
  const [addingCash, setAddingCash] = useState(false);
  const [newCashLabel, setNewCashLabel] = useState('');
  const [newCashAmount, setNewCashAmount] = useState('');

  const persistCash = (next: CashPosition[]) => {
    setCashPositions(next);
    saveCashPositions(next);
  };
  const addCashPosition = () => {
    const label = newCashLabel.trim();
    const amount = Number(newCashAmount);
    if (!label) { toast.error('Cash label required (e.g. Savings, Liquid Fund)'); return; }
    if (!isFinite(amount) || amount <= 0) { toast.error('Amount must be > 0'); return; }
    const pos: CashPosition = {
      id: `cash_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label, amount, addedAt: new Date().toISOString(),
    };
    persistCash([...cashPositions, pos]);
    setNewCashLabel(''); setNewCashAmount(''); setAddingCash(false);
    toast.success(`Added cash position: ${label}`);
  };
  const removeCashPosition = (id: string) => {
    const pos = cashPositions.find(p => p.id === id);
    persistCash(cashPositions.filter(p => p.id !== id));
    if (pos) toast.success(`Removed ${pos.label}`);
  };
  const updateCashAmount = (id: string, amount: number) => {
    if (!isFinite(amount) || amount < 0) return;
    persistCash(cashPositions.map(p => p.id === id ? { ...p, amount } : p));
  };

  const totalCash = cashPositions.reduce((s, c) => s + c.amount, 0);

  if (rows.length === 0 && cashPositions.length === 0) return null;

  const totals = bookTotals(rows);
  const priced = rows.filter(isPricedRow);
  const { profit: dayPnl, count: dayCount, pct: dayPct, mixed, day } = dailyMove(priced);
  const gainers = priced.filter(row => row.pnl > 0).length;
  const losers = priced.filter(row => row.pnl < 0).length;
  const priceCoverage = `${totals.pricedCount} of ${rows.length} holdings priced`;
  const incomplete = totals.unpricedCount > 0;
  const best = priced.length >= 2 ? priced.reduce((a, b) => a.pnlPercent > b.pnlPercent ? a : b) : null;
  const worst = priced.length >= 2 ? priced.reduce((a, b) => a.pnlPercent < b.pnlPercent ? a : b) : null;
  const top = topSector(priced);

  const totalWealth = incomplete ? null : totals.current + totalCash;
  const balanceChange = totalWealth === null ? null : totalWealth - inceptionCapital;
  const equityPct = totalWealth ? (totals.current / totalWealth) * 100 : 0;
  const signedValue = (amount: number) => `${amount < 0 ? '-' : ''}${fmt(Math.abs(amount))}`;

  const cards = [
    {
      label: incomplete ? 'PRICED EQUITY VALUE' : 'CURRENT EQUITY VALUE',
      value: priced.length > 0 ? fmt(totals.current) : '—',
      sub: incomplete ? priceCoverage : undefined,
      color: 'var(--mc-text-0)',
    },
    {
      label: 'UNREALIZED P&L',
      value: totals.pnl === null ? '—' : `${signedValue(totals.pnl)}${totals.pnlPct === null ? '' : ` (${fmtPct(totals.pnlPct)})`}`,
      sub: incomplete ? priceCoverage : undefined,
      color: totals.pnl === null ? 'var(--mc-text-0)' : totals.pnl >= 0 ? '#10B981' : '#EF4444',
    },
    {
      label: 'DAY P&L',
      value: dayPnl === null ? '—' : signedValue(dayPnl) + (dayPct === null ? '' : ' (' + fmtPct(dayPct) + ')'),
      sub: mixed ? 'Day move unavailable · mixed quote dates' : dayCount + ' of ' + rows.length + ' with previous prices · ' + (day ?? 'date unavailable'),
      color: dayPnl === null ? 'var(--mc-text-0)' : dayPnl >= 0 ? '#10B981' : '#EF4444',
    },
    ...(totalCash > 0 ? [{
      label: 'TOTAL WEALTH',
      value: totalWealth === null ? '—' : fmt(totalWealth),
      sub: incomplete ? priceCoverage : `${equityPct.toFixed(0)}% equity · ${(100 - equityPct).toFixed(0)}% cash`,
      color: '#60A5FA',
    }, {
      label: 'CASH BALANCE',
      value: fmt(totalCash),
      sub: cashPositions.length === 1 ? cashPositions[0].label : `${cashPositions.length} buckets`,
      color: '#FBBF24',
    }] : []),
    { label: 'INVESTED VALUE', value: fmt(totals.investedAll), color: 'var(--mc-text-0)' },
    {
      label: 'HOLDINGS',
      value: `${rows.length}`,
      sub: `${gainers} ↑  ${losers} ↓${incomplete ? `  ${totals.unpricedCount} unpriced` : ''}`,
      color: 'var(--mc-text-0)',
    },
    ...(top ? [{
      label: 'TOP SECTOR',
      value: top.sector,
      sub: `${top.pct.toFixed(0)}% of priced equity${top.mappedPct < 60 ? ` · ${top.mappedPct.toFixed(0)}% mapped` : ''}`,
      color: '#60A5FA',
    }] : []),
    { label: 'BEST PERFORMER', value: best ? best.symbol : '—', sub: best ? fmtPct(best.pnlPercent) : 'needs 2+ priced holdings', color: '#10B981' },
    { label: 'WORST PERFORMER', value: worst ? worst.symbol : '—', sub: worst ? fmtPct(worst.pnlPercent) : 'needs 2+ priced holdings', color: '#EF4444' },
    { label: 'INITIAL CAPITAL', value: fmt(inceptionCapital), sub: new Date(inceptionDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }), color: 'var(--mc-text-0)' },
    {
      label: 'CHANGE VS INITIAL CAPITAL',
      value: balanceChange === null ? '—' : `${signedValue(balanceChange)} (${fmtPct(balanceChange / inceptionCapital * 100)})`,
      sub: incomplete ? 'Requires a price for every holding' : 'Not a return: money taken out counts as a fall',
      color: 'var(--mc-text-2)', // not a return: money taken out would look like a loss
    },
  ];

  return (
    <>
      {/* Inception editor — collapsed by default, opens on click. */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10,
        padding: '8px 12px', backgroundColor: 'var(--mc-bg-2)',
        border: '1px solid var(--mc-border-2)', borderRadius: 8,
        flexWrap: 'wrap',
      }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--mc-text-3)', letterSpacing: '0.5px' }}>📍 INCEPTION:</span>
        {!editingInception ? (
          <>
            <span style={{ fontSize: 13, color: 'var(--mc-text-1)', fontWeight: 700 }}>
              {fmt(inceptionCapital)} · {new Date(inceptionDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
            </span>
            <button type="button" aria-label="Edit portfolio inception" onClick={() => { setTmpCapital(String(inceptionCapital)); setTmpDate(inceptionDate); setEditingInception(true); }}
              style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 5,
                background: 'transparent', border: '1px solid var(--mc-border-2)', color: 'var(--mc-text-2)', cursor: 'pointer' }}>
              <Edit3 size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />Edit
            </button>
          </>
        ) : (
          <>
            <label htmlFor={`${id}-capital`} style={{ fontSize: 11, color: 'var(--mc-text-3)' }}>Initial capital (₹)</label>
            <input id={`${id}-capital`} type="number" step="any" inputMode="decimal" value={tmpCapital} onChange={e => setTmpCapital(e.target.value)}
              style={{ fontSize: 13, padding: '4px 8px', background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-2)',
                borderRadius: 5, color: 'var(--mc-text-1)', fontFamily: 'ui-monospace, monospace', width: 130 }}
              placeholder="3540000" />
            <label htmlFor={`${id}-date`} style={{ fontSize: 11, color: 'var(--mc-text-3)' }}>Inception date</label>
            <input id={`${id}-date`} type="date" value={tmpDate} onChange={e => setTmpDate(e.target.value)}
              style={{ fontSize: 13, padding: '4px 8px', background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-2)',
                borderRadius: 5, color: 'var(--mc-text-1)', fontFamily: 'ui-monospace, monospace' }} />
            <button onClick={saveInception}
              style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 5,
                background: '#10B981', border: 'none', color: 'white', cursor: 'pointer' }}>
              <Check size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />Save
            </button>
            <button onClick={cancelInception}
              style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 5,
                background: 'transparent', border: '1px solid var(--mc-border-2)', color: 'var(--mc-text-2)', cursor: 'pointer' }}>
              <X size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />Cancel
            </button>
          </>
        )}
      </div>

      {/* PATCH 1101zzz10 — Cash positions bar. Mirrors the inception bar's
          visual language so the two read as a pair. List inline; add via
          the "+ Add Cash" button which expands two compact inputs. */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16,
        padding: '8px 12px', backgroundColor: 'var(--mc-bg-2)',
        border: '1px solid var(--mc-border-2)', borderRadius: 8,
        flexWrap: 'wrap',
      }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#FBBF24', letterSpacing: '0.5px' }}>💵 CASH:</span>
        {cashPositions.length === 0 && !addingCash && (
          <span style={{ fontSize: 12, color: 'var(--mc-text-3)' }}>Add savings, liquid funds or fixed deposits to your wealth total</span>
        )}
        {cashPositions.map(c => (
          <span key={c.id} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            fontSize: 12, fontWeight: 700, color: 'var(--mc-text-1)',
            background: 'var(--mc-bg-1)', padding: '4px 8px', borderRadius: 5,
            border: '1px solid var(--mc-border-2)',
          }}>
            <span style={{ color: '#FBBF24' }}>{c.label}</span>
            <input
              type="number"
              step="any"
              aria-label={`Cash amount for ${c.label} in rupees`}
              value={c.amount}
              onChange={e => updateCashAmount(c.id, parseFloat(e.target.value) || 0)}
              style={{ width: 100, fontSize: 12, fontWeight: 700, padding: '2px 6px',
                background: 'var(--mc-bg-0)', border: '1px solid var(--mc-border-2)',
                borderRadius: 3, color: 'var(--mc-text-1)',
                fontFamily: 'ui-monospace, monospace' }}
              title={`Editable. Added ${new Date(c.addedAt).toLocaleDateString('en-IN')}`}
            />
            <button type="button" onClick={() => removeCashPosition(c.id)} aria-label={`Remove cash position ${c.label}`}
              style={{ background: 'transparent', border: 'none', color: '#EF4444',
                cursor: 'pointer', padding: 2, display: 'inline-flex', alignItems: 'center' }}>
              <Trash2 size={12} />
            </button>
          </span>
        ))}
        {addingCash ? (
          <>
            <input aria-label="Cash position label" value={newCashLabel} onChange={e => setNewCashLabel(e.target.value)}
              placeholder="Label (Savings, Liquid Fund...)"
              style={{ fontSize: 12, padding: '4px 8px', background: 'var(--mc-bg-1)',
                border: '1px solid var(--mc-border-2)', borderRadius: 5,
                color: 'var(--mc-text-1)', width: 180 }} />
            <input aria-label="Cash amount in rupees" type="number" step="any" inputMode="decimal" value={newCashAmount} onChange={e => setNewCashAmount(e.target.value)}
              placeholder="Amount ₹"
              style={{ fontSize: 12, padding: '4px 8px', background: 'var(--mc-bg-1)',
                border: '1px solid var(--mc-border-2)', borderRadius: 5,
                color: 'var(--mc-text-1)', fontFamily: 'ui-monospace, monospace', width: 110 }} />
            <button onClick={addCashPosition}
              style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 5,
                background: '#10B981', border: 'none', color: 'white', cursor: 'pointer' }}>
              <Check size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />Save
            </button>
            <button onClick={() => { setAddingCash(false); setNewCashLabel(''); setNewCashAmount(''); }}
              style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 5,
                background: 'transparent', border: '1px solid var(--mc-border-2)',
                color: 'var(--mc-text-2)', cursor: 'pointer' }}>
              <X size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />Cancel
            </button>
          </>
        ) : (
          <button onClick={() => setAddingCash(true)}
            style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 5,
              background: 'transparent', border: '1px solid #FBBF24', color: '#FBBF24', cursor: 'pointer' }}>
            <Plus size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />Add Cash
          </button>
        )}
        {!addingCash && cashPositions.length > 0 && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--mc-text-3)' }}>
            = {fmt(totalCash)}
          </span>
        )}
      </div>

      <div className="mc-grid-2-mobile" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        {cards.map(c => (
          <div key={c.label} style={{ backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '12px', padding: '16px' }}>
            <div style={{ fontSize: '10px', color: 'var(--mc-text-3)', marginBottom: '6px', fontWeight: '600', letterSpacing: '0.5px' }}>{c.label}</div>
            <div style={{ fontSize: '20px', fontWeight: '700', color: c.color }}>{c.value}</div>
            {c.sub && <div style={{ fontSize: '11px', color: 'var(--mc-text-4)', marginTop: '2px' }}>{c.sub}</div>}
          </div>
        ))}
      </div>
    </>
  );
}
