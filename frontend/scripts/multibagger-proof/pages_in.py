# zzz1474 — screener.in company pages for a random sample of every company that traded on a 30 September 2018-2025 (gone ones too).
# One page every 3 seconds, from the site's own public list of company pages. Usage: python3 -I pages_in.py <folder> <how many> [list only]
import sys,json,os,random,re,time,html,bisect,subprocess,urllib.parse
B=sys.argv[1]+'/';N=int(sys.argv[2])
days=json.load(open(B+'in/days.json'));P=[json.loads(l) for l in open(B+'in/panel.jsonl')]
slug={}
for l in open(B+'scr/slugs.txt'):
  s=html.unescape(urllib.parse.unquote(l.strip()));slug.setdefault(s.split('/')[0],s)
  if s.endswith('/consolidated'): slug[s.split('/')[0]]=s
q=[bisect.bisect_right(days,f'{y}-09-30')-1 for y in range(2018,2026)]
U={}
for p in P:
  if any((k:=bisect.bisect_right(p['d'],i)-1)>=0 and i-p['d'][k]<=10 and p['c'][k]>=1 for i in q): U.setdefault(p['k'],[]).extend(s for _,s in p['s'])
keys=sorted(U);random.Random(1474).shuffle(keys)
pick={k:next((slug[s] for s in reversed(U[k]) if s in slug),None) for k in keys}
json.dump(pick,open(B+'scr/pick.json','w'));print(len(keys),'companies,',sum(v is None for v in pick.values()),'without a page')
if len(sys.argv)>3: print([ (k,U[k]) for k in keys if not pick[k]]);sys.exit()
os.makedirs(B+'scr/p',exist_ok=True);bad=0;t0=time.time()
for n,k in enumerate(keys[:N]):
  f=B+f'scr/p/{k}.html'
  if not pick[k] or os.path.exists(f): continue
  u='https://www.screener.in/company/'+urllib.parse.quote(pick[k])+'/'
  c=subprocess.run(['curl','-s','-L','-m','40','--compressed','-o',f+'.t','-w','%{http_code}',u],capture_output=True,text=True).stdout
  if c=='200': os.rename(f+'.t',f);bad=0
  elif c=='404': open(B+'scr/missing.txt','a').write(k+' '+pick[k]+'\n')
  else:
    bad+=1;print(n,k,c,flush=True);time.sleep(60*bad)
    if bad>5: print('stopped');break
  if n%100==0: print(n,round(time.time()-t0),flush=True)
  time.sleep(3)
print('done')
