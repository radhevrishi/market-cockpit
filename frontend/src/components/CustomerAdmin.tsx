'use client';
import { useEffect, useState } from 'react';
import styles from './CustomerAdmin.module.css';

type Account = { id: string; handle: string; status: 'Active' | 'Suspended' | 'Invited' | 'Expired';
  watchlist: boolean; valuation: boolean; invite_until: string | null };
type Result = { accounts?: Account[]; account?: Account; removed?: string; invite?: string; configured?: boolean; error?: string };

async function request(data?: object, signal?: AbortSignal): Promise<Result> {
  const res = await fetch('/api/owner/customers', {
    cache: 'no-store', signal, ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok && result.configured !== false) throw new Error(result.error || 'Sign in as the owner and try again.');
  return result;
}

export default function CustomerAdmin() {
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
      setConfigured(result.configured !== false);
      setAccounts(result.accounts || []);
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load customers.'); });
    return () => controller.abort();
  }, [reload]);
  async function act(data: Record<string, unknown>) {
    if (busy) return;
    setError(''); setBusy(true); setCopied(false);
    try {
      const result = await request(data);
      if (result.configured === false) { setConfigured(false); return; }
      const account = result.account;
      if (account) {
        setAccounts(old => [account,...(old || []).filter(a => a.id !== account.id)]);
        if (result.invite) { setInvitation({link: result.invite,account}); setHandle(''); }
      }
      if (result.removed) {
        setAccounts(old => (old || []).filter(a => a.id !== result.removed));
        if (invitation?.account.id === result.removed) setInvitation(null);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Try again.'); }
    finally { setBusy(false); }
  }
  if (!configured) return <p>Customer invitations are off. Connect a separate customer portal and database to enable them.</p>;
  return <div className={styles.admin}>
    <p>Create a username and choose what this customer can use. Send the one-time link privately. The customer sets their own password.</p>
    {error && <p role="alert">{error}</p>}
    {!accounts && !error && <p role="status">Loading customers…</p>}
    {accounts && <form onSubmit={e=>{ e.preventDefault(); void act({action:'create',handle,watchlist,valuation}); }}>
      <label>Customer username
        <input type="text" autoCapitalize="none" autoComplete="off" placeholder="e.g. client01" required minLength={3}
          maxLength={40} pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,39}" value={handle} onChange={e=>setHandle(e.target.value)} />
      </label>
      <div className={styles.row}>
        <label><input type="checkbox" checked={watchlist} onChange={e=>setWatchlist(e.target.checked)} /> Private watchlist</label>
        <label><input type="checkbox" checked={valuation} onChange={e=>setValuation(e.target.checked)} /> Valuation calculator</label>
        <button className={styles.primary} disabled={busy || !(watchlist || valuation)}>Create invitation</button>
      </div>
    </form>}
    {invitation && <aside>
      <b>Invite {invitation.account.handle}</b>
      <p>Expires {new Date(invitation.account.invite_until!).toLocaleString()}. Anyone with this link can claim it. Copy it now or generate a new link later.</p>
      <input type="text" aria-label="Invitation link" readOnly value={invitation.link} onFocus={e=>e.target.select()} />
      <div className={styles.row}>
        <button type="button" className={styles.primary} onClick={async()=>{
          try { await navigator.clipboard.writeText(invitation.link); setCopied(true); }
          catch { setError('Select the invitation link above and copy it manually.'); }
        }}>{copied ? 'Copied' : 'Copy link'}</button>
        <button type="button" onClick={()=>setInvitation(null)}>Hide link</button>
      </div>
    </aside>}
    <div className={styles.row}><b>Customers ({accounts?.length || 0})</b>
      <button type="button" disabled={busy} onClick={()=>{setAccounts(null);setError('');setInvitation(null);setReload(n=>n+1);}}>Refresh</button></div>
    {accounts?.map(a=><article key={a.id}>
      <div className={styles.row}><strong>{a.handle}</strong><span>{a.status}</span></div>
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
        <button disabled={busy} onClick={()=>{if(window.confirm('Permanently remove '+a.handle+' and delete their sessions, invitation and private watchlist?')) void act({action:'remove',id:a.id,handle:a.handle});}}>Remove</button>
      </div>
    </article>)}
  </div>;
}
