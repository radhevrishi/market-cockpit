# zzz1473 — one adjusted daily series per Indian company. NSE's "previous close" is not corrected for splits, so splits are read from the jump itself.
# Usage: python3 -I panel_in.py <folder with nse/>
# daily NSE price files -> one adjusted daily series per issuer (ISIN issuer code), written as json lines
import glob,zipfile,csv,io,json,sys,os
from array import array
from multiprocessing import Pool
B=sys.argv[1]+'/';OK={'EQ','BE','BZ','SM','ST','SZ','BL'}
def rd(f):
  try:
    z=zipfile.ZipFile(f);t=z.read(z.namelist()[0]).decode('utf8','replace')
  except Exception as e: return f,[]
  o={};day=os.path.basename(f)[:10]
  for r in csv.DictReader(io.StringIO(t)):
    n='ISIN' in r and 'TckrSymb' in r
    ser=(r['SctySrs'] if n else r['SERIES']).strip();isin=(r['ISIN'] or '').strip()
    if ser not in OK or not isin.startswith('INE') or isin[7:9]!='01': continue
    s,op,c,p,v=(r['TckrSymb'],r['OpnPric'],r['ClsPric'],r['PrvsClsgPric'],r['TtlTrfVal']) if n else (r['SYMBOL'],r['OPEN'],r['CLOSE'],r['PREVCLOSE'],r['TOTTRDVAL'])
    k=isin[:7]
    x=(k,isin[9:11],s.strip(),float(op),float(c),float(p or 0),float(v or 0),ser)
    if k not in o or o[k][6]<x[6]: o[k]=x
  return day,list(o.values())
def since(v,d0):  # the name or ISIN in force on the first day, then every change
  i=max([n for n,z in enumerate(v) if z[0]<=d0],default=0);return v[i:]
LV=[(a,b) for b in range(2,21) for a in range(1,b)]
lv=sorted({round(a/b,4) for a,b in [(1,2),(1,3),(2,3),(1,4),(1,5),(2,5),(1,10),(1,20),(3,5),(3,4),(4,5),(1,6),(1,15),(2,7),(3,7),(4,7),(5,7),(5,6),(1,8),(1,25),(1,50),(1,100),(3,8),(5,8),(2,9),(4,9),(5,9),(1,11),(2,11),(1,12),(3,10),(1,7),(1,30),(1,40)]})
if __name__=='__main__':
  fs=sorted(glob.glob(B+'nse/*.zip'));S={}
  with Pool(3) as p:
    days=[]
    for day,rs in p.imap(rd,fs,chunksize=20):
      i=len(days);days.append(day)
      for k,ser,s,op,c,pr,v,sr in rs:
        a=S.setdefault(k,{'d':array('i'),'c':array('d'),'o':array('d'),'p':array('d'),'v':array('d'),'s':[],'i':[]})
        a['d'].append(i);a['c'].append(c);a['o'].append(op);a['p'].append(pr);a['v'].append(v)
        if not a['s'] or a['s'][-1][1]!=s: a['s'].append((day,s))
        if not a['i'] or a['i'][-1][1]!=ser: a['i'].append((day,ser))
  json.dump(days,open(B+'in/days.json','w'))
  with open(B+'in/panel.jsonl','w') as w:
    T={}
    for k,a in S.items():
      cut=[0]+[j for j in range(1,len(a['d'])) if a['d'][j]-a['d'][j-1]>120]+[len(a['d'])]
      for q in range(len(cut)-1):
        x,y=cut[q],cut[q+1]; d0,d1=days[a['d'][x]],days[a['d'][y-1]]
        nm=[z for z in a['s'] if z[0]<=d1]; ii=[z for z in a['i'] if z[0]<=d1]
        T[(k,q,len(cut)-1)]={**{f:a[f][x:y] for f in 'dcopv'},'s':since(nm,d0),'i':since(ii,d0)}
    for (k,life,lives),a in T.items():
      n=len(a['d']);f=[1.0]*n;ev=[];chg={d for d,_ in a['i'][1:]}
      for j in range(1,n):
        r=a['o'][j]/a['c'][j-1] if a['c'][j-1]>0 else 1; r2=a['c'][j]/a['c'][j-1] if a['c'][j-1]>0 else 1
        day=days[a['d'][j]];gap=a['d'][j]-a['d'][j-1];near=any(abs(sum(days[a['d'][j]]==c for c in chg)) for _ in [0]) if chg else False
        q=min(r,r2) if r<1 else r
        if (r<0.78 and r2<0.8) or (near and (r<0.9)):
          L=min(lv,key=lambda x:abs(x/((r*r2)**.5)-1)); f[j]=L; ev.append((day,round(r,3),round(r2,3),L,gap,near))
        elif near and r>1.7:   # consolidation
          L=min(lv,key=lambda x:abs((1/x)/((r*r2)**.5)-1)); f[j]=1/L; ev.append((day,round(r,3),round(r2,3),round(1/L,3),gap,near))
      m=1.0;ad=[0]*n
      for j in range(n-1,-1,-1): ad[j]=a['c'][j]*m; m*=f[j]
      w.write(json.dumps({'k':k,'life':life,'lives':lives,'s':a['s'],'i':a['i'],'ev':ev,'d':list(a['d']),'a':[float('%.5g'%x) for x in ad],'c':list(a['c']),'v':[round(x/1e7,2) for x in a['v']]})+'\n')
  print(len(days),len(S))
