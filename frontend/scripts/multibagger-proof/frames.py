# zzz1473 — Multibagger test, step 1: the market value (public float) every US company stated, per quarter, from SEC frames.
# Run: python3 -I frames.py <folder>
import urllib.request,json,gzip,time,os,sys
D=sys.argv[1].rstrip('/')+'/fr/'; os.makedirs(D,exist_ok=True)
for y in range(2008,2027):
  for q in range(1,5):
    f=f'{D}{y}Q{q}.json'
    if os.path.exists(f): continue
    u=f'https://data.sec.gov/api/xbrl/frames/dei/EntityPublicFloat/USD/CY{y}Q{q}I.json'
    try:
      r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'research-script','Accept-Encoding':'gzip'}),timeout=60).read()
      try:r=gzip.decompress(r)
      except Exception:pass
      open(f,'wb').write(r)
    except Exception as e: print(y,q,e)
    time.sleep(.15)
import collections
n=collections.Counter();mx={}
for f in sorted(os.listdir(D)):
  for x in json.load(open(D+f))['data']:
    n[f[:4]]+=1; mx.setdefault(x['cik'],[]).append(x['val'])
print(dict(n),len(mx))
for lo in (1e7,2e7,5e7): print(lo,sum(1 for v in mx.values() if max(v)>=lo))
