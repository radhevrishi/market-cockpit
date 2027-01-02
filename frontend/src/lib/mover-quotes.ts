export const moverFields='ticker,company,sector,price,change,changePercent,volume,marketCap,previousClose,indexGroup,staleEOD,quoteTime,priceSource';

export interface MoverStock {
  ticker:string; company:string; sector:string; cap:string;
  price:number; change:number; changePercent:number; volume:number;
  marketCap:number; previousClose:number;
}

// Check every displayed row including the tail. The previous prefix sample
// froze most of the list and missed volume-only and classification changes.
export function sameMovers(a:readonly MoverStock[],b:readonly MoverStock[]):boolean{
  return a.length===b.length&&a.every((x,i)=>{
    const y=b[i];
    return x.ticker===y.ticker&&x.company===y.company&&x.sector===y.sector&&x.cap===y.cap&&
      x.price===y.price&&x.change===y.change&&x.changePercent===y.changePercent&&x.volume===y.volume&&
      x.marketCap===y.marketCap&&x.previousClose===y.previousClose;
  });
}
