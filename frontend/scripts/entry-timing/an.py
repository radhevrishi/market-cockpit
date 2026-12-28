import json,sys,collections,numpy as np
from sim import RULES
def load(f): return [json.loads(l) for l in open(f)]
def stat(ev,T,min_n=30):
    """per rule: fill %, median days waited, mean and median result vs index, beat %, and versus day 1 on the same results (mean, t by period)"""
    ev=[e for e in ev if e['s'].get(str(T))]
    if len(ev)<min_n: return None
    M=np.array([[x[1] for x in e['s'][str(T)]] for e in ev]);F=np.array([[x[0] is not None for x in e['s'][str(T)]] for e in ev])
    W=np.array([[x[0] if x[0] is not None else np.nan for x in e['s'][str(T)]] for e in ev],float);DD=np.array([[x[2] if x[2] is not None else np.nan for x in e['s'][str(T)]] for e in ev],float)
    M=np.clip(M,-.6,1.0);per=np.array([e['d'][:4]+'Q'+str((int(e['d'][5:7])-1)//3+1) for e in ev]);o={}
    for i,r in enumerate(RULES):
        d=M[:,i]-M[:,0];pm=np.array([d[per==p].mean() for p in np.unique(per) if (per==p).sum()>=15])
        t=pm.mean()/(pm.std(ddof=1)/np.sqrt(len(pm))) if len(pm)>2 and pm.std()>0 else float('nan')
        f=F[:,i]
        o[r]=dict(fill=f.mean()*100,wait=np.nanmedian(W[:,i]) if f.any() else np.nan,mean=M[:,i].mean()*100,med=np.median(M[:,i])*100,fmed=np.median(M[f,i])*100 if f.any() else np.nan,fbeat=(M[f,i]>0).mean()*100 if f.any() else np.nan,dd=np.nanmedian(DD[:,i])*100 if f.any() else np.nan,vs=d.mean()*100,t=t,pos=f"{(pm>0).sum()}/{len(pm)}",
          fvs=d[f].mean()*100 if f.any() else np.nan, miss=M[~f,0].mean()*100 if (~f).any() else np.nan)
    return len(ev),o
def show(name,ev,T):
    r=stat(ev,T)
    if not r: print(name,'too few',len(ev));return
    n,o=r;print(f'\n## {name}  n={n}  horizon {T}');print('rule      fill%  wait  mean   med  |filled: med beat% drawdn | vs day1 mean  t  periods+ | filled only  day1 of the missed')
    for k,x in o.items(): print(f"{k:9s} {x['fill']:5.0f} {x['wait']:5.0f} {x['mean']:6.1f} {x['med']:6.1f} | {x['fmed']:6.1f} {x['fbeat']:5.0f} {x['dd']:6.1f} | {x['vs']:6.2f} {x['t']:5.1f} {x['pos']:>6s} | {x['fvs']:6.1f} {x['miss']:6.1f}")
def good(e): return ((e.get('sg') or -99)>=15 and ((e.get('pg') or -99)>=25 or e.get('turn'))) and not e.get('loss')
