# zzz1473 — turns the replay rows into src/data/multibagger-proof.json. Usage: python3 -I judge.py <dir with rows-*.jsonl> <out.json> <date>
# Every figure compares a grade with all graded companies bought in the same year. Ranges: 98%, companies drawn again 600 times.
import json, glob, sys, random, collections, statistics as st
SRC, OUT, AT = sys.argv[1:4]
QUIET = float(sys.argv[4]) if len(sys.argv) > 4 else 0.45  # value left when a company goes dark (the replay uses 0.45)
BOUGHT = float(sys.argv[5]) if len(sys.argv) > 5 else 1.0  # takeover gain on top of the last value (none by default)
H = {1: 0, 3: 2, 5: 3}
rows = [json.loads(l) for f in sorted(glob.glob(SRC + '/rows-?.jsonl')) for l in open(f) if l.strip()]
rows = [r for r in rows if 20 <= r['cap'] <= 10000 and r['sic'] and not 6000 <= r['sic'] < 6800]
G = {'A+': 'A', 'A': 'A', 'B+': 'B+', 'B': 'B', 'C': 'C', 'D': 'D'}
grade = lambda r: G[r['g']]
band = lambda r: None if r['fsc'] is None else 'danger' if r['fsc'] <= 40 else 'weak' if r['fsc'] <= 60 else 'ok' if r['fsc'] < 80 else 'low'
year = lambda r: r['at'][:4]

def ret(r, k):
    v = r['r'][k]
    if v is not None and r['how'][k] == 'quiet' and QUIET != 0.45: v = ((v / 100 + 1) / 0.45 * QUIET - 1) * 100
    if v is not None and r['how'][k] == 'bought' and BOUGHT != 1: v = ((v / 100 + 1) * BOUGHT - 1) * 100
    return v

def stat(X, k, mid, boot=True):
    v = [ret(r, k) for r in X]; n = len(v)
    if n < 30: return None
    ex = [ret(r, k) - mid[year(r)] for r in X]; pc = lambda c: round(100 * sum(map(c, v)) / n, 1)
    o = dict(n=n, co=len({r['c'] for r in X}), bk=round(100 * sum(r['how'][k] == 'bankrupt' for r in X) / n, 1), half=pc(lambda x: x <= -50), dbl=pc(lambda x: x >= 100),
             x3=pc(lambda x: x >= 200), x5=pc(lambda x: x >= 400), med=round(st.median(v), 1), ex=round(st.median(ex), 1), beat=round(100 * sum(e > 0 for e in ex) / n))
    by = collections.defaultdict(list)
    for r, e in zip(X, ex): by[year(r)].append(e)
    big = {y: a for y, a in by.items() if len(a) >= 10}
    o['yrs'] = [sum(st.median(a) > 0 for a in big.values()), len(big)]
    if boot:
        co = collections.defaultdict(list)
        for r, e in zip(X, ex): co[r['c']].append(e)
        L = list(co.values()); rnd = random.Random(7); m = []
        for _ in range(600): m.append(st.median([e for a in rnd.choices(L, k=len(L)) for e in a]))
        m.sort(); o['lo'], o['hi'] = round(m[6], 1), round(m[-7], 1)
    return o

def block(R, keys, key, k):
    T = [r for r in R if ret(r, k) is not None]; by = collections.defaultdict(list)
    for r in T: by[year(r)].append(ret(r, k))
    mid = {y: st.median(v) for y, v in by.items()}
    d = {'all': stat(T, k, mid, False)}
    for g in keys: d[g] = stat([r for r in T if key(r) == g], k, mid)
    return d

GR = ['A', 'B+', 'B', 'C', 'D']; BD = ['danger', 'weak', 'ok', 'low']
alive = [r for r in rows if r['al']]
top = [r for r in rows if r['s'] >= 68]
us = dict(from_=min(r['at'] for r in rows), to=max(r['at'] for r in rows), cases=len(rows), companies=len({r['c'] for r in rows}), listed=len({r['c'] for r in alive}),
          bankrupt=len({r['c'] for r in rows if r['bk']}), h={})
for h, k in H.items():
    us['h'][h] = dict(grades=block(rows, GR, grade, k), listed=block(alive, GR, grade, k), danger=block(rows, BD, band, k))
# good grade, split by the forensic score
k = 2; T = [r for r in rows if ret(r, k) is not None]; by = collections.defaultdict(list)
for r in T: by[year(r)].append(ret(r, k))
mid = {y: st.median(v) for y, v in by.items()}
us['top3'] = {n: stat([r for r in T if r['s'] >= 68 and band(r) in b], k, mid) for n, b in (('danger', ['danger', 'weak']), ('safe', ['ok', 'low']))}
us['low3'] = {n: stat([r for r in T if r['s'] < 42 and band(r) in b], k, mid) for n, b in (('danger', ['danger', 'weak']), ('safe', ['ok', 'low']))}
us['from'] = us.pop('from_')
import os
IN = json.load(open(SRC + '/in/outcomes.json')) if os.path.exists(SRC + '/in/outcomes.json') else None
json.dump(dict(at=AT, us=us, **({'in': IN} if IN else {})), open(OUT, 'w'), separators=(',', ':'))
for h in H:
    for s in ('grades', 'listed', 'danger'):
        print(f'\n{s} after {h} years')
        for g, o in us['h'][h][s].items(): print(f'{g:7}', o)
print('\ngood grades by forensic', us['top3'], '\nD by forensic', us['low3'], {a: us[a] for a in ('from', 'to', 'cases', 'companies', 'listed', 'bankrupt')})
