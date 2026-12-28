import json,os,sys,numpy as np,datetime as D,bisect,multiprocessing as mp
from zoneinfo import ZoneInfo
ET=ZoneInfo('America/New_York')
def bars(m,t):
    f=f'bars/{m}_{t}.json'
    if not os.path.exists(f): return None
    j=json.load(open(f));b=j.get('bars')
    if not b or len(b['t'])<80: return None
    off=0 if m=='US' else 19800
    d=[D.datetime.fromtimestamp(x/1000+off,D.timezone.utc).strftime('%Y-%m-%d') for x in b['t']]
    a={k:np.array(b[k],float) for k in 'ohlcv'};ok=(a['c']>0)&(a['o']>0)&(a['h']>0)&(a['l']>0)
    a={k:v[ok] for k,v in a.items()};a['d']=[x for x,y in zip(d,ok) if y]
    return a
def ema(c,n):
    e=np.empty(len(c));k=2/(n+1);e[0]=c[0]
    for i in range(1,len(c)): e[i]=e[i-1]+k*(c[i]-e[i-1])
    return e
IX={}
def idx(m,big):
    k={'IN':('HDFCSML250','NIFTYBEES'),'US':('IWM','SPY')}[m][big]
    if (m,big) not in IX:
        b=bars(m,k);IX[m,big]=(dict(zip(b['d'],b['c'])),dict(zip(b['d'],b['o'])))
    return IX[m,big]
RULES=['day1','open2','wait5','wait10','wait20','pull1atr','pull2atr','ema21','half','brkD1','brkBase','turn']
COST={'IN':.004,'US':.002}
def simulate(m,b,at,pre,big,hor,win=20,ent=None):
    o,h,l,c,d=b['o'],b['h'],b['l'],b['c'],b['d'];n=len(c)
    H=max(hor)
    ic,io=idx(m,big)
    e21=b['e21'];atr=b['atr'];A=atr[at] if atr[at]>0 else np.nan
    c1=c[at];out={}
    E={}  # rule -> (i, price, atOpen?)
    E['day1']=(at,c1)
    if at+1<n: E['open2']=(at+1,o[at+1])
    for k in(5,10,20):
        if at+k<n: E[f'wait{k}']=(at+k,c[at+k])
    end=min(n-1,at+win)
    def lim(f,start=1):
        for i in range(at+start,end+1):
            p=f(i)
            if p is not None and l[i]<=p: return (i,min(o[i],p))
    r=lim(lambda i:c1-A);  E['pull1atr']=r
    r=lim(lambda i:c1-2*A);E['pull2atr']=r
    E['ema21']=lim(lambda i:e21[i-1]) if c1>e21[at] else None
    P0=c[pre];E['half']=lim(lambda i:(P0+c1)/2) if c1>P0 else None
    def nxt(cond,start=1):
        for i in range(at+start,end):
            if cond(i): return (i+1,o[i+1]) if i+1<n else None
    E['brkD1']=nxt(lambda i:c[i]>h[at])
    mx=np.maximum.accumulate(h[at:end+1])
    E['brkBase']=nxt(lambda i:c[i]>mx[i-at-1],6)
    lo=np.minimum.accumulate(l[at:end+1])
    E['turn']=nxt(lambda i:lo[i-at]<=c1-A and c[i]>h[i-1],2)
    i0=ic.get(d[at])
    if not i0: return None
    for T in hor:
        z=at+T
        if z>=n or d[z] not in ic: out[T]=None;continue
        iz=ic[d[z]];tot=iz/i0;v=[]
        for r in RULES:
            e=E.get(r)
            if e is None or e[0]>z: v.append((None,0.0,None));continue
            i,p=e
            if i==at: w=1.0
            else:
                ii=ic.get(d[i]) if r.startswith('wait') else io.get(d[i],ic.get(d[i]))
                if r in('pull1atr','pull2atr','ema21','half'): ii=ic.get(d[i])
                if not ii: v.append((None,0.0,None));continue
                w=ii/i0
            g=w*c[z]/p*(1-COST[m]);dd=min(l[i+1:z+1].min()/p-1,0) if z>i else 0
            v.append((i-at,float(np.clip(g/tot-1,-1,3)),float(dd)))
        out[T]=v
    return out
def feats(m,b,at,pre,big):
    c=b['c'];ic,_=idx(m,big);d=b['d']
    x=c[at]/c[pre]-1; i0,i1=ic.get(d[pre]),ic.get(d[at])
    if not i0 or not i1: return None
    j=max(0,at-251)
    return dict(d=d[at],r=x-(i1/i0-1),raw=x,atrx=(c[at]-b['e21'][at])/b['atr'][at] if b['atr'][at]>0 else 0,e21=c[at]/b['e21'][at]-1,
      h52=c[at]/b['h'][j:at+1].max()-1 if at>=200 else None,s200=(c[at]/c[at-199:at+1].mean()-1) if at>=199 else None,
      adv=float(np.median((c*b['v'])[max(0,at-20):at])) if at>20 else 0,px=c[at],clv=(c[at]-b['l'][at])/max(b['h'][at]-b['l'][at],1e-9))
def prep(b):
    c,h,l=b['c'],b['h'],b['l'];pc=np.r_[c[0],c[:-1]];tr=np.maximum(h-l,np.maximum(abs(h-pc),abs(l-pc)))
    b['e21']=ema(c,21);b['atr']=ema(tr,27)  # Wilder 14
    # ATR at day before is not distorted by the result day itself
    b['atr']=np.r_[b['atr'][0],b['atr'][:-1]]
    return b
def locate(d,day,mode):
    """mode: pre = traded on it that day, post = next session"""
    i=bisect.bisect_left(d,day);on=i<len(d) and d[i]==day
    at=i+1 if (on and mode=='post') else i
    pre=at-1
    if mode=='unk' and on: at=i+1;pre=i-1
    if pre<60 or at>=len(d): return None
    if (D.date.fromisoformat(d[at])-D.date.fromisoformat(day)).days>8: return None
    return pre,at
def work(a):
    m,t,mc,evs=a;b=bars(m,t)
    if b is None: return []
    prep(b);big=int(mc>=(30000 if m=='IN' else 10000));o=[]
    for day,mode,x in evs:
        k=locate(b['d'],day,mode)
        if not k: continue
        pre,at=k;f=feats(m,b,at,pre,big)
        if not f: continue
        s=simulate(m,b,at,pre,big,(20,30,60,120))
        if s: o.append({'m':m,'t':t,'mc':mc,'big':big,'mode':mode,**x,**f,'s':s})
    return o
def run(jobs,fn):
    with mp.Pool(4) as p, open(fn,'w') as f:
        n=0
        for r in p.imap_unordered(work,jobs,chunksize=8):
            for e in r: f.write(json.dumps(e)+'\n');n+=1
    print(fn,n)
