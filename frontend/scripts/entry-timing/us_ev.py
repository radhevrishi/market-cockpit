import json,collections
from sim import *
def main():
    scr={x['t']:x for x in json.load(open('scr_US.json'))['rows']};fr=json.load(open('frames.json'))
    Q={'rev':collections.defaultdict(dict),'ni':collections.defaultdict(dict),'op':collections.defaultdict(dict)};A={k:collections.defaultdict(dict) for k in Q}
    name={'RevenueFromContractWithCustomerExcludingAssessedTax':'rev','Revenues':'rev','NetIncomeLoss':'ni','OperatingIncomeLoss':'op'}
    for k in sorted(fr,key=lambda k:0 if k.startswith('RevenueFrom') else 1):
        tag,per=k.split('|');n=name[tag]
        for c,(v,s,e) in fr[k].items(): (Q if 'Q' in per else A)[n][c].setdefault(e,(s,v))
    def ser(n,c):
        q={e:v for e,(s,v) in Q[n].get(c,{}).items()}
        for e,(s,v) in A[n].get(c,{}).items():
            if e in q: continue
            ins=[x for x in q if s<x<e]
            if len(ins)==3: q[e]=v-sum(q[x] for x in ins)
        return q
    D_=D.date.fromisoformat
    def yoy(q,day):
        c=[e for e in q if 8<=(D_(day)-D_(e)).days<=100]
        if not c: return None
        e=max(c);p=[x for x in q if 350<=(D_(e)-D_(x)).days<=380]
        return (q[e],q[p[0]]) if p else None
    jobs=[];seen=set();gu=collections.defaultdict(list)
    for e in json.load(open('gu_us.json'))['events']: gu[e['ticker']].append((e['announcement_date'][:10],e['classification']))
    gj=[]
    for l in open('subs.jsonl'):
        o=json.loads(l);t=next((x for x in o['tk'] if x in scr),None)
        if not t or t in seen: continue
        seen.add(t);mc=scr[t].get('mc') or 0
        rq,nq=ser('rev',o['cik']),ser('ni',o['cik']);evs=[];last=None;tm={}
        for fd,acc,rep in sorted(o['ev']):
            dt=D.datetime.fromisoformat(acc.replace('Z','+00:00')).astimezone(ET);day=dt.date().isoformat();mode='post' if dt.hour>=16 else 'pre'
            tm[day]=mode
            if day<'2022-04-01' or (last and (D_(day)-D_(last)).days<45): continue   # first results filing of the quarter
            last=day;r=yoy(rq,day);n=yoy(nq,day)
            sg=(r[0]/r[1]-1)*100 if r and r[1]>0 else None;pg=(n[0]/n[1]-1)*100 if n and n[1]>0 else None
            evs.append((day,mode,{'sg':sg,'pg':pg,'turn':bool(n and n[1]<0<n[0]),'loss':bool(n and n[0]<0)}))
        if mc>=300: jobs.append(('US',t,mc,evs))
        g=[]
        for d,k in gu.get(t,[]):
            x=next((z for z in (d,(D_(d)-D.timedelta(1)).isoformat(),(D_(d)+D.timedelta(1)).isoformat()) if z in tm),None)
            g.append((x or d,tm.get(x,'unk'),{'k':k}))
        if g: gj.append(('US',t,mc,g))
    run(jobs,'us_ev.jsonl');run(gj,'us_gu.jsonl');print(len(jobs))
if __name__=='__main__': main()
