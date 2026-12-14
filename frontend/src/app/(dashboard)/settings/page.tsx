'use client';

import CustomerAdmin from '@/components/CustomerAdmin';
import { OwnerTiming } from '@/components/OwnerTiming';
import { useTheme } from '@/contexts/ThemeContext';
import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Check, RefreshCw, Shield, Save, Moon, Sun, Users, SlidersHorizontal, Plug, Download, LockKeyhole } from 'lucide-react';
import { InstallAppCard } from '@/components/pwa/InstallApp';
import styles from './settings.module.css';
import api from '@/lib/api';
import toast from 'react-hot-toast';
// PATCH 0557 — BUG-AUDIT-2: backend-degraded banner.
import DegradedBanner from '@/components/DegradedBanner';

// ─── Types ────────────────────────────────────────────────────────────────────

// The bundled app uses a single owner session. Only external account servers provide /auth/me.
const hasProfileServer = !!process.env.NEXT_PUBLIC_API_URL && process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '') !== '/api/v1';

interface UserProfile {
  id: string;
  user_id: string;
  display_name: string | null;
  timezone: string;
  preferred_markets: string[];
  preferred_themes: string[];
  notification_channels: Record<string, boolean>;
}

function Row({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between py-3 border-b border-[var(--mc-border-1)] last:border-0 gap-2">
      <div className="min-w-0">
        <p className="text-sm text-[var(--mc-text-0)] font-medium">{label}</p>
        {description && <p className="text-xs text-[var(--mc-text-3)] mt-0.5">{description}</p>}
      </div>
      <div className="min-w-0 max-w-full">{children}</div>
    </div>
  );
}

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
  { value: '60000', label: 'Every minute' },
  { value: '300000', label: 'Every 5 minutes' },
];

function getLocalPrefs() {
  if (typeof window === 'undefined') return {};
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}

