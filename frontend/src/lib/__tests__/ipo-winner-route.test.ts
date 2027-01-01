import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentAddress } from '../page-merges';
import { cleanLayout } from '../command-center/screens';
import { BUILT_IN_SCREENS, cleanScreens } from '../screener/filters';
import { otherPresets } from '../screener/other-presets';
import { IPO_SCREEN, GROWTH_SCREEN, isIpoWinner } from '../screener/ipo-winner-route';

test('IPO winner bookmarks and saved Command Center layouts share one dated scan', () => {
  for (const id of ['in-ipo-winners', 'ss:in-ipo-winners', 'ss:ipo-vwap-cross', IPO_SCREEN]) {
    assert.equal(cleanLayout({ screen: id, market: 'IN' }).screen, IPO_SCREEN);
    assert.equal(cleanLayout({ screen: id, market: 'US' }).market, 'US');
    for (const path of ['/stock-screener', '/screeners?view=fundamentals']) {
      const url = path + (path.includes('?') ? '&' : '?') + 'screen=' + encodeURIComponent(id);
      assert.equal(currentAddress(url + '&symbol=HONASA'), '/command-center?market=IN&screen=ipo-vwap-cross&symbol=HONASA');
      assert.equal(currentAddress(url + '&market=US'), '/command-center?market=US&screen=ipo-vwap-cross');
    }
  }
  assert.equal(cleanLayout({screen:'ss:in-ipo-winners'}).market, 'IN');
  assert.equal(cleanLayout({screen:'ss:' + GROWTH_SCREEN}).screen, 'ss:' + GROWTH_SCREEN);
});

test('legacy growth overrides remain editable without occupying IPO winner IDs', () => {
  const filters = [{ kind: 'num', key: 'px', op: 'gt', v: 101 }];
  const saved = cleanScreens([{id:'in-ipo-winners', market:'IN', name:'IPO Winners', filters},
    {id:'my-77', market:'IN', name:'My watch', filters}]);
  assert.equal(saved[0].id, GROWTH_SCREEN);
  assert.doesNotMatch(saved[0].name, /winner/i);
  assert.deepEqual(saved[0].filters, filters);
  assert.deepEqual(saved[1], {id:'my-77', market:'IN', name:'My watch', filters});
  assert.deepEqual(cleanScreens(saved), saved);
  for (const screens of [BUILT_IN_SCREENS, otherPresets('IN'), saved]) {
    assert.equal(screens.some(s => isIpoWinner(s.id)), false);
    assert.equal(screens.filter(s => s.id === GROWTH_SCREEN).length, 1);
  }
});
