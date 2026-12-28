# zzz1481 — India part of the bankruptcy test: failures dated by their first documented default (india-dates.json) against today's listed companies.
# The accounts used are the newest year-end at least three months before the default. Usage: python3 -I judge_in.py <folder> <india-dates.json>
import json,sys,os
B,D=sys.argv[1],json.load(open(sys.argv[2])); L=json.load(open(B+'/lists.json')); S={}
for r in json.load(open(B+'/rows.json')): S.setdefault(r['t'],{})[r['m']]=r['s']
ab=lambda m:int(m[:4])*12+int(m[5:])
P=[];gone=[]
for x in D:
  c=[(m,s) for m,s in S.get(x['t'],{}).items() if 3<=ab(x['m'])-ab(m)<=27]
  if c: m,s=max(c); P.append((x['t'],x['m'],x['k'],m,s))
  else: gone.append(x['t'])
for p in sorted(P,key=lambda p:p[4]): print(*p)
print('no accounts from before the default:',gone)
N=[s for t in L['C'] for m,s in S.get(t,{}).items() if '2011'<=m<'2019']
print('comparison',len([t for t in L['C'] if t in S]),'companies',len(N),'company-years')
def show(name,F):
  a=sum((n>s)+.5*(n==s) for s in F for n in N)/len(F)/len(N)
  print(f"{name:34} n={len(F)} DANGER {sum(s<=40 for s in F)} ({100*sum(s<=40 for s in F)/len(F):.0f}%)  <=60 {sum(s<=60 for s in F)} ({100*sum(s<=60 for s in F)/len(F):.0f}%)  area {a:.2f}")
show('missed payment or default rating',[p[4] for p in P if p[2]=='D']); show('with debt restructurings',[p[4] for p in P])
print(f"others DANGER {100*sum(s<=40 for s in N)/len(N):.1f}%  <=60 {100*sum(s<=60 for s in N)/len(N):.1f}%")
W={r['t']+r['m']:r['w'] for r in json.load(open(B+'/rows.json'))}; F=[p[0]+p[3] for p in P if p[2]=='D']; O=[t+m for t in L['C'] for m in S.get(t,{}) if '2011'<=m<'2019']
F19=[t+m for t,y in json.load(open(os.path.dirname(os.path.abspath(sys.argv[2]))+'/india-later.json')).items() for m in S.get(t,{}) if m[:4]==str(y)]
print('failures 2019-2024',len(F19))
for k in W[F[0]]:
  f=lambda Z:(lambda v:f"{100*sum(v)/len(v):.0f}% of {len(v)}")([W[z][k] for z in Z if W[z][k] is not None])
  print(f"{k:38} before 2019 {f(F)} | 2019-2024 {f(F19)} | together {f(F+F19)} | others {f(O)}")
