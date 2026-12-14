'use client';
import { useEffect, useRef, useState } from 'react';
import { Copy, RefreshCw, UserPlus } from 'lucide-react';
import styles from './CustomerAdmin.module.css';

type Account = { id: string; handle: string; status: 'Active' | 'Suspended' | 'Invited' | 'Expired';
  watchlist: boolean; valuation: boolean; invite_until: string | null };
type Result = { portal?: string; accounts?: Account[]; account?: Account; removed?: string; invite?: string; configured?: boolean; error?: string };

async function request(data?: object, signal?: AbortSignal): Promise<Result> {
  const res = await fetch('/api/owner/customers', {
    cache: 'no-store',
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : signal ?? AbortSignal.timeout(15000),
    ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok && result.configured !== false) throw new Error(result.error || 'Sign in as the owner and try again.');
  return result;
}

export default function CustomerAdmin() {
  const [query, setQuery] = useState('');
  const [portal, setPortal] = useState('');
  const [portalCopied, setPortalCopied] = useState(false);
  const inviteBox = useRef<HTMLElement>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [handle, setHandle] = useState('');
  const [watchlist, setWatchlist] = useState(true);
  const [valuation, setValuation] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invitation, setInvitation] = useState<{ link: string; account: Account } | null>(null);
  const [copied, setCopied] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request(undefined,controller.signal).then(result => {
      if (result.configured !== false && !Array.isArray(result.accounts)) throw new Error();
      setConfigured(result.configured !== false);
      setPortal(result.portal || '');
      setAccounts(result.accounts || []);
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load customers. Check your owner session and refresh.'); });
    return () => controller.abort();
  }, [reload]);
  useEffect(() => {
    if (invitation) inviteBox.current?.focus();
  }, [invitation]);

  function refresh() {
    setAccounts(null);
    setConfigured(true);
    setError('');
    setInvitation(null);
    setPortalCopied(false);
    setReload(n => n + 1);
  }

  async function act(data: Record<string, unknown>) {
    if (busy) return;
    setError(''); setBusy(true); setCopied(false);
    try {
      const result = await request(data);
      if (result.configured === false) { setInvitation(null); setConfigured(false); return; }
      const account = result.account;
      if (account) {
        setAccounts(old => [account,...(old || []).filter(a => a.id !== account.id)]);
        if (result.invite) { setInvitation({link: result.invite,account}); setHandle(''); setQuery(''); }
      }
      if (result.removed) {
        setAccounts(old => (old || []).filter(a => a.id !== result.removed));
        if (invitation?.account.id === result.removed) setInvitation(null);
      }
    } catch (e) { setError(e instanceof Error && !(e instanceof DOMException) ? e.message : 'Check the account list before trying again.'); }
    finally { setBusy(false); }
  }
  if (!configured) return (
    <div className={styles.admin}>
      <h3>Set up customer access</h3>
      <p>Invitations are off. Keep your owner address private. Customers need a separate site.</p>
      <ol className={styles.steps}>
        <li>Create a separate customer database in Railway.</li>
        <li>Deploy the customer portal and give it its own HTTPS address.</li>
        <li>Connect both services to the customer database and configure their addresses.</li>
      </ol>
      <div className={styles.row}>
        <button type="button" onClick={refresh}>Check setup again</button>
        <a href="https://github.com/radhevrishi/market-cockpit/blob/feature/customer-invitations/customer-portal/README.md" target="_blank" rel="noopener noreferrer">Setup instructions</a>
      </div>
    </div>
  );

  const visible = accounts?.filter(a => a.handle.includes(query.trim().toLowerCase()));
  return <div className={styles.admin}>
    {error && <p role="alert">{error}</p>}
    {!accounts && (error ? <button onClick={refresh}>Refresh</button> : <p role="status">Loading customers…</p>)}
    {accounts && <>
    <form onSubmit={e=>{ e.preventDefault(); void act({action:'create',handle,watchlist,valuation}); }}>
      <h3><UserPlus size={18} aria-hidden /> Invite a customer</h3>
      <p>Share the one-time link privately. The customer has 48 hours to set a password.</p>
      <label className={styles.username}>Customer username
        <input type="text" autoCapitalize="none" autoComplete="off" placeholder="e.g. client01" required minLength={3}
          maxLength={40} pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,39}" value={handle} onChange={e=>setHandle(e.target.value)}
          title="Use 3 to 40 characters. Start with a letter or number. Dots, underscores and hyphens are also allowed." />
      </label>
      <div className={styles.row}>
        <label><input type="checkbox" checked={watchlist} onChange={e=>setWatchlist(e.target.checked)} /> Private watchlist</label>
        <label><input type="checkbox" checked={valuation} onChange={e=>setValuation(e.target.checked)} /> Valuation calculator</label>
        <button className={styles.primary} disabled={busy || !(watchlist || valuation)}>Create invitation</button>
      </div>
      {!watchlist && !valuation && <p role="status">Choose at least one feature.</p>}
    </form>
    {invitation && <aside ref={inviteBox} tabIndex={-1} aria-label="Private invitation">
      <h3>Invite {invitation.account.handle}</h3>
      <p>Copy this link now and send it privately by WhatsApp or email. Anyone with the link can claim it until {new Date(invitation.account.invite_until!).toLocaleString()}.</p>
      <input type="text" aria-label="Invitation link" readOnly value={invitation.link} onFocus={e=>e.target.select()} />
      <div className={styles.row}>
        <button type="button" className={styles.primary} onClick={async()=>{
          try { await navigator.clipboard.writeText(invitation.link); setCopied(true); }
          catch { setError('Select the invitation link and copy it manually.'); }
        }}><Copy size={15} aria-hidden />{copied ? 'Copied' : 'Copy link'}</button>
        <button type="button" onClick={()=>setInvitation(null)}>Hide link</button>
      </div>
    </aside>}
    <div className={styles.toolbar}>
      <h3>Accounts ({accounts.length})</h3>
      <button type="button" disabled={busy} onClick={refresh}><RefreshCw size={14} aria-hidden />Refresh</button>
    </div>
    {(accounts.length > 3 || query) && <input type="search" aria-label="Find a customer" placeholder="Search by username" value={query} onChange={e=>setQuery(e.target.value)} />}
    {!accounts.length && <p className={styles.empty}>Your first invitation will appear here.</p>}
    {!!accounts.length && !visible?.length && <p className={styles.empty}>No matching usernames.</p>}
    {visible?.map(a=><article key={a.id}>
      <div className={styles.identity}><strong>{a.handle}</strong><span data-state={a.status}>{a.status}</span></div>
      <div className={styles.row}>
        {(['watchlist','valuation'] as const).map(k=><label key={k}><input type="checkbox"
          checked={a[k]} disabled={busy || (a[k] && !(a.watchlist && a.valuation))}
          onChange={e=>void act({action:'permissions',id:a.id,watchlist:a.watchlist,valuation:a.valuation,[k]:e.target.checked})} />
          {k==='valuation'?' Valuation':' Watchlist'}</label>)}
      </div>
      <div className={styles.row}>
        {a.status==='Invited' || a.status==='Expired'
          ? <button disabled={busy} onClick={()=>{if(window.confirm('Replace this invitation? The previous link will stop working.')) void act({action:'reissue',id:a.id});}}>New link</button>
          : <button disabled={busy} onClick={()=>void act({action:a.status==='Active'?'suspend':'resume',id:a.id})}>{a.status==='Active'?'Suspend':'Resume'}</button>}
        <button className={styles.remove} disabled={busy} onClick={()=>{if(window.confirm('Permanently remove '+a.handle+' and delete their sessions, invitation and private watchlist?')) void act({action:'remove',id:a.id,handle:a.handle});}}>Remove</button>
      </div>
    </article>)}
    {portal && <div className={styles.returning}>
      <div><h3>Returning customers</h3><p>Use this sign-in address after setting a password.</p>
        <a href={portal} target="_blank" rel="noopener noreferrer">{portal}</a>
      </div>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(portal); setPortalCopied(true); }
        catch { setError('Copy the sign-in address under Returning customers manually.'); }
      }}><Copy size={14} aria-hidden />{portalCopied ? 'Address copied' : 'Copy sign-in address'}</button>
    </div>}
    </>}
  </div>;
}
