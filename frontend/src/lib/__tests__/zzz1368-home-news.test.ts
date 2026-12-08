import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeNews } from '../home-news';
const now = Date.parse('2026-12-08T20:00:00Z');
const a = (o: any) => ({ id: Math.random(), published_at: '2026-12-08T15:00:00Z', region: 'IN', article_type: 'CORPORATE', importance_score: 0.3, ...o });
test('owned names first, duplicates merged, filler + structural + old dropped, market switch', () => {
  const raw = [
    a({ title: 'BEML wins defence order worth Rs 500 crore', ticker_symbols: ['BEML'], source_name: 'ET' }),
    a({ title: 'BEML bags Rs 500 crore defence order', ticker_symbols: ['BEML'], source_name: 'Mint' }),
    a({ title: 'Gold prices rise on Fed hopes', article_type: 'GENERAL', region: 'GLOBAL' }),
    a({ title: '[STRUCTURAL ALERT] capacity', is_synthetic: true }),
    a({ title: 'Old story', published_at: '2026-12-05T10:00:00Z' }),
    a({ title: 'Nvidia gains', region: 'US', ticker_symbols: ['NVDA'] }),
    a({ title: 'Kaynes Technology expands plant', ticker_symbols: ['KAYNES'], importance_score: 0.2 }),
  ];
  const mine = (t: string) => (t === 'KAYNES' ? 'held' as const : null);
  const both = homeNews(raw, { now, show: () => true, mineOf: mine });
  assert.equal(both[0].tickers[0], 'KAYNES');
  assert.equal(both.filter((x) => x.tickers.includes('BEML')).length, 1);
  assert.deepEqual(both.find((x) => x.tickers.includes('BEML'))!.more, ['Mint']);
  assert.ok(!both.some((x) => /Gold|STRUCTURAL|Old/.test(x.title)));
  const inOnly = homeNews(raw, { now, show: (m) => m === 'IN', mineOf: mine });
  assert.ok(!inOnly.some((x) => x.tickers.includes('NVDA')));
});
