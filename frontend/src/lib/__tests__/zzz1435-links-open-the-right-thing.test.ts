import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const D = 'src/app/(dashboard)';
const reads = (file: string, key: string) => new RegExp(`(get\\(|initParam\\(|\\[)\\s*'${key}'`).test(readFileSync(file, 'utf8'));
// page → the file that reads its address, and every parameter other pages put in a link to it
const PAGES: Record<string, [string, string[]]> = {
  '/command-center': ['src/components/command-center/CommandCenter.tsx', ['symbol', 'market', 'screen', 'scope']],
  '/charts': ['src/components/charts/ChartWorkspace.tsx', ['ticker', 'market', 'symbol', 'exchange', 'review', 'tf', 'm', 't', 'x']],
  '/earnings-opportunities': [`${D}/earnings-opportunities/page.tsx`, ['date']],
  '/us-earnings-opportunities': [`${D}/us-earnings-opportunities/page.tsx`, ['date']],
  '/news': [`${D}/news/page.tsx`, ['search']],
  '/screener': [`${D}/screener/page.tsx`, ['q', 'sector']],
  '/us-conviction-beats': [`${D}/us-conviction-beats/page.tsx`, ['q']],
  '/search-docs': [`${D}/search-docs/page.tsx`, ['q', 'tickers']],
  '/company-lab': [`${D}/company-lab/page.tsx`, ['add']],
  '/guidance-upgrades': ['src/components/guidance-upgrades/GuBoard.tsx', ['q']],
};
test('zzz1435: a parameter used in links to these pages is read by the page (a link to one stock opened another stock)', () => {
  for (const [page, [file, keys]] of Object.entries(PAGES)) for (const k of keys) assert.ok(reads(file, k), `${page} does not read ?${k}=`);
});
// The transcript reader consumes a ticker only when view=calls. A standard
// chart still requires symbol, and the reader requires an explicit market.
function directCall(page:string,params:string,param:string){
  return page==='/command-center' && param==='ticker' && /(?:^|&)view=calls(?:&|$)/.test(params)
    && /(?:^|&)market=(?:IN|US)(?:&|$)/.test(params);
}
test('direct calls use ticker with an explicit market, standard charts cannot',()=>{
  const [file]=PAGES['/command-center'];
  for(const name of ['view','ticker','market'])assert.ok(reads(file,name));
  assert.ok(directCall('/command-center','view=calls&market=IN&ticker=HEG','ticker'));
  assert.ok(!directCall('/command-center','market=IN&ticker=HEG','ticker'));
  assert.ok(!directCall('/command-center','view=calls&ticker=HEG','ticker'));
  assert.ok(!directCall('/command-center','view=calls&market=US&ticker=A','unexpected'));
});
test('zzz1435: no link to Command Center or Charts uses a parameter outside that list', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === '__tests__' ? [] : e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
  const bad: string[] = [];
  for (const f of files('src')) for (const m of readFileSync(f, 'utf8').matchAll(/['"`]\/(command-center|charts)\?((?:[^'"`\s$]|\$\{[^}]*\})+)/g))
    for (const k of m[2].replace(/\$\{[^}]*\}/g, '').matchAll(/(?:^|&)([a-zA-Z_]+)=/g)) if (!directCall('/'+m[1],m[2],k[1]) && !PAGES[`/${m[1]}`][1].includes(k[1]) && !['view', 'pat', 'from', 'to', 'type', 'wl'].includes(k[1])) bad.push(`${f}: /${m[1]}?${k[1]}=`);
  assert.deepEqual(bad, []);
});
