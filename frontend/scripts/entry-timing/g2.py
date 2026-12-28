from an import *
exec(open('fin.py').read().split("for nm,S in")[0])
for m in('us','in'):
    g=load(f'{m}_gu.jsonl')
    for K in(['RAISE'],['REITERATION'],['DOWNGRADE']):
        for lab,f in(('>=3',lambda e:e['r']>=.03),('<3',lambda e:e['r']<.03)):
            for T in(20,30):
                v=[e for e in g if e['k'] in K and f(e) and e['s'].get(str(T))]
                if len(v)<20: continue
                a=row(v,T,'day1');print(m,K,lab,T,a['n'],'day1',a['mean'],a['med1'],a['beat1'],*[f"| {r} {row(v,T,r)['mean']} f{row(v,T,r)['fill']}" for r in('wait5','pull1atr','brkD1')])
