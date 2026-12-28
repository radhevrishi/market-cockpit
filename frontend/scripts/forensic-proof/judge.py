# zzz1481 — bankruptcy test of the forensic score (USA), step 3: how many failures scored low beforehand. Usage: python3 -I judge.py <folder>
import json,glob,sys,random
R=[json.loads(l) for f in sorted(glob.glob(sys.argv[1]+'/rows-*.jsonl')) for l in open(f) if l.strip()]
band=lambda s:'DANGER' if s<=40 else 'WEAK' if s<=60 else 'OK' if s<80 else 'LOW RISK'
def auc(p,n):
  c={}
  for s in n:c[s]=c.get(s,0)+1
  t=0
  for s in p:t+=sum(v*(1 if k>s else .5 if k==s else 0) for k,v in c.items())
  return t/len(p)/len(n)
print(len(R),'company-years',len({r['c'] for r in R}),'companies')
for lo,hi in(('2011','2017'),('2018','2024'),('2018','2021'),('2022','2024')):
  X=[r for r in R if lo<=r['f'][:4]<=hi]; print(f'\nfiled {lo}-{hi}',len(X),'| no debt line in the market-wide data',sum(r['as'] for r in X))
  for k,t in(('o','first reading'),('n','live reading')):
    Y=[r for r in X if r[k] is not None]; F=[r for r in Y if r['d'] is not None and r['d']<=365]; N=[r for r in Y if not(r['d'] is not None and r['d']<=365)]
    q=lambda Z,c:100*sum(r[k]<=c for r in Z)/len(Z)
    rnd=random.Random(1); b=sorted(sum(rnd.choice(F)[k]<=40 for _ in F)/len(F)*100 for _ in range(2000))
    print(f"{t:14} failed {len(F):4} DANGER {q(F,40):.1f}% (range {b[50]:.0f}-{b[-51]:.0f})  <=60 {q(F,60):.1f}% | others {len(N)} DANGER {q(N,40):.1f}%  <=60 {q(N,60):.1f}% | area {auc([r[k] for r in F],[r[k] for r in N]):.3f}")
    Z=[r for r in Y if r['f']<='2024-12-28']; print('               bankrupt within 2 years:',{g:(f"{100*sum(r['d'] is not None and r['d']<=730 for r in z)/len(z):.2f}%",len(z)) for g in('DANGER','WEAK','OK','LOW RISK') if (z:=[r for r in Z if band(r[k])==g])})
  C=[r for r in X if r['o'] is not None and r['n'] is not None]; print('scores moved by 8+ points',sum(abs(r['o']-r['n'])>=8 for r in C),'of',len(C),'; down',sum(r['n']<=r['o']-8 for r in C))
