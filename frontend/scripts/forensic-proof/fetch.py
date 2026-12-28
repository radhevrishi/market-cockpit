# zzz1481 — bankruptcy test of the forensic score (USA), step 1: SEC accounts and 8-K lists of every filer with assets of $20M or more.
# Run: python3 -I fetch.py <folder>      (can be stopped and started again; about half an hour, 9 requests a second)
import urllib.request,json,gzip,time,os,threading,sys,queue,re
B=sys.argv[1].rstrip('/')+'/'
for d in('fr','sub','facts'): os.makedirs(B+d,exist_ok=True)
TAGS=set('''Assets LiabilitiesAndStockholdersEquity Liabilities StockholdersEquity StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest PartnersCapital MembersEquity LimitedLiabilityCompanyLLCMembersEquityIncludingPortionAttributableToNoncontrollingInterest
NetIncomeLoss NetIncomeLossAvailableToCommonStockholdersBasic ProfitLoss OperatingIncomeLoss IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments
InterestExpense InterestExpenseNonoperating InterestExpenseDebt InterestAndDebtExpense InterestExpenseOperating InterestPaidNet InterestPaid DepreciationDepletionAndAmortization DepreciationAndAmortization DepreciationAmortizationAndAccretionNet Depreciation
NetCashProvidedByUsedInOperatingActivities NetCashProvidedByUsedInOperatingActivitiesContinuingOperations PaymentsToAcquirePropertyPlantAndEquipment PaymentsToAcquireProductiveAssets PaymentsToAcquireOtherPropertyPlantAndEquipment PaymentsForCapitalImprovements PaymentsToAcquireMachineryAndEquipment PaymentsToAcquireOilAndGasPropertyAndEquipment PaymentsToAcquireOtherProductiveAssets PaymentsToExploreAndDevelopOilAndGasProperties PaymentsToAcquireOilAndGasProperty PaymentsToAcquireOilAndGasEquipment PaymentsForFlightEquipment PaymentsToAcquireWaterSystems
CashAndCashEquivalentsAtCarryingValue CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents Cash CashCashEquivalentsAndShortTermInvestments ShortTermInvestments MarketableSecuritiesCurrent AvailableForSaleSecuritiesDebtSecuritiesCurrent AssetsCurrent LiabilitiesCurrent
Revenues RevenueFromContractWithCustomerExcludingAssessedTax RevenueFromContractWithCustomerIncludingAssessedTax SalesRevenueNet SalesRevenueGoodsNet SalesRevenueServicesNet LongTermDebtAndCapitalLeaseObligations LongTermDebtAndCapitalLeaseObligationsCurrent DebtAndCapitalLeaseObligations DebtInstrumentCarryingAmount'''.split())
OWES=re.compile(r'^(?!.*(?:Issuance|Fair|Unamortized|Discount|Maximum|Capacity|Remaining|Face|Receivable|Securities|Maturit|Extinguish|Lease|Repayment|Proceeds|Interest|Collateral|OtherThan|Held)).*(?:Debt|Borrowings|NotesPayable|LoansPayable|LineOfCredit|LinesOfCredit|ConvertibleNotes|SeniorNotes|SeniorLongTermNotes|LongTermLoans|SecuredDebt|Bonds)')
lock=threading.Lock();nxt=[time.time()];stop=[0]
def get(u):
  for a in range(5):
    with lock: t=max(nxt[0],time.time());nxt[0]=t+1/9
    time.sleep(max(0,t-time.time()))
    try:
      r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'research-script','Accept-Encoding':'gzip'}),timeout=60)
      b=r.read(); return gzip.decompress(b) if r.headers.get('Content-Encoding')=='gzip' else b
    except urllib.error.HTTPError as e:
      if e.code==404:return None
      if e.code in(403,429):
        stop[0]+=1; time.sleep(30)
        if stop[0]>20: print('refused',flush=True); os._exit(3)
    except Exception: time.sleep(2)
  return b''
mx={}
for y in range(2010,2025):
  for q in(1,2,3,4):
    f=f'{B}fr/{y}Q{q}.json'
    if not os.path.exists(f):
      b=get(f'https://data.sec.gov/api/xbrl/frames/us-gaap/Assets/USD/CY{y}Q{q}I.json')
      if not b: continue
      open(f,'wb').write(b)
    for x in json.load(open(f))['data']: mx[x['cik']]=max(mx.get(x['cik'],0),x['val'])
rv={}   # revenue of $10M or more in at least one year
for y in range(2010,2025):
  for t in('Revenues','SalesRevenueNet','SalesRevenueGoodsNet','SalesRevenueServicesNet','RevenueFromContractWithCustomerExcludingAssessedTax','RevenueFromContractWithCustomerIncludingAssessedTax'):
    f=f'{B}fr/{t}{y}.json'
    if not os.path.exists(f):
      b=get(f'https://data.sec.gov/api/xbrl/frames/us-gaap/{t}/USD/CY{y}.json')
      if b==b'': continue
      open(f,'wb').write(b or b'{"data":[]}')
    for x in json.load(open(f))['data']: rv[x['cik']]=max(rv.get(x['cik'],0),x['val'])
ciks=sorted(c for c,v in mx.items() if v>=2e7 and rv.get(c,0)>=1e7); print('companies',len(ciks),flush=True)
q=queue.Queue();n=[0]
def rows(r): return [[a,b,i] for a,b,i in zip(r['form'],r['filingDate'],r['items']) if a.startswith(('10-K','20-F','40-F','15-','25')) or(a.startswith('8-K') and '1.03' in(i or ''))]
def one(c):
  s=f'{B}sub/{c}.json'; o=f'{B}facts/{c}.json.gz'
  if not os.path.exists(s):
    b=get(f'https://data.sec.gov/submissions/CIK{c:010d}.json')
    if not b: return
    j=json.loads(b); f=rows(j['filings']['recent']); sic=j.get('sic') or ''
    if sic[:1]!='6':
      for p in j['filings'].get('files',[]):   # older filings are in extra files
        if p['filingTo']<'2011': continue
        b=get('https://data.sec.gov/submissions/'+p['name'])
        if b==b'': return
        if b: f+=rows(json.loads(b))
    json.dump({'n':j['name'],'sic':sic,'f':f},open(s,'w'))
  if json.load(open(s))['sic'][:1]=='6' or os.path.exists(o): return
  b=get(f'https://data.sec.gov/api/xbrl/companyfacts/CIK{c:010d}.json')
  if b==b'': return
  F=(json.loads(b) if b else {}).get('facts',{}).get('us-gaap',{});out={}
  for k,v in F.items():
    if k not in TAGS and not OWES.search(k): continue
    rr=[{'end':x['end'],'val':x['val'],'filed':x['filed'],'form':x['form'],'accn':x['accn'],**({'start':x['start']} if 'start' in x else {})} for x in v['units'].get('USD',[]) if x['form'].startswith('10-K')]
    if rr: out[k]=rr
  with gzip.open(o+'.t','wt',compresslevel=4) as g: json.dump(out,g,separators=(',',':'))
  os.replace(o+'.t',o)
def work():
  while 1:
    try:c=q.get_nowait()
    except queue.Empty:return
    try: one(c)
    except Exception as e: print(c,repr(e)[:90],flush=True)
    n[0]+=1
    if n[0]%500==0: print(n[0],time.strftime('%H:%M:%S'),flush=True)
for c in ciks:q.put(c)
T=[threading.Thread(target=work) for _ in range(14)]
[t.start() for t in T];[t.join() for t in T]
print('done',len(os.listdir(B+'sub')),len(os.listdir(B+'facts')))
