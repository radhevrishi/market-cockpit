import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { invalidateJson } from '../client-fetch';

async function withDom(fn: (x: { mount: (el: React.ReactNode) => Promise<void>; settle: (ms?: number) => Promise<void>; dom: JSDOM }) => Promise<void>, opts: { io?: boolean } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  const names = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'Event', 'CustomEvent', 'self', 'React', 'IS_REACT_ACT_ENVIRONMENT', 'fetch', 'IntersectionObserver'];
  const previous = new Map(names.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const k of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'Event', 'CustomEvent']) Object.defineProperty(globalThis, k, { value: (dom.window as any)[k], configurable: true, writable: true });
  Object.assign(globalThis, { self: dom.window, React, IS_REACT_ACT_ENVIRONMENT: true });
  if (opts.io === false) { delete (dom.window as any).IntersectionObserver; }
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const settle = (ms = 20) => new Promise<void>((r) => setTimeout(r, ms));
  const mount = async (element: React.ReactNode) => { await act(async () => { root.render(element); await settle(); }); };
  try { await fn({ mount, settle, dom }); }
  finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, d] of previous) { if (d) Object.defineProperty(globalThis, key, d); else delete (globalThis as any)[key]; }
  }
}

test('Home research discloses missing sources, recovers on refresh and never calls a 503 an empty market',async()=>{
  const {DailySignalInbox}=await import('../../app/(dashboard)/_home/components');
  const {default:NextBestActions}=await import('../../components/NextBestActions');
  await withDom(async({mount,settle})=>{
    invalidateJson();
    let mode:'fail'|'partial'|'empty'|'missing'='fail';
    globalThis.fetch=async input=>{
      const url=String(input);
      if(mode==='fail'||mode==='partial'&&url.includes('concall-intel/movers'))return Response.json({ok:false},{status:503});
      return Response.json(url.includes('/market/quotes')?{gainers:mode==='partial'?[{ticker:'TEST',price:99,changePercent:6}]:[]}:
        url.includes('/movers')?{today_date:'2027-01-02',reference_date:mode==='missing'?null:'2026-12-29',
          new_entries:mode==='missing'?[{symbol:'OLD',rank_today:1}]:[],big_jumps:[]}:
        url.includes('warrant')?{filings:[]}:{entries:[]});
    };
    await mount(React.createElement(React.Fragment,null,React.createElement(NextBestActions),React.createElement(DailySignalInbox)));
    const text=()=>document.body.textContent||'';
    const refresh=async()=>{
      const btn=Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.includes('↻ Refresh'));
      assert.ok(btn);await act(async()=>{btn.click();await settle(60);});
    };
    await act(async()=>await settle(60));
    assert.match(text(),/Incomplete checks/);
    assert.match(text(),/Coverage incomplete/);
    assert.match(text(),/couldn't load the warrant feed/);
    assert.doesNotMatch(text(),/Nothing urgent|No qualifying signals|Enjoy the calm|↻ Fresh/);
    mode='partial';await refresh();
    assert.match(text(),/Concall movers unavailable/);
    assert.match(text(),/1 signal across 1 lane/);
    assert.match(text(),/TEST/);
    mode='missing';await refresh();
    assert.match(text(),/Earlier call ranking unavailable/);
    assert.doesNotMatch(text(),/New to concall top-30|OLD/);
    mode='empty';await refresh();
    assert.match(text(),/No qualifying signals/);
    assert.doesNotMatch(text(),/Coverage incomplete|Concall movers unavailable|TEST/);
  });
});

test('Home identifies the actual 200DMA distance on a support match',async()=>{
  const {default:NextBestActions}=await import('../../components/NextBestActions');
  await withDom(async({mount,settle})=>{
    invalidateJson();
    globalThis.fetch=async()=>Response.json({india:{kind:'BULL'},usa:{kind:'UNKNOWN'}});
    localStorage.setItem('mb_tech_rows_ind_v1',JSON.stringify([{symbol:'TEST',price:101,sma50:80,sma200:100}]));
    await mount(React.createElement(NextBestActions));
    await act(async()=>await settle(60));
    assert.match(document.body.textContent||'',/TEST at 200DMA support \(1\.0%\)/);
    assert.match(document.body.textContent||'',/US market regime/);
  });
});
