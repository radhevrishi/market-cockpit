import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyUsTransitions, filingTransitions } from '../screener/us-ipo-transitions';
import type { IpoCrossEvidence, IpoCrossReading } from '../screener/ipo-cross';
import type { SubmissionsLite } from '../us-edgar';

const event = { form: '8-K', items: ['2.01', '5.01'], reportDate: '2021-12-13', filingDate: '2021-12-14', accession: '0000950142-21-003986' };
const filings = (...recent: SubmissionsLite['recent']) => filingTransitions(1083301, { recent } as SubmissionsLite);
const row = (t: string, anchor = '1994-04-05', session = '2026-12-31') => ({
  t, ipoCross: { session, state: 'checked', hit: { anchor } as IpoCrossEvidence } as IpoCrossReading,
});

test('shell status and acquisitions paired with control disclosures qualify across 8-K variants', () => {
  for (const form of ['8-K', '8-K/A', '8-K12B', '8-K12G/A']) {
    assert.equal(filings({ ...event, form })[0].kind, 'control');
    assert.equal(filings({ ...event, form, items: ['5.06'] })[0].kind, 'shell');
  }
  assert.equal(filings(event)[0].url, 'https://www.sec.gov/Archives/edgar/data/1083301/000095014221003986/0000950142-21-003986-index.htm');
  for (const patch of [{ form: '6-K' }, { items: ['2.01'] }, { items: ['5.01'] }, { items: ['5.06a'] },
    { reportDate: null }, { reportDate: '2021-12-15' }, { reportDate: '2021-02-29' }, { accession: '../invalid' }]) {
    assert.deepEqual(filings({ ...event, ...patch }), []);
  }
});

test('WULF carries original merger evidence without changing the technical record or flagging clean series', () => {
  const cases = [row('WULF'), row('WULF', '2021-12-13'), row('WULF','2021-12-14'),
    row('WULF','1994-04-05','2021-12-10'),row('UNKNOWN'),row('SVRA','2017-04-28')];
  const snapshot = cases[0].ipoCross;
  applyUsTransitions(cases, new Map([['WULF',1083301], ['SVRA',1160308]]));
  assert.equal(cases[0].ipoCross.hit?.transition?.kind, 'combination');
  assert.equal(cases[0].ipoCross.hit?.anchor, '1994-04-05');
  assert.ok(cases[0].ipoCross.hit?.transition?.url.endsWith('eh210209806_8k12b.htm'));
  assert.equal(snapshot.hit?.transition, undefined);
  for (const other of cases.slice(1)) assert.equal(other.ipoCross.hit?.transition, undefined);
});

test('future issuers use SEC identity, ignore unpublished events, and distinguish shell status from changes of control', () => {
  const rows = [row('NEW.A'), row('NEW.A', '2020-03-11','2021-12-13'), row('NEW.B'), row('TPB')];
  const events = filings(event, { ...event, items: ['5.06'] });
  applyUsTransitions(rows, new Map([['NEW-A',1083301], ['NEW-B',3], ['TPB',1290677]]), { 1083301: { events, retry: 0 } });
  assert.equal(rows[0].ipoCross.hit?.transition?.kind, 'combination');
  assert.equal(rows[1].ipoCross.hit?.transition?.filed, '2021-12-13');
  assert.equal(rows[2].ipoCross.hit?.transition, undefined);
  assert.equal(rows[3].ipoCross.hit?.transition?.kind, 'control');
  const more = [row('OTHER'), row('OTHER', '1999-12-01', '2021-12-13')];
  const other = events.map(e => ({ ...e, url: e.url.replace('1083301/', '42/') }));
  applyUsTransitions(more, new Map([['OTHER',42]]), { 42: { events: other, retry: 0 } });
  assert.equal(more[0].ipoCross.hit?.transition?.kind, 'shell');
  assert.equal(more[1].ipoCross.hit?.transition, undefined);
});
