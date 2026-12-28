from an import *
import collections
us=[e for e in load('us_ev.jsonl') if e['adv']>=1e6 and e['px']>=2];ind=[e for e in load('in_ev.jsonl') if e['adv']>=5e6 and e['px']>=20]
R={r:i for i,r in enumerate(RULES)}
def row(ev,T,r):
    ev=[e for e in ev if e['s'].get(str(T))];x=[e['s'][str(T)][R[r]] for e in ev];b=np.clip([e['s'][str(T)][0][1] for e in ev],-.6,1);m=np.clip([v[1] for v in x],-.6,1);f=np.array([v[0] is not None for v in x])
    sp=(m+b)/2
    return dict(n=len(ev),fill=round(f.mean()*100),wait=float(np.nanmedian([v[0] if v[0] is not None else np.nan for v in x])),mean=round(m.mean()*100,1),med1=round(float(np.median(b))*100,1),missed=round(float(b[~f].mean())*100,1) if (~f).any() else None,missedmed=round(float(np.median(b[~f]))*100,1) if (~f).any() else None,cheaper=round(float((m-b)[f].mean())*100,1),split=round(sp.mean()*100,1),sp10=round(float(np.percentile(sp,10))*100),b10=round(float(np.percentile(b,10))*100),beat1=round(float((b>0).mean())*100))
G={'good & >=3%':lambda e:good(e) and e['r']>=.03,'good & <3%':lambda e:good(e) and e['r']<.03,'other':lambda e:not good(e),'all':lambda e:True}
for nm,S in {'US 22-24':[e for e in us if e['d']<'2025'],'US 25-26':[e for e in us if e['d']>='2025'],'IN s1-2':[e for e in ind if e['q']!='Q2 FY27'],'IN s3':[e for e in ind if e['q']=='Q2 FY27']}.items():
    for T in((30,) if nm=='IN s3' else (30,60)):
        for k,fn in G.items():
            v=[e for e in S if fn(e)];a=row(v,T,'day1')
            print(f"{nm} T{T} {k:12s} n={a['n']} | day1 {a['mean']} med {a['med1']} beat {a['beat1']}% p10 {a['b10']}")
            for r in('wait5','pull1atr','ema21','brkD1','turn'):
                x=row(v,T,r);print(f"      {r:9s} {x['mean']:5} fill {x['fill']} wait {x['wait']} filled-better {x['cheaper']} day1-of-missed {x['missed']}/{x['missedmed']} split {x['split']} p10 {x['sp10']}")
for m in('us','in'):
    g=load(f'{m}_gu.jsonl')
    for k in('RAISE','REITERATION','DOWNGRADE'): 
        for T in(20,30): show(f'{m} guidance {k}',[e for e in g if e['k']==k],T)
# touch probabilities for 1 ATR and price gain distribution, size of ATR