function saveLocalPrefs(p: Record<string, string>) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); return true; } catch { return false; }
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
    queryKey: ['auth', 'me'], enabled: hasProfileServer,
    queryFn: async () => { const { data } = await api.get('/auth/me', { timeout: 8000 }); return data; },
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

  const set = (key: string, value: string) => { setSaveState('idle'); setPrefs(p => ({ ...p, [key]: value })); };

  const toggleTheme = () => setTheme(isDark ? 'light' : 'dark');

  const handleSave = async () => {
    setSaveState('saving');
    if (!saveLocalPrefs(prefs)) {
      setSaveState('error'); toast.error('Browser storage is unavailable. Preferences were not saved.'); return;
    }
    if (!hasProfileServer) {
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 2500);
      return;
    }

    // Sync markets preference to backend
    try {
      const marketsArr = prefs.markets ? prefs.markets.split(',') : profile?.preferred_markets ?? ['IN', 'US'];
      await profileMutation.mutateAsync({
        preferred_markets: marketsArr,
        timezone: prefs.timezone || profile?.timezone || 'UTC',
      });
      setSaveState('saved');
    } catch {
      toast.error("Saved in this browser. Account sync failed. Try saving again.");
      setSaveState('error');
    }
    setTimeout(() => setSaveState('idle'), 2500);
  };

  const chips = (key: string, options: { value: string; label: string }[]) => (
    <div className="flex flex-wrap gap-2">
      {options.map(o => (
        <button type="button" key={o.value} aria-pressed={(prefs[key] ?? options[0].value) === o.value} onClick={() => set(key, o.value)}
          className={`min-h-10 px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
            (prefs[key] ?? options[0].value) === o.value
              ? 'bg-[#08715d] border-[#08715d] text-white'
              : 'bg-[var(--mc-bg-2)] border-[var(--mc-border-2)] text-[var(--mc-text-2)] hover:border-[var(--mc-info)]'
          }`}>
          {o.label}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <p className={styles.note}>Appearance changes immediately. Save other preferences in this browser. Individual tools may use their own formats and market settings.</p>
      <Row label="Default currency" description="Preferred currency only. Amounts are not converted.">
        {chips('currency', [{ value: 'INR', label: 'INR' }, { value: 'USD', label: 'USD' }])}
      </Row>
      <Row label="Date format" description="Preferred date style">
        {chips('dateFormat', [{ value: 'DD MMM', label: 'DD MMM' }, { value: 'MMM D', label: 'MMM D' }, { value: 'YYYY-MM-DD', label: 'ISO' }])}
      </Row>
      <Row label="Timezone" description="Preferred time zone">
        <select
          aria-label="Timezone"
          value={prefs.timezone || getBrowserTimezone()}
          onChange={e => set('timezone', e.target.value)}
          className="bg-[var(--mc-bg-2)] border border-[var(--mc-border-2)] text-[var(--mc-text-0)] rounded-lg px-3 py-1.5 text-xs focus:border-[var(--mc-info)] outline-none max-w-full"
        >
          {prefs.timezone && !TIMEZONE_OPTIONS.some(tz => tz.value === prefs.timezone) && (
            <option value={prefs.timezone}>{prefs.timezone}</option>
          )}
          {TIMEZONE_OPTIONS.map(tz => (
            <option key={tz.value} value={tz.value}>{tz.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Price refresh interval" description="Live views may use their own refresh schedule.">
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
          { value: 'IN', label: 'India' },
          { value: 'US', label: 'US' },
        ])}
      </Row>
      <Row label="Default markets" description={hasProfileServer ? 'Synced to your account profile' : 'Saved in this browser'}>
        {chips('markets', [
          { value: 'IN,US', label: 'Both' },
          { value: 'IN', label: 'India' },
          { value: 'US', label: 'US' },
        ])}
      </Row>
      <div className="pt-4">
        <button
          onClick={handleSave}
          disabled={saveState === 'saving'}
          className="flex items-center gap-2 bg-[#08715d] hover:brightness-110 disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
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
  const { data: profile, isLoading, isError, refetch } = useQuery<UserProfile>({
    queryKey: ['auth', 'me'], enabled: hasProfileServer,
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

  if (isLoading) return <p className="text-[var(--mc-text-3)] text-sm py-2">Loading profile…</p>;
  if (isError || !profile) {
    return (
      <div className="text-[var(--mc-text-2)] text-xs py-2">
        Could not load your account. <button type="button" onClick={() => void refetch()}>Retry</button>
        {' '}Preferences still save in this browser.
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
      {saveState === 'error' && <p role="alert">Could not save your name. Try again.</p>}
      <Row label="Timezone" description="Used for brief scheduling">
        <span className="text-[var(--mc-text-2)] text-xs font-mono">{displayTimezone}</span>
      </Row>
      <Row label="Preferred markets">
        <span className="text-[var(--mc-text-2)] text-xs">{profile?.preferred_markets?.join(', ') ?? '—'}</span>
      </Row>
    </div>
  );
}

function ApiKeysSection() {
  const [apiKeyStatus, setApiKeyStatus] = useState<'present' | 'not_configured' | 'offline' | 'checking'>('checking');
  // zzz790 — which model is live and what it cost this month (owner only; no key material).
  const [aiModel, setAiModel] = useState<{ provider: string; model: string; month_usd: number; month_calls: number; monthly_cap_usd: number | null } | null>(null);
  const [avKeyStatus, setAvKeyStatus] = useState<'present' | 'not_configured' | 'offline' | 'checking'>('checking');
  const [isLoadingHealth, setIsLoadingHealth] = useState(false);

  const handleRefresh = async () => {
    setIsLoadingHealth(true);
    try {
      const response = await fetch('/api/v1/haiku/health', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Status unavailable');
      const data = await response.json();
      const status = (v: unknown) => typeof v === 'boolean' ? (v ? 'present' : 'not_configured') : 'offline';
      setApiKeyStatus(status(data.hasApiKey));
      setAvKeyStatus(status(data.hasAlphaVantage));
      setAiModel(Number.isFinite(data.model?.month_usd) ? data.model : null);
    } catch {
      setApiKeyStatus('offline');
      setAvKeyStatus('offline');
      setAiModel(null);
    } finally {
      setIsLoadingHealth(false);
    }
  };

  useEffect(() => { void handleRefresh(); }, []);

  const keyState = (status: typeof apiKeyStatus) => (
    <span className={styles.state} data-ok={status === 'present' && !isLoadingHealth}>
      {isLoadingHealth || status === 'checking' ? 'Checking…' : status === 'present' ? 'Configured'
        : status === 'not_configured' ? 'Not set' : 'Unknown'}
    </span>
  );

  return (
    <div aria-live="polite">
      <Row label="AI model key" description="Summaries, guidance and document reading">
        {keyState(apiKeyStatus)}
      </Row>
      <Row label="Alpha Vantage key" description="Optional company fundamentals">
        {keyState(avKeyStatus)}
      </Row>
      {!isLoadingHealth && [apiKeyStatus, avKeyStatus].includes('offline') &&
        <p role="status" className={styles.note}>The server did not confirm every key. An unknown status can occur even if earlier calls succeeded.</p>}
      {aiModel && <div className={styles.usage}>
        <h3>AI usage this month</h3>
        <p><strong>${aiModel.month_usd.toFixed(4)}</strong>
          {aiModel.monthly_cap_usd != null && <> of ${aiModel.monthly_cap_usd} budget</>}</p>
        {!!aiModel.monthly_cap_usd && <progress aria-label="Monthly AI spend" value={aiModel.month_usd} max={aiModel.monthly_cap_usd} />}
        <p>{aiModel.month_calls.toLocaleString()} calls · {aiModel.provider} · {aiModel.model}</p>
      </div>}
      <p className={styles.note}>Keys are managed on the server. This check reads configuration only and does not make a paid AI call.</p>
      <div className={styles.links}>
        <button type="button" disabled={isLoadingHealth} onClick={handleRefresh}>
          <RefreshCw size={15} aria-hidden /> Check again
        </button>
        <a href="https://platform.openai.com" target="_blank" rel="noopener noreferrer">OpenAI <ExternalLink size={13} aria-hidden /></a>
        <a href="https://www.alphavantage.co/support/#api-key" target="_blank" rel="noopener noreferrer">Alpha Vantage <ExternalLink size={13} aria-hidden /></a>
      </div>
    </div>
  );
}

function Privacy() {
  return (
    <>
      <Row label="Browser data" description="Export local Market Cockpit settings and saved items. Keep this file private.">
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
      <p className={styles.note}>This download excludes server records and customer accounts. Market data and AI features can send requests to external providers.</p>
      <OwnerTiming />
    </>
  );
}

const sections = [
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
  { id: 'connections', label: 'Connections', icon: Plug },
  { id: 'privacy', label: 'Data & privacy', icon: Shield },
  { id: 'install-app', label: 'Install app', icon: Download },
];

export default function SettingsPage() {
  const [active, setActive] = useState(sections[0]);
  useEffect(() => {
    const sync = () => {
      setActive(sections.find(item => '#' + item.id === window.location.hash) ?? sections[0]);
      document.getElementById('main-content')?.scrollTo(0, 0);
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>Settings</h1>
        <span><LockKeyhole size={13} aria-hidden /> Owner session</span>
      </div>
      <DegradedBanner />
      <div className={styles.layout}>
        <nav className={styles.nav} aria-label="Settings sections">
          {sections.map(({ id, label, icon: Icon }) => (
            <a key={id} href={'#' + id} aria-current={active.id === id ? 'location' : undefined}>
              <Icon size={17} aria-hidden /> {label}
            </a>
          ))}
        </nav>
        <section className={styles.panel} aria-labelledby="settings-heading">
          <div className={styles.title}><h2 id="settings-heading">{active.label}</h2></div>
          <div className={styles.body}>
            <div hidden={active.id !== 'customers'}><CustomerAdmin /></div>
            <div hidden={active.id !== 'preferences'}>
              {hasProfileServer && <ProfileSection />}
              <DisplayPrefs />
            </div>
            {active.id === 'connections' && <ApiKeysSection />}
            {active.id === 'privacy' && <Privacy />}
            {active.id === 'install-app' && <InstallAppCard compact />}
          </div>
        </section>
      </div>
    </div>
  );
}
