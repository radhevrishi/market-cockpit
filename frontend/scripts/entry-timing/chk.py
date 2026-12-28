import json,collections
from sim import *
import sys
ev=[json.loads(l) for l in open(sys.argv[1])];g=collections.defaultdict(list)
C={}
for e in ev:
    k=(e['m'],e['t'])
    if k not in C: C[k]=bars(*k)
    b=C[k];i=b['d'].index(e['d'])
    med=np.median(b['v'][max(0,i-30):i-5]) or np.nan
    if i+4<len(b['d']): g[(e.get('q',''),e['mode'])].append([b['v'][i+j]/med for j in range(-5,4)])
for k,v in sorted(g.items()): print(k,len(v),'median volume ratio at offsets -5..+3 from reaction day',np.round(np.nanmedian(np.array(v),0),2))
q=collections.Counter((e.get('q'),e['d']) for e in ev);print(q.most_common(12))
