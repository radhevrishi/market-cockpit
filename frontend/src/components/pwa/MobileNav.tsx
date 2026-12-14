'use client';
// zzz796 — phone navigation (≤768px): a bottom tab bar with Home, Favourites,
// Search and Menu. Favourites opens a sheet with every ★ page; Menu opens the
// full sidebar as a drawer (with the ★ toggles, Settings, Install and Sign out).
// The desktop sidebar is hidden on phones; this replaces it there.
import React, { ReactNode, useEffect, useMemo, useState } from 'react';
import NavLink from '@/components/NavLink';   // zzz1052 — prefetch on hover / focus / press, not on scroll-into-view
import { Home, Star, Search, Menu as MenuIcon, Settings, LogOut, Smartphone, Users } from 'lucide-react';
import { useInstallState } from './pwa-state';
import s from './pwa.module.css';
import { navPrefetch } from '@/lib/shell-fetch';
import { filterMenuGroups } from '@/lib/home-tools';   // zzz1065 — phone Menu filter
import { ModalDialog } from '@/components/ModalDialog';

export interface MobileNavItem { href: string; label: string; icon: ReactNode }
export interface MobileNavGroup { id: string; label: string; items: MobileNavItem[] }

interface Props {
  benchSummary?: string;
  groups: MobileNavGroup[];
  favs: string[];
  pathname: string | null;
  isActive: (href: string) => boolean;
  onToggleFav: (href: string) => void;
  onSearch: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onSignOut: () => void;
}

/** A readable name for a starred page that is not in the menu any more. */
export function prettyHref(href: string): string {
  const path = href.split('?')[0].replace(/^\/+|\/+$/g, '');
  if (!path) return 'Home';
  const words = path.split('/').pop()!.split('-').filter(Boolean);
  return words.map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
}

/** Every starred page, in the same order as the sidebar; unknown ones last. */
export function favouriteEntries(groups: MobileNavGroup[], favs: string[]): Array<{ href: string; label: string; icon: ReactNode | null }> {
  const all: MobileNavItem[] = [];
  const seen = new Set<string>();
  for (const g of groups) for (const it of g.items) if (!seen.has(it.href)) { seen.add(it.href); all.push(it); }
  const out: Array<{ href: string; label: string; icon: ReactNode | null }> = all
    .filter((i) => favs.includes(i.href))
    .map((i) => ({ href: i.href, label: i.label, icon: i.icon }));
  for (const h of favs) if (!seen.has(h)) out.push({ href: h, label: prettyHref(h), icon: null });
  return out;
}

