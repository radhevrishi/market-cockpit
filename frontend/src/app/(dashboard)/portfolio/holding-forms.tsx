'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check, X } from 'lucide-react';
import TickerSearch, { type TickerSuggestion } from '@/components/TickerSearch';
import { readNseQuotes } from '@/lib/stock-directory';
import { type PortfolioHolding, type StockQuote } from './types';
import styles from './holding-forms.module.css';

type HoldingPatch = { entryPrice: number; quantity: number; notes: string };
type Issue = { field?: 'symbol' | 'price' | 'quantity'; message: string };

function useHoldingSave() {
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);

  async function save(write: () => Promise<boolean>) {
    if (running.current) return false;
    const active = document.activeElement;
    running.current = true;
    setSaving(true);
    setIssue(null);
    try {
      if (await write()) return true;
    } catch {
      // Retain every field so the user can review or correct the draft.
    } finally {
      running.current = false;
      setSaving(false);
    }
    setIssue({ message: 'Save could not be confirmed. Review the portfolio status and your entries.' });
    if (active instanceof HTMLElement) {
      requestAnimationFrame(() => { if (active.isConnected) active.focus({ preventScroll: true }); });
    }
    return false;
  }

  return { saving, issue, setIssue, save };
}

function readHolding(form: HTMLFormElement): { patch: HoldingPatch } | { issue: Issue } {
  const data = new FormData(form);
  const entryPrice = Number(data.get('price'));
  const quantity = Number(data.get('quantity'));
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return { issue: { field: 'price', message: 'Enter an entry price greater than zero.' } };
  if (!Number.isFinite(quantity) || quantity <= 0) return { issue: { field: 'quantity', message: 'Enter a quantity greater than zero.' } };
  if (!Number.isFinite(entryPrice * quantity)) return { issue: { field: 'quantity', message: 'Use a smaller entry price or quantity.' } };
  return { patch: { entryPrice, quantity, notes: String(data.get('notes') ?? '') } };
}

function focusIssue(id: string, issue: Issue) {
  if (issue.field) document.getElementById(`${id}-${issue.field}`)?.focus();
}

function cancelOnEscape(event: KeyboardEvent, saving: boolean, cancel: () => void) {
  if (event.key === 'Escape' && !saving && !event.nativeEvent.isComposing) {
    event.preventDefault();
    cancel();
  }
}

function HoldingFields({ id, issue, holding, quote }: {
  id: string;
  issue: Issue | null;
  holding?: HoldingPatch;
  quote?: number;
}) {
  const priceRef = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.fields}>
      <div>
        <label htmlFor={`${id}-price`}>Entry price (₹)</label>
        <input ref={priceRef} id={`${id}-price`} name="price" type="number" step="any" inputMode="decimal" required
          defaultValue={holding?.entryPrice} autoFocus={!!holding}
          aria-invalid={issue?.field === 'price' || undefined}
          aria-describedby={issue?.field === 'price' ? `${id}-issue` : undefined} />
        {!!quote && <button type="button" className={styles.priceHint} onClick={() => {
          if (priceRef.current) {
            priceRef.current.value = quote.toFixed(2);
            priceRef.current.focus();
          }
        }}>Use quote ₹{quote.toFixed(2)}</button>}
      </div>
      <div>
        <label htmlFor={`${id}-quantity`}>Quantity</label>
        <input id={`${id}-quantity`} name="quantity" type="number" step="any" inputMode="decimal" required
          defaultValue={holding?.quantity}
          aria-invalid={issue?.field === 'quantity' || undefined}
          aria-describedby={issue?.field === 'quantity' ? `${id}-issue` : undefined} />
      </div>
      <div>
        <label htmlFor={`${id}-notes`}>Notes (optional)</label>
        <input id={`${id}-notes`} name="notes" defaultValue={holding?.notes} />
      </div>
    </div>
  );
}

