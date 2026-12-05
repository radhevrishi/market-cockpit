'use client';

import { useTheme } from '@/contexts/ThemeContext';
import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Key, ExternalLink, Check, Info, RefreshCw, Globe, Shield, User, Save, Moon, Sun } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
// PATCH 0557 — BUG-AUDIT-2: backend-degraded banner.
import DegradedBanner from '@/components/DegradedBanner';

// ─── Types ────────────────────────────────────────────────────────────────────

interface AiStatus {
  ai_available: boolean;
  anthropic_key_configured: boolean;
  message: string;
}

interface HealthResponse {
  services?: {
    ai?: 'configured' | 'not_configured' | 'present';
    alpha_vantage?: 'configured' | 'not_configured' | 'present';
  };
}

interface UserProfile {
  id: string;
  user_id: string;
  display_name: string | null;
  timezone: string;
  preferred_markets: string[];
  preferred_themes: string[];
  notification_channels: Record<string, boolean>;
}

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="bg-[var(--mc-bg-1)] border border-[var(--mc-border-2)] rounded-xl overflow-hidden">
      <div className="flex items-center gap-2.5 px-5 py-4 border-b border-[var(--mc-border-2)] bg-[var(--mc-bg-2)]">
        <Icon className="w-4 h-4 text-[var(--mc-info)]" />
        <h2 className="text-sm font-semibold text-[var(--mc-text-0)]">{title}</h2>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function Row({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between py-3 border-b border-[var(--mc-border-1)] last:border-0 gap-4">
      <div className="min-w-0">
        <p className="text-sm text-[var(--mc-text-0)] font-medium">{label}</p>
        {description && <p className="text-xs text-[var(--mc-text-3)] mt-0.5">{description}</p>}
      </div>
      <div className="min-w-0 max-w-full">{children}</div>
    </div>
  );
}

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${
      ok
        ? 'bg-green-500/20 border-green-500/30 text-green-400'
        : 'bg-red-500/20 border-red-500/30 text-red-400'
    }`}>
      {ok ? <Check className="w-3 h-3" /> : <span>×</span>}
      {label}
    </span>
  );
}

// ─── Display Preferences (localStorage + backend sync) ────────────────────────

const PREF_KEY = 'mc_prefs';
const TIMEZONE_OPTIONS = [
  { value: 'Asia/Kolkata', label: 'IST — India Standard Time (UTC+5:30)' },
  { value: 'UTC', label: 'UTC — Coordinated Universal Time' },
  { value: 'America/New_York', label: 'EST/EDT — US Eastern Time' },
  { value: 'America/Los_Angeles', label: 'PST/PDT — US Pacific Time' },
  { value: 'Europe/London', label: 'GMT/BST — UK Time' },
  { value: 'Europe/Berlin', label: 'CET/CEST — Central European Time' },
  { value: 'Asia/Singapore', label: 'SGT — Singapore Time (UTC+8)' },
  { value: 'Asia/Tokyo', label: 'JST — Japan Standard Time (UTC+9)' },
];

const REFRESH_INTERVALS = [
  { value: '15000', label: 'Every 15 seconds' },
  { value: '30000', label: 'Every 30 seconds' },
  { value: '60000', label: 'Every 1 minute' },
  { value: '300000', label: 'Every 5 minutes' },
];

function getLocalPrefs() {
  if (typeof window === 'undefined') return {};
  try { return JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}'); } catch { return {}; }
}

function saveLocalPrefs(p: Record<string, string>) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

function DisplayPrefs() {
  const qc = useQueryClient();
  const [prefs, setPrefs] = useState<Record<string, string>>({});
  const { theme, setTheme } = useTheme();
  const isDark = theme !== 'light';
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Get browser's local timezone
  const getBrowserTimezone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return 'UTC';
    }
  };

  // Load local prefs immediately, with browser timezone as default
  useEffect(() => {
    const localPrefs = getLocalPrefs();
    setPrefs(p => ({
      ...p,
      ...localPrefs,
      timezone: localPrefs.timezone || getBrowserTimezone(),
    }));
  }, []);

  // Load backend profile and merge into prefs
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ['auth', 'me'],
    queryFn: async () => { const { data } = await api.get('/auth/me'); return data; },
    staleTime: 5 * 60_000,
    retry: 1,
  });

  // When backend profile loads, merge markets + timezone
  useEffect(() => {
    if (!profile) return;
    setPrefs(p => ({
      ...p,
      markets: profile.preferred_markets?.join(',') ?? p.markets,
      timezone: profile.timezone ?? p.timezone ?? getBrowserTimezone(),
    }));
  }, [profile]);

  const profileMutation = useMutation({
    mutationFn: (updates: Partial<UserProfile>) => api.patch('/auth/me', updates),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });

  const set = (key: string, value: string) => setPrefs(p => ({ ...p, [key]: value }));

  const toggleTheme = () => setTheme(isDark ? 'light' : 'dark');

  const handleSave = async () => {
    setSaveState('saving');
    saveLocalPrefs(prefs);

    // Sync markets preference to backend
    try {
      const marketsArr = prefs.markets ? prefs.markets.split(',') : profile?.preferred_markets ?? ['IN', 'US'];
      await profileMutation.mutateAsync({
        preferred_markets: marketsArr,
        timezone: prefs.timezone || profile?.timezone || 'UTC',
      });
      setSaveState('saved');
    } catch {
      // Local save still succeeded, show partial success
      setSaveState('error');
    }
    setTimeout(() => setSaveState('idle'), 2500);
  };

  const chips = (key: string, options: { value: string; label: string }[]) => (
    <div className="flex flex-wrap gap-2">
      {options.map(o => (
        <button type="button" key={o.value} aria-pressed={(prefs[key] ?? options[0].value) === o.value} onClick={() => set(key, o.value)}
          className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
            (prefs[key] ?? options[0].value) === o.value
              ? 'bg-[var(--mc-accent-dark)] border-[var(--mc-accent-dark)] text-white'
              : 'bg-[var(--mc-bg-2)] border-[var(--mc-border-2)] text-[var(--mc-text-2)] hover:border-[var(--mc-info)]'
          }`}>
          {o.label}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <Row label="Default currency" description="Symbol shown on P&L and values">
        {chips('currency', [{ value: 'INR', label: '🇮🇳 INR' }, { value: 'USD', label: '🇺🇸 USD' }])}
      </Row>
      <Row label="Date format" description="How dates appear across the app">
        {chips('dateFormat', [{ value: 'DD MMM', label: 'DD MMM' }, { value: 'MMM D', label: 'MMM D' }, { value: 'YYYY-MM-DD', label: 'ISO' }])}
      </Row>
      <Row label="Timezone" description="Used for market hours and scheduling">
        <select
          aria-label="Timezone"
          value={prefs.timezone || getBrowserTimezone()}
          onChange={e => set('timezone', e.target.value)}
          className="bg-[var(--mc-bg-2)] border border-[var(--mc-border-2)] text-[var(--mc-text-0)] rounded-lg px-3 py-1.5 text-xs focus:border-[var(--mc-info)] outline-none max-w-full"
        >
          {TIMEZONE_OPTIONS.map(tz => (
            <option key={tz.value} value={tz.value}>{tz.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Price refresh interval" description="How often prices update">
        <select 
          aria-label="Price refresh interval"
          value={prefs.refreshInterval || '60000'}
          onChange={e => set('refreshInterval', e.target.value)}
          className="bg-[var(--mc-bg-2)] border border-[var(--mc-border-2)] text-[var(--mc-text-0)] rounded-lg px-3 py-1.5 text-xs focus:border-[var(--mc-info)] outline-none"
        >
          {REFRESH_INTERVALS.map(interval => (
            <option key={interval.value} value={interval.value}>{interval.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Appearance" description="Applies across this browser">
        <button
          type="button"
          role="switch"
          aria-label="Light appearance"
          aria-checked={!isDark}
          onClick={toggleTheme}
          className="flex min-h-11 items-center gap-2 bg-[var(--mc-bg-2)] border border-[var(--mc-border-2)] rounded-lg px-3 py-1.5 text-[var(--mc-text-0)] hover:border-[var(--mc-info)] transition-colors"
        >
          {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span className="text-xs font-medium">{isDark ? 'Dark' : 'Light'}</span>
        </button>
      </Row>
      <Row label="News default region" description="Which market's news loads first">
        {chips('newsRegion', [
          { value: 'ALL', label: 'All' },
          { value: 'IN', label: '🇮🇳 India' },
          { value: 'US', label: '🇺🇸 US' },
        ])}
      </Row>
      <Row label="Default markets" description="Synced to your account profile">
        {chips('markets', [
          { value: 'IN,US', label: '🌐 Both' },
          { value: 'IN', label: '🇮🇳 India' },
          { value: 'US', label: '🇺🇸 US' },
        ])}
      </Row>
      <div className="pt-4">
        <button
          onClick={handleSave}
          disabled={saveState === 'saving'}
          className="flex items-center gap-2 bg-[var(--mc-accent-dark)] hover:bg-[var(--mc-accent)] disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          {saveState === 'saving' ? (
            <><RefreshCw className="w-4 h-4 animate-spin" /> Saving…</>
          ) : saveState === 'saved' ? (
            <><Check className="w-4 h-4" /> Preferences Saved</>
          ) : (
            <><Save className="w-4 h-4" /> Save Preferences</>
          )}
        </button>
        {profile?.display_name && (
          <p className="text-[var(--mc-text-3)] text-xs mt-2">
            Signed in as <span className="text-[var(--mc-text-2)]">{profile.display_name}</span>
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Profile Section ─────────────────────────────────────────────────────────

function ProfileSection() {
  // PATCH 0287 — Bounded loading: explicit 5s timeout fallback so the
  // section never sits on "Loading profile…" forever when /auth/me hangs
  // (anonymous users or backend outage). After timeout we fall back to a
  // synthetic profile derived from localStorage if available.
  const { data: profile, isLoading, isError, error } = useQuery<UserProfile>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000) // PATCH 1037;
      try {
        const { data } = await api.get('/auth/me', { signal: controller.signal });
        return data;
      } finally {
        clearTimeout(timeoutId);
      }
    },
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const [displayName, setDisplayName] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const qc = useQueryClient();

  // Get browser's local timezone
  const getBrowserTimezone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return 'UTC';
    }
  };

  useEffect(() => {
    if (profile?.display_name) setDisplayName(profile.display_name);
  }, [profile]);

  const handleSaveName = async () => {
    if (!displayName.trim()) return;
    setSaveState('saving');
    try {
      await api.patch('/auth/me', { display_name: displayName.trim() });
      await qc.invalidateQueries({ queryKey: ['auth', 'me'] });
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
    setTimeout(() => setSaveState('idle'), 2000);
  };

  // PATCH 0287 — Bounded loading state. After 5s, fall through to a
  // graceful fallback rendering "Guest User" so the page never feels broken.
  if (isLoading) return <p className="text-[var(--mc-text-3)] text-sm py-2">Loading profile…</p>;
  if (isError || !profile) {
    return (
      <div className="text-[var(--mc-text-2)] text-xs py-2">
        Profile unavailable (auth backend offline or anonymous session).
        {' '}You can still adjust preferences below — they save to your browser.
      </div>
    );
  }

  // Use browser timezone as fallback if profile.timezone is null/undefined
  const displayTimezone = profile?.timezone || getBrowserTimezone();

  return (
    <div>
      <Row label="Display name" description="How you appear in the app">
        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Display name"
            value={displayName}
            onChange={e => setDisplayName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSaveName()}
            placeholder="Your name"
            className="bg-[var(--mc-bg-2)] border border-[var(--mc-border-2)] rounded-lg px-3 py-1.5 text-[var(--mc-text-0)] text-xs w-36 focus:outline-none focus:border-[var(--mc-info)] transition-colors placeholder-[#4A5B6C]"
          />
          <button
            type="button"
            aria-label="Save display name"
            onClick={handleSaveName}
            disabled={saveState === 'saving' || !displayName.trim()}
            className="text-[var(--mc-info)] hover:text-[var(--mc-info)] disabled:opacity-40 transition-colors"
          >
            {saveState === 'saved' ? <Check className="w-4 h-4 text-green-400" /> : <Save className="w-4 h-4" />}
          </button>
        </div>
      </Row>
      <Row label="Timezone" description="Used for brief scheduling">
        <span className="text-[var(--mc-text-2)] text-xs font-mono">{displayTimezone}</span>
      </Row>
      <Row label="Preferred markets">
        <span className="text-[var(--mc-text-2)] text-xs">{profile?.preferred_markets?.join(', ') ?? '—'}</span>
      </Row>
    </div>
  );
}

// ─── API Keys Section ─────────────────────────────────────────────────────────

function StatusBadgeWithBackend({ status, isLoading, label }: { status: 'present' | 'configured' | 'not_configured' | 'offline' | 'checking'; isLoading?: boolean; label?: string }) {
  if (status === 'checking' || isLoading) {
    return <span className="text-[var(--mc-text-3)] text-xs">Checking…</span>;
  }

  if (status === 'offline') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border bg-gray-500/20 border-gray-500/30 text-gray-400" title="Service unavailable">
        <span>◯</span>
        Unavailable
      </span>
    );
  }

  const ok = status === 'present' || status === 'configured';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${
      ok
        ? 'bg-green-500/20 border-green-500/30 text-green-400'
        : 'bg-yellow-500/20 border-yellow-500/30 text-yellow-400'
    }`}>
      {ok ? <Check className="w-3 h-3" /> : <span>⚠</span>}
      {ok ? 'Configured' : 'Not set — contact admin'}
    </span>
  );
}

function ApiKeysSection() {
  const [apiKeyStatus, setApiKeyStatus] = useState<'present' | 'not_configured' | 'offline' | 'checking'>('checking');
  // zzz790 — which model is live and what it cost this month (owner only; no key material).
  const [aiModel, setAiModel] = useState<{ provider: string; model: string; month_usd: number; month_calls: number; monthly_cap_usd: number | null } | null>(null);
  const [avKeyStatus, setAvKeyStatus] = useState<'present' | 'not_configured' | 'offline' | 'checking'>('checking');
  const [isLoadingHealth, setIsLoadingHealth] = useState(false);

  const parseHealth = (health: HealthResponse) => {
    const aiStatus = health.services?.ai;
    setApiKeyStatus(aiStatus === 'present' || aiStatus === 'configured' ? 'present' : 'not_configured');
    const avStatus = health.services?.alpha_vantage;
    setAvKeyStatus(avStatus === 'present' || avStatus === 'configured' ? 'present' : 'not_configured');
  };

  useEffect(() => {
    // PATCH 0434 BUG-013 — 5s hard timeout. Previously sat on 'Checking…' forever
    // when /health hung. Now falls back to 'offline' so user can act.
    const checkHealth = async () => {
      setIsLoadingHealth(true);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000) // PATCH 1037;
      try {
        const { data } = await api.get('/health', { signal: controller.signal });
        parseHealth(data as HealthResponse);
      } catch {
        setApiKeyStatus('offline');
        setAvKeyStatus('offline');
      } finally {
        clearTimeout(timer);
        setIsLoadingHealth(false);
      }
    };

    checkHealth();
    // zzz783: the model key lives in Railway (OpenAI now). Ask this app's own
    // wrapper, not the legacy backend's /health, whether a model is configured.
    fetch('/api/v1/haiku/health', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && typeof j.hasApiKey === 'boolean') setApiKeyStatus(j.hasApiKey ? 'present' : 'not_configured'); if (j?.model) setAiModel(j.model); })
      .catch(() => null);
  }, []);

  const handleRefresh = async () => {
    setIsLoadingHealth(true);
    try {
      const { data } = await api.get('/health');
      parseHealth(data as HealthResponse);
      const health = data as HealthResponse;
      const aiStatus = health.services?.ai;
      if (aiStatus === 'present' || aiStatus === 'configured') {
        toast.success('API keys checked!');
      } else {
        toast.error('API key not configured on server — contact admin');
      }
    } catch {
      setApiKeyStatus('offline');
      setAvKeyStatus('offline');
      toast.error('Service check unavailable');
    } finally {
      setIsLoadingHealth(false);
    }
  };

  return (
    <div>
      <Row label="AI model key (OpenAI)" description="Powers AI summaries, AI Guidance, filing reads and scanned-PDF OCR">
        <div className="flex items-center gap-2">
          <StatusBadgeWithBackend status={apiKeyStatus} isLoading={isLoadingHealth} />
          <button onClick={handleRefresh} className="text-[var(--mc-text-3)] hover:text-[var(--mc-text-2)] transition-colors" title="Recheck">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHealth ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </Row>
      {aiModel && (
        <Row label="AI usage this month" description="Metered by the app for every AI call. AI runs only when you click (reads, OCR, guidance) — the ranking logic itself uses no AI.">
          <span className="text-xs text-[var(--mc-text-2)]">{aiModel.provider} · {aiModel.model} · {aiModel.month_calls} calls · ${aiModel.month_usd.toFixed(4)}{aiModel.monthly_cap_usd ? ` of $${aiModel.monthly_cap_usd} cap` : ''}</span>
        </Row>
      )}
      <Row label="Alpha Vantage key" description="Enhanced fundamental data (optional)">
        <StatusBadgeWithBackend status={avKeyStatus} isLoading={isLoadingHealth} />
      </Row>

      {/* PATCH 0558 — BUG-AUDIT-8: the previous copy told the user to
          edit a local `.env` file on their machine. In the Vercel
          deploy, secrets live in the cloud project config, so the
          instructions were misleading. Replaced with an admin-managed
          notice. */}
      <div className="mt-4 bg-[var(--mc-bg-2)]/60 border border-[var(--mc-border-2)] rounded-xl p-4">
        <div className="flex items-start gap-2 mb-3">
          <Info className="w-4 h-4 text-[var(--mc-info)] shrink-0 mt-0.5" />
          <p className="text-xs text-[var(--mc-text-2)] font-semibold">About API keys</p>
        </div>
        <p className="text-xs text-[var(--mc-text-3)] leading-relaxed">
          API keys are managed by the server administrator. If a key reads
          <strong className="text-[var(--mc-text-2)]"> Not set</strong> above, contact the admin to enable that feature.
          You don&apos;t need to (and cannot) configure keys from this page.
        </p>
        <div className="flex flex-wrap gap-4 mt-4">
          <a href="https://platform.openai.com" target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-[var(--mc-info)] hover:text-[var(--mc-info)] transition-colors">
            About OpenAI <ExternalLink className="w-3 h-3" />
          </a>
          <a href="https://www.alphavantage.co/support/#api-key" target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-[var(--mc-info)] hover:text-[var(--mc-info)] transition-colors">
            About Alpha Vantage <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  return (
    <div className="p-6 max-w-3xl mx-auto space-y-5">
      <div className="mb-2">
        <h1 className="text-lg font-bold text-[var(--mc-text-0)]">Settings</h1>
        <p className="text-[var(--mc-text-3)] text-sm mt-0.5">Configure your Market Cockpit experience</p>
      </div>
      {/* PATCH 0557 — backend-degraded banner. */}
      <DegradedBanner />

      <Section title="Profile" icon={User}>
        <ProfileSection />
      </Section>

      <Section title="API Keys" icon={Key}>
        <ApiKeysSection />
      </Section>

      <Section title="Display Preferences" icon={Globe}>
        <DisplayPrefs />
      </Section>

      <Section title="Data & Privacy" icon={Shield}>
        <Row label="Data storage" description="Where your data lives">
          <span className="text-xs text-green-400 font-semibold">Local only</span>
        </Row>
        <Row label="External connections" description="Services Market Cockpit contacts">
          <span className="text-[var(--mc-text-2)] text-xs">Yahoo Finance, OpenAI (if key set)</span>
        </Row>
        <Row label="Account" description="Your portfolio data never leaves your machine">
          <span className="text-[var(--mc-text-3)] text-xs">No cloud sync</span>
        </Row>
        {/* AUDIT_100 #66 — data export. Download every localStorage key as JSON
            so the user can audit what's persisted (privacy hygiene). */}
        <Row label="Export all data" description="Download every key Market Cockpit stores in your browser">
          <button
            onClick={() => {
              try {
                if (typeof window === 'undefined') return;
                const out: Record<string, unknown> = {};
                for (let i = 0; i < window.localStorage.length; i++) {
                  const k = window.localStorage.key(i);
                  if (!k) continue;
                  // Only include Market-Cockpit keys (prefix mb_, mc, mc_, mc:).
                  if (!/^(mb_|mc[_:])/i.test(k)) continue;
                  const raw = window.localStorage.getItem(k);
                  try { out[k] = raw ? JSON.parse(raw) : raw; }
                  catch { out[k] = raw; }
                }
                const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `market-cockpit-data-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                toast.success(`Exported ${Object.keys(out).length} keys`);
              } catch (err) {
                console.error('Data export failed', err);
                toast.error('Export failed');
              }
            }}
            className="bg-[#0F7ABF]/15 border border-[var(--mc-info)]/40 text-[var(--mc-info)] text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-[#0F7ABF]/25 transition-colors"
          >
            ↓ Download JSON
          </button>
        </Row>
      </Section>

      <Section title="About Market Cockpit" icon={Info}>
        <Row label="Version">
          <span className="text-[var(--mc-text-3)] text-xs font-mono">v1.0.0</span>
        </Row>
        <Row label="Stack">
          <span className="text-[var(--mc-text-3)] text-xs">FastAPI · Next.js · PostgreSQL · Redis · Claude AI</span>
        </Row>
        <Row label="Market data">
          <a href="https://finance.yahoo.com" target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-[var(--mc-info)] hover:text-[var(--mc-info)] transition-colors">
            Yahoo Finance <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </Row>
      </Section>
    </div>
  );
}