export default function MobileNav({ benchSummary, groups, favs, pathname, isActive, onToggleFav, onSearch, onSignOut }: Props) {
  const [open, setOpen] = useState<null | 'favs' | 'menu'>(null);
  const [menuQuery, setMenuQuery] = useState('');   // zzz1065 — filter box in the phone Menu
  const install = useInstallState();

  useEffect(() => { setOpen(null); }, [pathname]);
  useEffect(() => { if (open !== 'menu') setMenuQuery(''); }, [open]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 769px)');
    const onResize = (event: MediaQueryListEvent) => { if (event.matches) setOpen(null); };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, []);

  const favList = useMemo(() => favouriteEntries(groups, favs), [groups, favs]);
  const menuGroups = useMemo(() => filterMenuGroups(groups, menuQuery), [groups, menuQuery]);
  const homeActive = pathname === '/';
  const closeOnLink = (e: React.MouseEvent) => { if ((e.target as HTMLElement).closest('a')) setOpen(null); };
  const openSheet = (event: React.MouseEvent<HTMLButtonElement>, sheet: 'favs' | 'menu') => {
    event.currentTarget.focus({ preventScroll: true });
    setOpen(sheet);
  };

  return (
    <>
      <nav className={s.tabBar} aria-label="App navigation">
        <NavLink href="/" className={`${s.tab} ${homeActive && !open ? s.tabActive : ''}`} aria-current={homeActive ? 'page' : undefined}>
          <Home size={22} aria-hidden />
          <span>Home</span>
        </NavLink>
        <button type="button" className={`${s.tab} ${open === 'favs' ? s.tabActive : ''}`} aria-haspopup="dialog" aria-expanded={open === 'favs'}
          onClick={event => openSheet(event, 'favs')}>
          <Star size={22} aria-hidden className={s.tabStar} fill={open === 'favs' ? 'currentColor' : 'none'} />
          <span>Favourites</span>
        </button>
        <button type="button" className={s.tab} aria-haspopup="dialog" onClick={onSearch}>
          <Search size={22} aria-hidden />
          <span>Search</span>
        </button>
        <button type="button" className={`${s.tab} ${open === 'menu' ? s.tabActive : ''}`} aria-haspopup="dialog" aria-expanded={open === 'menu'}
          onClick={event => openSheet(event, 'menu')}>
          <MenuIcon size={22} aria-hidden />
          <span>Menu</span>
        </button>
      </nav>

      {open === 'favs' && (
        <ModalDialog className={s.sheet} aria-label="Favourites" onClick={closeOnLink} onDismiss={() => setOpen(null)}>
          <div className={s.sheetHandle} aria-hidden />
          <div className={s.sheetHead}>
            <h2 className={s.sheetTitle}>★ Favourites</h2>
            <button type="button" data-dialog-focus className={s.closeBtn} aria-label="Close favourites" onClick={() => setOpen(null)}>✕</button>
          </div>
          <div className={s.sheetBody}>
            {favList.length === 0 ? (
              <div className={s.emptyNote}>
                No favourites yet. Open <b>Menu</b> and tap the ☆ next to any page to pin it here.
              </div>
            ) : (
              <div className={s.favGrid}>
                {favList.map((f, fi) => (
                  <NavLink key={f.href} href={f.href} prefetch={navPrefetch(f.href, fi)} className={`${s.favItem} ${isActive(f.href.split('?')[0]) && !f.href.includes('?') ? s.favItemActive : ''}`}>
                    <span className={s.favIcon} aria-hidden>{f.icon ?? <Star size={16} />}</span>
                    <span>{f.label}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        </ModalDialog>
      )}

      {open === 'menu' && (
        <ModalDialog className={s.drawer} aria-label="Menu" onClick={closeOnLink} onDismiss={() => setOpen(null)}>
          <div className={s.sheetHead}>
            <h2 className={s.sheetTitle}>Menu</h2>
            <button type="button" data-dialog-focus className={s.closeBtn} aria-label="Close menu" onClick={() => setOpen(null)}>✕</button>
          </div>
          <div className={s.sheetBody}>
            <div className={s.menuFilter}>
              {menuGroups.length > 1 && <select className={s.menuFilterInput} aria-label="Jump to category" value=""
                onChange={event => {
                  const group = document.getElementById('menu-category-' + event.target.value);
                  group?.querySelector('a')?.focus({ preventScroll: true });
                  group?.scrollIntoView({ block: 'start' });
                }}>
                <option value="" disabled>Jump to category…</option>
                {menuGroups.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
              </select>}
              <input type="search" className={s.menuFilterInput} value={menuQuery} onChange={(e) => setMenuQuery(e.target.value)}
                placeholder="Find a page…" aria-label="Find a page in the menu" autoComplete="off" />
            </div>
            {benchSummary && !menuQuery && <p className={s.emptyNote}>{benchSummary}</p>}
            {menuGroups.length === 0 && (
              <div className={s.emptyNote}>No page matches “{menuQuery}”. Use Search for pages and stocks.</div>
            )}
            {menuGroups.map((g) => (
              <div key={g.id} id={'menu-category-' + g.id}>
                <div className={s.groupLabel}>{g.label}</div>
                {g.items.map((it) => {
                  const starred = favs.includes(it.href);
                  const active = !it.href.includes('?') && isActive(it.href);
                  return (
                    <div key={`${g.id}-${it.href}`} className={s.menuRow}>
                      <NavLink href={it.href} prefetch={navPrefetch(it.href, null)} className={`${s.menuLink} ${active ? s.menuLinkActive : ''}`} aria-current={active ? 'page' : undefined}>
                        <span aria-hidden>{it.icon}</span>
                        <span className={s.menuLabel}>{it.label}</span>
                      </NavLink>
                      <button type="button" className={`${s.starBtn} ${starred ? s.starOn : ''}`} aria-pressed={starred}
                        aria-label={starred ? `Remove ${it.label} from favourites` : `Add ${it.label} to favourites`}
                        onClick={() => onToggleFav(it.href)}>{starred ? '★' : '☆'}</button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className={s.menuFooter}>
            {pathname === '/settings'
              ? <a href="/settings#customers" className={s.menuLink}><Users size={18} aria-hidden /> Customers</a>
              : <NavLink prefetch={false} href="/settings#customers" className={s.menuLink}><Users size={18} aria-hidden /> Customers</NavLink>}
            {!groups.some(group => group.items.some(item => item.href === '/settings')) && (
              <NavLink href="/settings" prefetch={false} className={s.menuLink}><Settings size={18} aria-hidden /> Settings</NavLink>
            )}
            {!install.standalone && (
              pathname === '/settings'
              ? <a href="/settings#install-app" className={s.menuLink}><Smartphone size={18} aria-hidden /> Install app</a>
              : <NavLink prefetch={false} href="/settings#install-app" className={s.menuLink}><Smartphone size={18} aria-hidden /> Install app</NavLink>
            )}
            <button type="button" className={s.signOut} onClick={onSignOut}><LogOut size={18} aria-hidden /> Sign out</button>
          </div>
        </ModalDialog>
      )}
    </>
  );
}
