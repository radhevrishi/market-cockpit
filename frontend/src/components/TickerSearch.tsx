'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { parseListSymbol } from '@/lib/instrument-id';
import { loadUsStocks, searchIndianStocks } from '@/lib/stock-directory';
import { isBulkQuery } from '@/lib/watchlist-find';
import type { StockSearchHit } from '@/lib/portal-search';
import styles from './TickerSearch.module.css';

export interface TickerSuggestion {
  ticker: string;
  company: string;
  sector: string;
  price: number;
  changePercent: number;
  market?: 'IN' | 'US';
  exchange?: string;
}

interface TickerSearchProps {
  onSelect: (ticker: string, suggestion: TickerSuggestion | undefined, signal: AbortSignal) => void | boolean | Promise<void | boolean>;
  quotes?: TickerSuggestion[];
  isAdded?: (suggestion: TickerSuggestion) => boolean;
  placeholder?: string;
  allowBulk?: boolean;
  clearOnSelect?: boolean;
  onQueryChange?: (query: string) => void;
  dropdownLabel?: string;
  membershipFor?: (ticker: string) => string[];
  inputId?: string;
  inputLabel?: string;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

const NO_QUOTES: TickerSuggestion[] = [];
const suggestionKey = (s: TickerSuggestion) => `${s.market || 'IN'}:${s.exchange === 'BSE' ? 'BSE:' : ''}${s.ticker}`;

function directorySuggestion(stock: StockSearchHit): TickerSuggestion {
  return {
    ticker: stock.ticker, company: stock.name, sector: stock.sector ?? '',
    market: stock.market === 'us' ? 'US' : 'IN', exchange: stock.exchange, price: 0, changePercent: 0,
  };
}

export default function TickerSearch({
  onSelect, quotes = NO_QUOTES, isAdded, placeholder = 'Search by company name or ticker…',
  allowBulk = false, clearOnSelect = true, onQueryChange, dropdownLabel, membershipFor,
  inputId, inputLabel, autoFocus, invalid, describedBy,
}: TickerSearchProps) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [popup, setPopup] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [remote, setRemote] = useState<{ term: string; suggestions: TickerSuggestion[]; failed: boolean }>();
  const [submitting, setSubmitting] = useState(false);
  const [selectFailed, setSelectFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const submission = useRef<AbortController | null>(null);
  const eligible = popup && query.trim().length > 0 && !(allowBulk && isBulkQuery(query));
  const remoteTerm = eligible && parseListSymbol(query).t.length >= 2 ? query.trim() : '';

  useEffect(() => {
    if (!remoteTerm) return;
    const controller = new AbortController();
    const raw = parseListSymbol(remoteTerm);
    const timer = setTimeout(async () => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]);
      const lookups = [];
      if (raw.m !== 'US') lookups.push(searchIndianStocks(raw.t, signal, raw.x));
      if (allowBulk && raw.m !== 'IN') lookups.push(loadUsStocks());
      const results = await Promise.allSettled(lookups);
      if (controller.signal.aborted) return;
      const suggestions = results.flatMap(result => result.status === 'fulfilled' ? result.value.map(directorySuggestion) : []);
      setRemote({ term: remoteTerm, suggestions, failed: results.some(result => result.status === 'rejected') });
    }, 210);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [remoteTerm, allowBulk]);

  useEffect(() => () => submission.current?.abort(), []);

  const suggestions = useMemo(() => {
    if (!eligible) return [];
    const wanted = parseListSymbol(query);
    if (!wanted.t) return [];
    const matches = new Map<string, TickerSuggestion>();
    const extra = remote?.term === remoteTerm ? remote.suggestions : NO_QUOTES;
    for (const s of [...quotes, ...extra]) {
      const market = s.market ?? 'IN';
      if (wanted.m && market !== wanted.m) continue;
      if (wanted.x && (s.exchange || (market === 'IN' ? 'NSE' : 'US')) !== wanted.x) continue;
      if (!s.ticker.toUpperCase().includes(wanted.t) && !s.company.toUpperCase().includes(wanted.t)) continue;
      const key = suggestionKey(s);
      const existing = matches.get(key);
      if (!existing) matches.set(key, s);
      else if (!existing.exchange && s.exchange) matches.set(key, { ...existing, exchange: s.exchange });
    }
    function rank(s: TickerSuggestion) {
      const ticker = s.ticker.toUpperCase();
      return ticker === wanted.t ? 0 : ticker.startsWith(wanted.t) ? 1 : 2;
    }
    return [...matches.values()].sort((a, b) => rank(a) - rank(b) || a.ticker.localeCompare(b.ticker)).slice(0, 10);
  }, [eligible, query, remote, remoteTerm, quotes]);

  const showingOptions = eligible && suggestions.length > 0;
  const active = showingOptions ? suggestions.findIndex(s => suggestionKey(s) === selected) : -1;
  const waiting = Boolean(remoteTerm && remote?.term !== remoteTerm);

  function update(value: string) {
    setQuery(value);
    setPopup(!!value.trim());
    setSelected(undefined);
    setSelectFailed(false);
    onQueryChange?.(value);
  }

  function dismiss() {
    setPopup(false);
    setSelected(undefined);
  }

  async function pick(value: string, suggestion?: TickerSuggestion) {
    if (submission.current || (suggestion && isAdded?.(suggestion))) return;
    const controller = new AbortController();
    submission.current = controller;
    setSubmitting(true);
    setSelectFailed(false);
    dismiss();
    try {
      const ok = await onSelect(value, suggestion, controller.signal);
      if (ok !== false && !controller.signal.aborted) {
        const next = clearOnSelect ? '' : value;
        setQuery(next);
        if (next !== query) onQueryChange?.(next);
      }
    } catch {
      if (!controller.signal.aborted) setSelectFailed(true);
    } finally {
      if (!controller.signal.aborted) setSubmitting(false);
      submission.current = null;
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || submitting) return;
    if (event.key === 'Escape' && popup) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!query.trim()) return;
      event.preventDefault();
      if (!popup) { setPopup(true); return; }
      const indices = suggestions.flatMap((s, i) => isAdded?.(s) ? [] : [i]);
      if (!indices.length) return;
      const current = indices.indexOf(active);
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      const position = current < 0 && offset < 0 ? indices.length - 1 : (current + offset + indices.length) % indices.length;
      const index = indices[position];
      setSelected(suggestionKey(suggestions[index]));
      document.getElementById(`${id}-option-${index}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && query.trim()) {
      event.preventDefault();
      if (active >= 0) void pick(suggestions[active].ticker, suggestions[active]);
      else void pick(query.trim());
    }
  }

  return (
    <div className={styles.picker} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
    }}>
      <div className={styles.field}>
        <Search aria-hidden size={16} className={styles.icon} />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-label={inputLabel}
          aria-expanded={showingOptions}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-option-${active}` : undefined}
          aria-controls={`${id}-results`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-busy={submitting || undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          value={query}
          readOnly={submitting}
          placeholder={placeholder}
          onChange={event => update(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => { if (!submitting && query) setPopup(true); }}
          onPaste={event => {
            const text = event.clipboardData.getData('text');
            if (submitting || !allowBulk || !/[\r\n]/.test(text)) return;
            event.preventDefault();
            const { selectionStart, selectionEnd } = event.currentTarget;
            update(query.slice(0, selectionStart ?? 0) + text.replace(/[\r\n]+/g, ', ') + query.slice(selectionEnd ?? query.length));
          }}
        />
        {query && (
          <button type="button" className={styles.clear} aria-label="Clear ticker search" disabled={submitting}
            onClick={() => { update(''); inputRef.current?.focus(); }}>
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
      <div className={styles.dropdown} hidden={!eligible}>
        {eligible && dropdownLabel && <div className={styles.heading}>{dropdownLabel}</div>}
        <ul role="listbox" aria-label="Matching stocks" id={`${id}-results`} className={styles.results} hidden={!showingOptions}>
          {suggestions.map((s, index) => {
            const added = isAdded?.(s) ?? false;
            const symbol = s.market === 'US' ? `US:${s.ticker}` : s.exchange === 'BSE' ? `BSE:${s.ticker}` : s.ticker;
            const memberships = membershipFor?.(symbol) ?? [];
            return (
              <li key={suggestionKey(s)} id={`${id}-option-${index}`} role="option"
                aria-selected={index === active} aria-disabled={added || undefined}
                onMouseDown={event => event.preventDefault()}
                onClick={() => void pick(s.ticker, s)}>
                <div className={styles.details}>
                  <strong>{s.ticker}</strong>
                  {s.exchange && <span className={styles.venue}>{s.exchange}</span>}
                  {added && <span className={styles.venue}>In list</span>}
                  <div className={styles.company}>{s.company}{s.sector && s.sector !== '—' ? ` · ${s.sector}` : ''}</div>
                  {memberships.length > 0 && <div className={styles.memberships}>In {memberships.join(' · ')}</div>}
                </div>
                {s.price > 0 && <div className={styles.quote}>
                  <strong>{s.market === 'US' ? '$' : '₹'}{s.price.toLocaleString(s.market === 'US' ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 })}</strong>
                  <span style={{ color: s.changePercent >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
                    {s.changePercent >= 0 ? '+' : ''}{s.changePercent.toFixed(2)}%
                  </span>
                </div>}
              </li>
            );
          })}
        </ul>
        {eligible && !showingOptions && (
          <div className={styles.heading} role="status">{waiting ? 'Searching stocks…' : remote?.failed ? 'Some stock results are unavailable.' : 'No matching stocks.'}</div>
        )}
      </div>
      {submitting && <div className={styles.heading} role="status">Checking ticker…</div>}
      {selectFailed && <div className={styles.heading} role="alert">Could not complete the ticker selection. Try again.</div>}
    </div>
  );
}
