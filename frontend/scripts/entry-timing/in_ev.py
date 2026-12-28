import json,collections
from sim import *
def main():
    days=json.load(open('in_days.json'));scr={x['t']:x for x in json.load(open('scr_IN.json'))['rows']}
    ev={}
    for d,j in sorted(days.items()):
        if d in('2026-10-18','2026-11-22','2026-11-29'): continue
        for tier,v in (j.get('by_tier') or {}).items():
            for r in v:
                q=r.get('quarter');t=r['ticker'].upper()
                if q not in('Q4 FY26','Q1 FY27','Q2 FY27') or t not in scr or (r.get('sales_yoy_pct') is None and r.get('net_profit_yoy_pct') is None): continue
                k=(t,q);fd=(r.get('filing_date') or d)[:10]
                if k in ev and ev[k][0]<=fd: continue
                tm=r.get('filing_time_iso')
                mode='unk' if not tm else ('pre' if tm[:10]==fd and tm[11:16]<'10:00' else 'post')
                pc,pp=r.get('pat_curr_cr'),r.get('pat_prev_cr')
                ev[k]=(fd,mode,{'q':q,'tier':tier,'sg':r.get('sales_yoy_pct'),'pg':r.get('net_profit_yoy_pct'),'turn':bool(pc is not None and pp is not None and pc>0>pp),'loss':bool(pc is not None and pc<0),'d1':r.get('d1_pct')})
    by=collections.defaultdict(list)
    for (t,q),e in ev.items(): by[t].append(e)
    run([('IN',t,scr[t].get('mc') or 0,v) for t,v in by.items()],'in_ev.jsonl')
    print(len(ev),collections.Counter((e[2]['q'],e[1]) for e in ev.values()))
    # guidance raises
    by=collections.defaultdict(list)
    for e in json.load(open('gu_in.json'))['events']:
        if e['ticker'] in scr: by[e['ticker']].append((e['announcement_date'][:10],'unk',{'k':e['classification']}))
    run([('IN',t,scr[t].get('mc') or 0,v) for t,v in by.items()],'in_gu.jsonl')
if __name__=='__main__': main()
