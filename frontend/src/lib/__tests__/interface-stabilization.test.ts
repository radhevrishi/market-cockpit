import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { COMMON_STOCKS, matchPortalPages, matchPortalStocks, stockSheetHref, type StockSearchHit } from '../portal-search';
import { LEGACY_DISPLAY_THEME_KEY, SCREEN_THEME_EARLY, SCREEN_THEME_KEY, readScreenTheme } from '../theme';
import { checkListSymbol, resolveListQuote, sameListSymbol } from '../instrument-id';
import { alreadyOnList, resolveManualWatchlistAdd } from '../../app/(dashboard)/watchlists/manual-add';

test('initial paint and Settings read the same theme, with support for older preferences', () => {
  const values = new Map<string, string>([[LEGACY_DISPLAY_THEME_KEY, 'light']]);
  const storage = { getItem: (key: string) => values.get(key) ?? null };
  const root = { dataset: { theme: '' }, style: { colorScheme: '' }, classList: { toggle: () => {} } };
  runInNewContext(SCREEN_THEME_EARLY, { window: { localStorage: storage }, document: { documentElement: root } });
  assert.equal(readScreenTheme(storage), 'light');
  assert.equal(root.dataset.theme, 'light');
  assert.equal(root.style.colorScheme, 'light');
  values.set(SCREEN_THEME_KEY, 'dark');
  runInNewContext(SCREEN_THEME_EARLY, { window: { localStorage: storage }, document: { documentElement: root } });
  assert.equal(readScreenTheme(storage), 'dark');
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(root.style.colorScheme, 'dark');
});

test('portal search preserves canonical page routes and distinguishes listings with the same ticker', () => {
  assert.equal(matchPortalPages('tradebook')[0].url, '/portfolio?tab=tradebook');
  assert.equal(matchPortalPages('appearance')[0].url, '/settings');
  assert.equal(matchPortalPages('Portfolio Book').filter(page => page.url === '/portfolio').length, 1);
  const entries: StockSearchHit[] = [
    { ticker: 'HAL', name: 'Hindustan Aeronautics', market: 'india', exchange: 'NSE' },
    { ticker: 'HAL', name: 'Hindustan Aeronautics', market: 'india', exchange: 'BSE' },
    { ticker: 'HAL', name: 'Halliburton', market: 'us', exchange: 'NYSE' },
    { ticker: 'HAL', name: 'Halliburton', market: 'us', exchange: 'US' },
  ];
  assert.deepEqual(matchPortalStocks('HAL', entries).map(stockSheetHref), [
    '/stock-sheet?ticker=HAL.NS&market=india',
    '/stock-sheet?ticker=HAL.BO&market=india',
    '/stock-sheet?ticker=HAL&market=us',
  ]);
  assert.equal(matchPortalStocks('BSE:HAL', entries).length, 1);
  assert.deepEqual(matchPortalStocks('ZZNONEXISTENT', COMMON_STOCKS), []);
});

test('explicit BSE does not use or merge an NSE price for the same ticker', () => {
  const nse = { ticker: 'HAL', market: 'IN' as const, price: 5200 };
  const bse = { ticker: 'HAL', market: 'IN' as const, exchange: 'BSE', price: 5180 };
  assert.equal(resolveListQuote('BSE:HAL', [nse], s => s).quote, undefined);
  assert.equal(resolveListQuote('HAL.BO', [nse, bse], s => s).quote, bse);
  assert.equal(resolveListQuote('HAL', [bse, nse], s => s).quote, nse);
  assert.equal(sameListSymbol('NSE:HAL', 'BSE:HAL'), false);
  assert.equal(sameListSymbol('BSE:532067', '532067'), true);
  assert.equal(checkListSymbol('US:532067').ok, false);
  assert.equal(alreadyOnList('NSE:HAL', ['HAL']), true);
  assert.equal(alreadyOnList('NSE:HAL', ['US:HAL', 'BSE:HAL']), false);
});

test('manual watchlist adds require a verified listing for the entire pasted batch', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    return url === '/api/v1/symbol-list'
      ? Response.json({ symbols: [['HAL', 'Hindustan Aeronautics', 'IN', 'NSE'], ['HAL', 'Halliburton', 'US', 'NYSE']] })
      : Response.json({ stocks: [], quotes: {} });
  });
  const signal = new AbortController().signal;
  assert.deepEqual(await resolveManualWatchlistAdd('NSE:HAL; US:HAL', [], signal), { ok: true, symbols: ['NSE:HAL', 'US:HAL'] });
  const unknown = await resolveManualWatchlistAdd('NSE:HAL, ZZNOTLISTED', [], signal);
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.match(unknown.message, /ZZNOTLISTED/);
  const ambiguous = await resolveManualWatchlistAdd('HAL', [], signal);
  assert.equal(ambiguous.ok, false);
  if (!ambiguous.ok) assert.match(ambiguous.message, /multiple listings/);
});
