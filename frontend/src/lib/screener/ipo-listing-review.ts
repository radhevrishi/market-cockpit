import prior from './ipo-nse-prior.json';

// Date on the current equity list, current ISIN, earlier observed exchange
// trade, and (only when corroborated) first day of the continuous vendor series.
// A sampled earlier print disproves an anchor but cannot by itself replace one.
const history: Record<string,string[]> = prior;
export function verifiedListing(t:string, listed:string, isin?:string) {
  const record=history[t];
  return record && record[0]===listed && record[1]===isin && record[3] || listed;
}

export function earlierTrading(t:string, listed?:string, vendorDay?:number|null) {
  if(!listed) return false;
  const record=history[t];
  if(record && record[0]===listed && record[2]<listed) return true;
  if(!vendorDay || vendorDay<=0 || vendorDay>=Date.parse(listed)/86400000) return false;
  // TEXMACOLTD and TEXRAIL both traded on the latter's first day. Its
  // predecessor's series is not earlier trading in this security.
  if(t==='TEXRAIL' && listed==='2011-03-03' && vendorDay===Date.parse('2004-09-09')/86400000) return false;
  return true;
}
