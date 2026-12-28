# zzz1473 — daily NSE price files since 2013, companies that disappeared included. Usage: python3 -I prices_in.py <folder>
import datetime as d,os,sys,time,urllib.request,urllib.error,concurrent.futures as cf
O=sys.argv[1]+'/nse/';M='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split()
os.makedirs(O,exist_ok=True)
def get(x):
  f=O+x.isoformat()+'.zip'
  if os.path.exists(f): return
  u=f'https://nsearchives.nseindia.com/content/historical/EQUITIES/{x.year}/{M[x.month-1]}/cm{x.day:02d}{M[x.month-1]}{x.year}bhav.csv.zip' if x<d.date(2024,7,8) else f'https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{x:%Y%m%d}_F_0000.csv.zip'
  for t in range(4):
    try:
      b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=30).read()
      if b[:2]==b'PK': open(f,'wb').write(b)
      return
    except urllib.error.HTTPError as e:
      if e.code==404: return
      time.sleep(3*(t+1))
    except Exception: time.sleep(3*(t+1))
  print('fail',x,flush=True)
a=d.date(2013,1,1);L=[]
while a<=d.date.today():
  if a.weekday()<5: L.append(a)
  a+=d.timedelta(1)
with cf.ThreadPoolExecutor(3) as p: list(p.map(get,L))
print('done')
