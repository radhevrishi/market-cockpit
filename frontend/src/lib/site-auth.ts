// ═══════════════════════════════════════════════════════════════════════════
// SITE AUTH — one owner, one password.                               (zzz778)
//
// Before this, anyone on the internet could read /api/v1/book/state (every
// holding, entry price, quantity and the Telegram chat id), read and OVERWRITE
// /api/portfolio and /api/v1/book/sync (the admin chat id — shipped in the
// client bundle — was a write bypass), and trigger paid AI reads.
//
// Now:
//   · every PAGE needs the owner's login cookie (→ /login otherwise);
//   · every PERSONAL-DATA or AI-SPENDING API needs the cookie OR a service
//     key (x-mc-key header or ?secret=) — GitHub Actions, the Cloudflare
//     worker and the app's own server-side self-fetches use the key;
//   · public market-data APIs stay open (the scheduled Claude briefs read
//     /api/v1/earnings/graded*).
//
// Browser sessions use opaque tokens validated by site-session.ts. Owner
// credentials also bind server-side integrations to the configured owner.
// ═══════════════════════════════════════════════════════════════════════════

export const SITE_COOKIE = 'mc_site';
export const SITE_COOKIE_MAX_AGE_S = 30 * 24 * 3600;

/** Personal data or paid AI. Cookie or service key required. */
export const PROTECTED_API_PREFIXES = [
  '/api/v1/command-center/early-change', // reads the authenticated research archives
  '/api/v1/hidden-strength',
  '/api/v1/guidance-board',
  '/api/v1/ops/controls',
  '/api/v1/system-health',
  '/api/system/health',
  '/api/portfolio',
  '/api/watchlist',
  '/api/v1/book/',
  '/api/v1/portfolio',
  '/api/v1/ai-gainers/research',
  '/api/v1/india/ai-summary',
  '/api/v1/haiku/',
  '/api/v1/nse-results',         // zzz875 — NSE financial-results list written by the GitHub collector
  '/api/v1/guidance-requests',   // zzz865 — owner's read-first company list (writes)
  '/api/v1/special-focus',       // zzz780 — research memory
  '/api/v1/us-book',             // zzz790 — US book: holdings, cash, bench
  '/api/v1/catalyst/',            // zzz809 — filing reader (fetches documents; owner only); zzz825 us-filings (SEC lists)
  '/api/v1/us-thesis',           // zzz790 — US ledgers, reads (paid AI), special focus
  '/api/v1/thesis-ai',           // zzz837 — AI thesis-type resolver (paid AI, owner only)
  '/api/v1/ai-verify',           // zzz854 — AI verification queue (paid AI; cron uses the x-cron-secret header)
  '/api/v1/guidance-docs',       // zzz857 — company guidance documents (collector ingest uses the x-cron-secret header)
  '/api/v1/results-pdf',         // zzz879 — India results PDF backup (paid AI; cron uses the x-cron-secret header)
  '/api/v1/bets/review',
  '/api/v1/bets/overall',        // zzz1503 — AI review of the whole list (POST is paid AI, on the owner's click)
  '/api/v1/guidance-ai-check',   // zzz1193 — guidance AI check (POST is paid AI, on the owner's click)
  '/api/v1/guidance-extract',    // zzz857 — AI guidance extractor (paid AI; cron uses the x-cron-secret header)
  // zzz882 security audit: paid-AI and job-starting routes that were open to anyone
  '/api/v1/us/ai-summary',       // paid AI + fetches a filing URL
  '/api/v1/ai/desk',             // paid AI (score-ai-ledger cron sends x-cron-secret)
  '/api/v1/ai-gainers',          // paid AI (daily-research sends x-mc-key)
  '/api/v1/user-state',          // zzz883 — the owner's personal data (book, decisions, theses, ledgers)
  '/api/v1/intel-archive',
  '/api/v1/company-intel',       // Owner uploads, including the per-ticker index
  '/api/v1/company-library',     // Retained document passages and extraction history
  '/api/v1/company/',            // zzz892 — one record per company (reads the Postgres record of truth)
  '/api/v1/mcp',                 // zzz893 — read-only data connection for Claude
  '/api/v1/ai-eval',             // zzz883 — AI golden-set evaluation (paid AI)
  '/api/v1/guidance-diagnose',   // zzz909 — per-company guidance pipeline trace (workflow sends x-cron-secret)
  '/api/v1/transformational',    // zzz1166 — Transformational Gainers (reads the book's research; /ai is paid AI)
  '/api/v1/cb-founder-moat',     // zzz1231 — founder-led / moat AI read (paid AI)
  '/api/v1/tradebook',           // zzz1231 — the owner's broker tradebook (personal data)
  '/api/v1/screener-data',       // zzz1234 — screener.in screens from our data (includes the portfolio list)
  '/api/v1/choke-themes',       // zzz1174 — Choke-Point Themes (POST is paid AI, on the owner's click)
  '/api/v1/special-situations/demand', // includes the owner's saved bottleneck research
  '/api/v1/hundred-baggers',     // zzz1178 — Future 100-baggers (POST is paid AI, on the owner's click)
  '/api/v1/search',              // zzz1051 — document search (paid embeddings / rerank within small daily ceilings)
  '/api/v1/ai-runs',             // zzz1050 — AI call records (models, costs, outcomes, document ids)
  '/api/v1/price-alerts',        // zzz1054 — the owner's price alerts and what fired (personal data)
  '/api/v1/allocation-signals',  // the owner's portfolio allocation strategy
  '/api/v1/ai-screeners',        // zzz1408 — marks the owner's holdings; was open without login
  '/api/v1/review',              // zzz1485 — week, month and year review of his book
  '/api/v1/autopilot',           // zzz1483 — automatic alerts, trades noted from his book, message settings
  '/api/v1/push',                // zzz1063 — phone / browser push subscriptions and test pushes
] as const;

/** Never gated: the login flow itself, and machine endpoints with their own auth. */
export const PUBLIC_PAGE_PATHS = ['/login'];

export function isProtectedApi(path: string): boolean {
  return PROTECTED_API_PREFIXES.some((p) => p.endsWith('/') ? path.startsWith(p) : path === p || path.startsWith(`${p}/`));
}

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function sitePassword(): string | null {
  const p = process.env.MC_SITE_PASSWORD || '';
  return p.length >= 8 ? p : null;
}

export async function ownerCredentialFingerprint(): Promise<string | null> {
  const p = sitePassword();
  return p ? sha256Hex(`mc-site:v1:${p}`) : null;
}

/** Constant-time string compare (length leaks only). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Machine keys already configured on Railway. Short values are ignored. */
export function serviceKeys(): string[] {
  return [process.env.MC_API_KEY, process.env.CRON_SECRET, process.env.PROXY_SECRET, process.env.MC_BOT_SECRET]
    .filter((k): k is string => typeof k === 'string' && k.length >= 12);
}

export function hasServiceKey(provided: string | null | undefined): boolean {
  if (!provided) return false;
  return serviceKeys().some((k) => safeEqual(k, provided));
}
