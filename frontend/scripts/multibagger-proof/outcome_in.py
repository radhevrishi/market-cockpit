# zzz1473 — what happened to each company after each 30 June, from the exchange's own price files. Usage: python3 -I outcome_in.py <folder>
# in/dl_*.json: rows of NSE's list of delisted companies (nsearchives.nseindia.com/content/equities/delisted.xlsx)
import sys,json,bisect,collections,statistics as st,datetime,glob
B=sys.argv[1]+'/in/'
days=json.load(open(B+'days.json'));P=[json.loads(l) for l in open(B+'panel.jsonl')]
DL={}
for f in glob.glob(B+'dl_*.json'):
  for r in json.load(open(f)):
    if len(r)>4 and r[0]: DL[r[0].strip()]=r[4].strip().lower()
lives=collections.defaultdict(list)
for p in P: lives[p['k']].append(p)
END=len(days)-1
def fate(p):
  if p['d'][-1]>=END-20: return 'here'
  t=next((DL[s] for _,s in reversed(p['s']) if s in DL),'')
  if p['life']<p['lives']-1: return 'back'
  if 'compul' in t or 'liquid' in t: return 'struck off'
  if t: return 'bought'
  # mergers are not on NSE's list: a share that left close to its high and was really traded was taken over, not abandoned
  if p['a'][-1]>=.5*max(p['a'][-250:]) and st.median(p['v'][-60:])>=.1: return 'bought'
  return 'quiet'
def outcome(p,i,j):
  """growth factor of one rupee between day index i and j, and how it was found"""
  k=bisect.bisect_right(p['d'],i)-1
  if k<0 or i-p['d'][k]>10: return None,'no price'
  a=p['a'][k]
  if p['d'][-1]>=j-20:
    m=bisect.bisect_right(p['d'],j)-1; return p['a'][m]/a,'ok'
  f=fate(p); g=p['a'][-1]/a
  if f=='here': return g,'ok'
  if f=='struck off': return 0,'struck off'
  if f=='bought': return g,'bought'
  if f=='back':
    q=[x for x in lives[p['k']] if x['life']==p['life']+1][0]
    if q['i'][0][1]!=p['i'][-1][1]: return 0,'came back with new shares'
    r=q['c'][0]/p['c'][-1]; g*=r if r<3 else 1
    if q['d'][0]>j: return g,'suspended'   # not traded here on that day, valued at the price when it came back
    m=max(0,bisect.bisect_right(q['d'],j)-1); return g*q['a'][m]/q['a'][0],'came back'
  return g*.45,'quiet'
def at(d): return bisect.bisect_right(days,d)-1
def buys(y,h):
  i,j=at(f'{y}-06-30'),at(f'{y+h}-06-30')
  for p in P:
    k=bisect.bisect_right(p['d'],i)-1
    if k<0 or i-p['d'][k]>10 or p['c'][k]<1: continue
    g,w=outcome(p,i,j); yield p,g,w
if __name__=='__main__':
  out={'from':2013,'to':int(days[-1][:4]),'h':{}}
  pc=lambda a,c:round(100*sum(map(c,a))/len(a),1)
  s=lambda a:dict(n=len(a),med=round((st.median(a)-1)*100,1),half=pc(a,lambda v:v<=.5),dbl=pc(a,lambda v:v>=2),x3=pc(a,lambda v:v>=3),gone=0)
  for h in (1,3,5):
    A=[];L=[];how=collections.Counter()
    for y in range(2013,int(days[-1][:4])-h+1):
      for p,g,w in buys(y,h):
        A.append(g); how[w]+=1
        if fate(p)=='here': L.append(g)
    o={'all':s(A),'listed':s(L)}; o['all']['gone']=pc(A,lambda v:v==0); out['h'][h]=o; print(h,o,dict(how))
  out['companies']=len({p['k'] for p in P}); out['left']=len({p['k'] for p in P if p['life']==p['lives']-1 and fate(p)!='here'}); out['days']=len(days)
  json.dump(out,open(B+'outcomes.json','w')); print({k:out[k] for k in ('companies','left','days')})
