# zzz1480 — price facts and later results of every sampled company on each 30 September. Usage: python3 -I at_in.py <folder>
# Needs in/panel.jsonl (panel_in.py), scr/pick.json (pages_in.py). Writes in/at.json: company -> year -> facts.
import sys,json,bisect,importlib.util,os
B=sys.argv[1]+'/'
sp=importlib.util.spec_from_file_location('o',os.path.join(os.path.dirname(os.path.abspath(__file__)),'outcome_in.py'));o=importlib.util.module_from_spec(sp);sp.loader.exec_module(o)
LAST=int(o.days[-1][:4]);keys=set(json.load(open(B+'scr/pick.json')));R={}
for p in o.P:
  if p['k'] not in keys: continue
  for y in list(range(2018,2026))+['now']:
    i=o.END if y=='now' else o.at(f'{y}-09-30');k=bisect.bisect_right(p['d'],i)-1
    if k<0 or i-p['d'][k]>10 or p['c'][k]<1: continue
    a=p['a'];f=p['c'][k]/a[k]                       # f: adjusted price -> price of that day
    back=lambda n:round((a[k]/a[k-n]-1)*100,1) if k>=n else None
    avg=lambda n:round(sum(a[k-n+1:k+1])/n*f,3) if k+1>=n else None
    day=o.days[p['d'][k]]
    x=dict(s=next((s for d,s in reversed(p['s']) if d<=day),p['s'][0][1]),px=p['c'][k],a=round(a[k],4),w=back(5),m=back(21),q=back(63),y=back(250),hi=round(max(a[max(0,k-249):k+1])*f,3),s50=avg(50),s200=avg(200),
      v=sorted(p['v'][max(0,k-59):k+1])[min(k+1,60)//2],here=o.fate(p)=='here')
    if y!='now':
      x['r']={}
      for h in (1,3,5):
        if y+h>LAST: continue
        g,w=o.outcome(p,i,o.at(f'{y+h}-09-30'))
        if g is not None: x['r'][h]=[round((g-1)*100,1),w]
    R.setdefault(p['k'],{})[y]=x
json.dump(R,open(B+'in/at.json','w'));print(len(R),'companies',{y:sum(str(y) in map(str,v) for v in R.values()) for y in list(range(2018,2026))+['now']})
