# zzz1473 — Multibagger test, step 2: SEC filings list and accounts of every company that ever stated a market value of $20M or more.
# Run: for i in 0 1 2 3; do python3 -I fetch.py <folder> $i 4 & done; wait   (can be stopped and started again)
import urllib.request,json,gzip,time,os,threading,sys,queue
B=sys.argv[1].rstrip('/')+'/'; os.makedirs(B+'sub',exist_ok=True); os.makedirs(B+'facts',exist_ok=True)
mx={}
for f in sorted(os.listdir(B+'fr')):
  for x in json.load(open(B+'fr/'+f))['data']: mx.setdefault(x['cik'],[]).append(x['val'])
ciks=sorted(c for c,v in mx.items() if max(v)>=2e7)
TAGS=set('''OperatingLeaseLiability OperatingLeaseLiabilityNoncurrent OperatingLeaseLiabilityCurrent FinanceLeaseLiability CashAndDueFromBanks Cash IncomeLossFromContinuingOperationsPerDilutedShare CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization InterestExpenseNonoperating AvailableForSaleSecuritiesDebtSecuritiesCurrent Revenues RevenueFromContractWithCustomerExcludingAssessedTax RevenueFromContractWithCustomerIncludingAssessedTax SalesRevenueNet SalesRevenueGoodsNet SalesRevenueServicesNet RevenuesNetOfInterestExpense CostOfRevenue CostOfGoodsAndServicesSold CostOfGoodsSold CostOfServices GrossProfit OperatingIncomeLoss NetIncomeLoss ProfitLoss NetIncomeLossAvailableToCommonStockholdersBasic EarningsPerShareDiluted EarningsPerShareBasic EarningsPerShareBasicAndDiluted WeightedAverageNumberOfDilutedSharesOutstanding WeightedAverageNumberOfSharesOutstandingBasic WeightedAverageNumberOfShareOutstandingBasicAndDiluted NetCashProvidedByUsedInOperatingActivities NetCashProvidedByUsedInOperatingActivitiesContinuingOperations PaymentsToAcquirePropertyPlantAndEquipment PaymentsToAcquireProductiveAssets Assets AssetsCurrent Liabilities LiabilitiesCurrent StockholdersEquity StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest CashAndCashEquivalentsAtCarryingValue CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents ShortTermInvestments MarketableSecuritiesCurrent AvailableForSaleSecuritiesCurrent CashCashEquivalentsAndShortTermInvestments LongTermDebt LongTermDebtNoncurrent LongTermDebtCurrent DebtCurrent ShortTermBorrowings LongTermDebtAndCapitalLeaseObligations LongTermDebtAndCapitalLeaseObligationsCurrent ConvertibleNotesPayable ConvertibleNotesPayableNoncurrent SeniorNotes LineOfCredit NotesPayable InterestExpense InterestExpenseDebt InterestPaid InterestPaidNet IncomeTaxExpenseBenefit IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments DepreciationDepletionAndAmortization DepreciationAmortizationAndAccretionNet DepreciationAndAmortization Depreciation AmortizationOfIntangibleAssets ResearchAndDevelopmentExpense PaymentsForRepurchaseOfCommonStock RetainedEarningsAccumulatedDeficit StockholdersEquityNoteStockSplitConversionRatio1 CommonStockSharesOutstanding PaymentsOfDividends PaymentsOfDividendsCommonStock'''.split())
lock=threading.Lock();nxt=[time.time()];stop=[0]
def get(u):
  for a in range(4):
    with lock:
      t=max(nxt[0],time.time());nxt[0]=t+int(sys.argv[3])/8.5
    time.sleep(max(0,t-time.time()))
    try:
      r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'research-script','Accept-Encoding':'gzip'}),timeout=60)
      b=r.read(); return gzip.decompress(b) if r.headers.get('Content-Encoding')=='gzip' else b
    except urllib.error.HTTPError as e:
      if e.code==404:return None
      if e.code in(403,429): stop[0]+=1; time.sleep(30)
      if stop[0]>12: os._exit(3)
    except Exception: time.sleep(2)
  return b''
q=queue.Queue()
def work():
  while 1:
    try:c=q.get_nowait()
    except queue.Empty:return
    s=f'{B}sub/{c}.json'
    if not os.path.exists(s):
      b=get(f'https://data.sec.gov/submissions/CIK{c:010d}.json')
      if not b: continue
      j=json.loads(b);r=j['filings']['recent']
      json.dump({'n':j['name'],'sic':j.get('sic'),'sd':j.get('sicDescription'),'t':j.get('tickers'),'x':j.get('exchanges'),'old':[p['filingTo'] for p in j['filings'].get('files',[])],
        'f':[[a,b1,i] for a,b1,i in zip(r['form'],r['filingDate'],r['items']) if a not in('4','3','5','4/A','3/A','144','CORRESP','UPLOAD','424B2','424B3','FWP')]},open(s,'w'))
    sic=json.load(open(s))['sic'] or ''
    if sic[:1]=='6': continue
    o=f'{B}facts/{c}.json'
    if os.path.exists(o):continue
    b=get(f'https://data.sec.gov/api/xbrl/companyfacts/CIK{c:010d}.json')
    if not b: continue
    F=json.loads(b).get('facts',{});out={}
    for ns in('dei','us-gaap'):
      for k,v in F.get(ns,{}).items():
        if ns=='us-gaap' and k not in TAGS:continue
        for u,rows in v['units'].items():
          rr=[[x.get('start'),x['end'],x['val'],x['accn'],x['form'],x['filed']] for x in rows if x['form'].startswith(('10-K','10-Q','10-KT','8-K','S-','20-F','40-F'))]
          if rr: out[k+'|'+u]=rr
    json.dump(out,open(o,'w'),separators=(',',':'))
P,N=int(sys.argv[2]),int(sys.argv[3])
for c in ciks[P::N]:q.put(c)
T=[threading.Thread(target=work) for _ in range(10)]
[t.start() for t in T];[t.join() for t in T]
print('done',len(os.listdir(B+'sub')),len(os.listdir(B+'facts')))
