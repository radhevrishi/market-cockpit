// zzz1355 — the Portfolio Catalysts page load (/api/v1/portfolio/evidence GET) sends each ledger
// cut to what the browser reads. Nothing here is written back: the stored ledger keeps every field.
//   · documents a period only listed (outcome not_selected): one copy per ledger (the first period that
//     lists it — same order ledgerDocuments() keeps) and only the fields prior-quarter planning reads;
//   · summary.events of a period whose own `events` list is filled, and of every older period
//     (the card builds from period.events; older summaries are read only for flags);
//   · run_log (server observability, no card reads it).
// Kept in full: runs (prior-quarter plan reads them), status_history, facts, events, variables, baseline.
import type { CompanyLedger } from './evidence-ledger';

const LISTED_KEEP = ['id', 'url', 'label', 'kind', 'source', 'tier', 'period', 'date_iso', 'outcome'] as const;

export function slimLedgerForCard(l: CompanyLedger | null | undefined): CompanyLedger | null {
  if (!l) return l ?? null;
  const out: any = { ...l, periods: {} };
  delete out.run_log;
  const seen = new Set<string>();
  for (const [k, p0] of Object.entries(l.periods || {})) {
    const p: any = { ...p0 };
    if (p.summary && Array.isArray(p.summary.events) && (k !== l.latest_period || (Array.isArray(p.events) && p.events.length))) {
      const { events: _drop, ...rest } = p.summary;
      p.summary = rest;
    }
    p.documents = (p.documents || []).flatMap((d: any) => {
      if (!d || d.outcome !== 'not_selected') return [d];
      if (d.id && seen.has(d.id)) return [];
      if (d.id) seen.add(d.id);
      const o: any = {};
      for (const f of LISTED_KEEP) if (f in d) o[f] = d[f];
      return [o];
    });
    out.periods[k] = p;
  }
  return out as CompanyLedger;
}