export function AddHoldingForm({ onAdd, onCancel, quotes }: {
  onAdd: (h: PortfolioHolding) => Promise<boolean>;
  onCancel: () => void;
  quotes: StockQuote[];
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ ticker: string; price?: number }>();
  const { saving, issue, setIssue, save } = useHoldingSave();
  const searchSuggestions = useMemo((): TickerSuggestion[] => quotes.map(q => ({
    ticker: q.ticker, company: q.company || q.ticker, sector: q.sector || '',
    price: q.price || 0, changePercent: q.changePercent || 0,
  })), [quotes]);
  const shownQuote = picked?.ticker === query && (picked.price ?? 0) > 0 ? picked.price : undefined;

  useEffect(() => {
    if (!picked || picked.ticker !== query || picked.price || !/^[A-Z0-9&-]+$/.test(query)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]);
    void readNseQuotes([query], signal).then(quotes => {
      if (controller.signal.aborted) return;
      const price = quotes.find(quote => quote.ticker === query)?.price;
      if (price && Number.isFinite(price) && price > 0) setPicked({ ticker: query, price });
    }).catch(() => { /* Keep the editable cost basis when the quote is unavailable. */ });
    return () => controller.abort();
  }, [picked, query]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const symbol = query.trim().toUpperCase().replace(/^(NSE|BSE|BOM|MCX):/, '');
    if (!/^[A-Z0-9&-]+$/.test(symbol)) {
      const problem: Issue = { field: 'symbol', message: 'Choose a stock or enter its ticker.' };
      setIssue(problem);
      focusIssue(id, problem);
      return;
    }
    const result = readHolding(event.currentTarget);
    if ('issue' in result) {
      setIssue(result.issue);
      focusIssue(id, result.issue);
      return;
    }
    void save(() => onAdd({
      symbol, ...result.patch, weight: 0, addedAt: new Date().toISOString(),
      notes: result.patch.notes.trim() || undefined,
    }));
  }

  return (
    <form className={styles.card} aria-labelledby={`${id}-title`} aria-busy={saving || undefined} noValidate onSubmit={submit}
      onKeyDown={event => cancelOnEscape(event, saving, onCancel)}>
      <h2 id={`${id}-title`}>Add holding</h2>
      <fieldset disabled={saving}>
        <div className={styles.stockField}>
          <label htmlFor={`${id}-symbol`}>Stock ticker</label>
          <TickerSearch inputId={`${id}-symbol`} autoFocus invalid={issue?.field === 'symbol'}
            describedBy={issue?.field === 'symbol' ? `${id}-issue` : undefined}
            onSelect={(ticker, suggestion) => {
              const normalized = ticker.toUpperCase();
              setQuery(normalized);
              setPicked(suggestion?.exchange === 'BSE' ? undefined : { ticker: normalized, price: suggestion?.price });
              setIssue(null);
            }}
            onQueryChange={setQuery} quotes={searchSuggestions} clearOnSelect={false} />
        </div>
        <HoldingFields id={id} issue={issue} quote={shownQuote} />
        {issue && <p className={styles.issue} id={`${id}-issue`} role="alert">{issue.message}</p>}
        <div className={styles.actions}>
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className={styles.primary}>{saving ? 'Saving…' : 'Add to Portfolio'}</button>
        </div>
      </fieldset>
    </form>
  );
}

export function EditableCell({ value, onSave, fieldLabel, symbol, type = 'price' }: {
  value: number;
  onSave: (v: number) => Promise<boolean>;
  fieldLabel: string;
  symbol: string;
  type?: 'price' | 'qty';
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const { saving, issue, setIssue, save } = useHoldingSave();
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const name = `${fieldLabel} for ${symbol}`;

  useLayoutEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [editing]);

  function close() {
    setIssue(null);
    restoreFocus.current = true;
    setEditing(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(new FormData(event.currentTarget).get('value'));
    if (!Number.isFinite(value) || value <= 0) {
      setIssue({ field: 'price', message: `Enter a ${fieldLabel.toLowerCase()} greater than zero.` });
      document.getElementById(`${id}-value`)?.focus();
      return;
    }
    if (await save(() => onSave(value))) close();
  }

  if (!editing) {
    return (
      <button ref={trigger} type="button" className={styles.cellTrigger} aria-label={`Edit ${name}`} onClick={() => setEditing(true)}>
        {type === 'price' ? `₹${value.toFixed(2)}` : String(value)}
      </button>
    );
  }

  return (
    <form className={styles.cell} aria-label={`Edit ${name}`} aria-busy={saving || undefined} noValidate onSubmit={submit}
      onKeyDown={event => cancelOnEscape(event, saving, close)}>
      <div className={styles.cellFields}>
        <input id={`${id}-value`} type="number" name="value" aria-label={name} step="any" inputMode="decimal" defaultValue={value}
          autoFocus readOnly={saving} required aria-invalid={issue?.field === 'price' || undefined}
          aria-describedby={issue ? `${id}-issue` : undefined} />
        <button type="submit" disabled={saving} aria-label={`Save ${name}`}><Check size={16} aria-hidden /></button>
        <button type="button" disabled={saving} aria-label={`Cancel editing ${name}`} onClick={close}><X size={16} aria-hidden /></button>
      </div>
      {issue && <p className={styles.issue} id={`${id}-issue`} role="alert">{issue.message}</p>}
    </form>
  );
}

export function EditHoldingRow({ row, colSpan, onSave, onCancel }: {
  row: { symbol: string; entryPrice: number; quantity: number; notes?: string };
  colSpan: number;
  onSave: (patch: HoldingPatch) => Promise<boolean>;
  onCancel: () => void;
}) {
  const id = useId();
  const { saving, issue, setIssue, save } = useHoldingSave();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = readHolding(event.currentTarget);
    if ('issue' in result) {
      setIssue(result.issue);
      focusIssue(id, result.issue);
      return;
    }
    void save(() => onSave(result.patch));
  }

  return (
    <tr>
      <td colSpan={colSpan} className={styles.editorRow}>
        <form aria-labelledby={`${id}-title`} aria-busy={saving || undefined} noValidate onSubmit={submit}
          onKeyDown={event => cancelOnEscape(event, saving, onCancel)}>
          <h2 id={`${id}-title`}>Edit {row.symbol}</h2>
          <fieldset className={styles.rowFields} disabled={saving}>
            <HoldingFields id={id} issue={issue} holding={{ ...row, notes: row.notes ?? '' }} />
            {issue && <p id={`${id}-issue`} className={styles.issue} role="alert">{issue.message}</p>}
            <div className={styles.actions}>
              <button type="button" onClick={onCancel}>Cancel</button>
              <button type="submit" className={styles.primary}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </fieldset>
        </form>
      </td>
    </tr>
  );
}
