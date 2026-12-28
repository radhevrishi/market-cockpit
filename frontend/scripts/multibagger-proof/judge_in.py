# zzz1480 — adds the India grade result to src/data/multibagger-proof.json. Usage: python3 -I judge_in.py <in/rows-in-year.jsonl> <multibagger-proof.json or -> [quiet value] [same,near,n from the check]
# Same rules as judge.py: points against the middle graded company bought on the same day; 98% range from companies drawn again 600 times.
import json,sys,random,collections,statistics as st
Q=float(sys.argv[3]) if len(sys.argv)>3 else .45
rows=[json.loads(l) for l in open(sys.argv[1]) if l.strip()]
G={'A+':'A','A':'A','B+':'B+','B':'B','C':'C','D':'D'};grade=lambda r:G[r['g']]
band=lambda r:None if r['fsc'] is None else 'danger' if r['fsc']<=40 else 'weak' if r['fsc']<=60 else 'ok' if r['fsc']<80 else 'low'
def ret(r,h):
  x=r['r'].get(str(h))
  if not x: return None
  return ((x[0]/100+1)/.45*Q-1)*100 if x[1]=='quiet' else x[0]
gone=lambda r,h:r['r'][str(h)][1] in ('struck off','came back with new shares','suspended')
def stat(X,h,mid,boot=True):
  n=len(X)
  if n<30: return None
  v=[ret(r,h) for r in X];ex=[a-mid[r['y']] for a,r in zip(v,X)];pc=lambda c:round(100*sum(map(c,v))/n,1)
  o=dict(n=n,co=len({r['k'] for r in X}),bk=round(100*sum(gone(r,h) for r in X)/n,1),half=pc(lambda x:x<=-50),dbl=pc(lambda x:x>=100),x3=pc(lambda x:x>=200),x5=pc(lambda x:x>=400),med=round(st.median(v),1),ex=round(st.median(ex),1),beat=round(100*sum(e>0 for e in ex)/n))
  by=collections.defaultdict(list)
  for r,e in zip(X,ex): by[r['y']].append(e)
  big=[a for a in by.values() if len(a)>=10];o['yrs']=[sum(st.median(a)>0 for a in big),len(big)]
  if boot:
    co=collections.defaultdict(list)
    for r,e in zip(X,ex): co[r['k']].append(e)
    L=list(co.values());rnd=random.Random(7);m=sorted(st.median([e for a in rnd.choices(L,k=len(L)) for e in a]) for _ in range(600));o['lo'],o['hi']=round(m[6],1),round(m[-7],1)
  return o
def block(R,keys,key,h):
  T=[r for r in R if ret(r,h) is not None];by=collections.defaultdict(list)
  for r in T: by[r['y']].append(ret(r,h))
  mid={y:st.median(a) for y,a in by.items()};d={'all':stat(T,h,mid,False)}
  for g in keys: d[g]=stat([r for r in T if key(r)==g],h,mid)
  return d
def loss(h):
  # How often B and better lost half or more, against D; the 98% range of the difference, companies drawn again 600 times.
  co=collections.defaultdict(list)
  for r in rows:
    if (v:=ret(r,h)) is not None and r['g']!='C': co[r['k']].append((r['g']=='D',v<=-50))
  def two(L): return [100*st.mean(b for a in L for d,b in a if d==w) for w in (False,True)]
  L=list(co.values());g,d=two(L);rnd=random.Random(3);m=sorted((lambda z:z[0]-z[1])(two(rnd.choices(L,k=len(L)))) for _ in range(600))
  return dict(good=round(g,1),d=round(d,1),lo=round(m[6],1),hi=round(m[-7],1))
GR=['A','B+','B','C','D'];BD=['danger','weak','ok','low'];here=[r for r in rows if r['here']]
o=dict(cases=len(rows),companies=len({r['k'] for r in rows}),left=len({r['k'] for r in rows if not r['here']}),h={h:dict(grades=block(rows,GR,grade,h),listed=block(here,GR,grade,h),danger=block(rows,BD,band,h),loss=loss(h)) for h in (1,3,5)})
o['from']=f"{min(r['y'] for r in rows)}-09-30";o['to']=f"{max(r['y'] for r in rows)}-09-30"
for h in (1,3,5):
  for s in ('grades','listed','danger'):
    print(f'\n{s} after {h} years')
    for g,x in o['h'][h][s].items(): print(f'{g:7}',x)
print('lost half',{h:o['h'][h]['loss'] for h in o['h']});print({a:o[a] for a in ('cases','companies','left','from','to')})
if sys.argv[2]!='-':
  a=[int(x) for x in sys.argv[4].split(',')];o['agree']=dict(same=a[0],near=a[1],n=a[2])
  j=json.load(open(sys.argv[2]));j['in']['g']=o;json.dump(j,open(sys.argv[2],'w'),separators=(',',':'))
