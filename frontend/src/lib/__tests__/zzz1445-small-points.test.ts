import test from 'node:test';
import assert from 'node:assert/strict';
import { repairAdsMarketCap } from '../us-mcap-repair';
import { searchName } from '../news-search-name';

test('BeOne: filing counts ordinary shares, one certificate is 13 of them', () => {
  const r: any = { ticker: 'ONC', market_cap_musd: 665133.9, market_cap_bucket: 'mega' };
  assert.equal(repairAdsMarketCap(r), true);
  assert.ok(Math.abs(r.market_cap_musd - 51164) < 5);
  assert.equal(repairAdsMarketCap(r), false, 'never divided twice');
  assert.equal(repairAdsMarketCap({ ticker: 'AAPL', market_cap_musd: 100 }), false);
});
test('India news is searched by the name papers use', () => {
  assert.equal(searchName('Knowledge Marine & Engineering Works Limited'), 'Knowledge Marine & Engineering Works');
  assert.equal(searchName('Talbros Automotive Components Ltd.'), 'Talbros Automotive Components');
  assert.equal(searchName('Hindustan Oil (India) Ltd'), 'Hindustan Oil');
});

import { bingTarget, namesCompany } from '../indian-news-rss';
test('zzz1445c: second news search keeps only results that name the company', () => {
  assert.equal(namesCompany('Knowledge Marine bags dredging order', 'KMEW', 'Knowledge Marine & Engineering Works'), true);
  assert.equal(namesCompany('KMEW shares hit upper circuit', 'KMEW', 'Knowledge Marine & Engineering Works'), true);
  assert.equal(namesCompany('Marine knowledge centre opens', 'KMEW', 'Knowledge Marine & Engineering Works'), false);
  assert.equal(namesCompany('Tata Steel plans a plant', 'TATAPOWER', 'Tata Power Company'), false);
  assert.equal(bingTarget('http://www.bing.com/news/apiclick.aspx?ref=x&url=https%3a%2f%2fa.in%2fb&c=1'), 'https://a.in/b');
  assert.equal(bingTarget('https://a.in/b'), 'https://a.in/b');
});
