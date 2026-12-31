import type {StoredDoc} from './guidance-docs-store';
import type {GuidanceExtractResult} from './guidance-docs-types';
import {filingPdf} from './call-evidence';
import {symbolKey} from './transformation-rank';

export type ExpectedSource={ticker:string|null;docId:string;kind:string;filedAt:string;url:string};
export function matchesSource(market:'IN'|'US',expected:ExpectedSource,actual:StoredDoc|GuidanceExtractResult){
 if(!actual||!expected||!expected.ticker||!actual.ticker||actual.market!==market||actual.docId!==expected.docId||
    !Number.isFinite(Date.parse(expected.filedAt))||Date.parse(actual.filedAt)!==Date.parse(expected.filedAt)||
    symbolKey(actual.ticker)!==symbolKey(expected.ticker))return false;
 const [kind,url]='docKind' in actual?[actual.docKind,actual.docUrl]:[actual.kind,actual.url];
 return kind===expected.kind&&!!url&&/^https?:\/\//i.test(url)&&(filingPdf(url)||url)===(filingPdf(expected.url)||expected.url);
}
