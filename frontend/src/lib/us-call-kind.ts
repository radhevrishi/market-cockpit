import type {Voice} from './call-evidence';

type Kind='TRANSCRIPT'|'PRESENTATION'|'RESULTS_RELEASE'|'OTHER_COMPANY_DOC';
type Input={url:string; title?:string; text?:string};
type Exhibit={ticker:string; day:string; url:string; textSha256:string; kind:Kind; voice?:Voice};

// The collector treats any exhibit mentioning "conference call" as a possible
// transcript. A deck or invitation can use those words in its title. Retain
// the document under its actual kind without giving it speaker evidence.
export function usCallKind({url,title='',text=''}:Input):Kind {
 const prior=exhibits.get(url);
 if(prior)return prior.kind;
 const head=(title+' '+text.slice(0,1200)).replace(/\s+/g,' ');
 const file=(url.split(/[?#]/,1)[0].split('/').pop()||'').replace(/[-_]/g,'');
 // Some companies title a full dialogue "Conference Call Script". A real
 // handoff to a named questioner takes precedence over that title.
 const body=text.slice(0,180000);
 if(/\b(?:first|next) question (?:for today )?(?:(?:comes?|is|will come|is coming) )?from (?:the line of )?(?:[A-Z][\w'.-]+ ){1,3}(?:with|of|from|at)\b/i.test(body)||
    /(?:^|\n)(?:Q|Analyst)\s*:\s*[^\n]{4,450}\?/i.test(body))return 'TRANSCRIPT';
 if(/\b(?:informational slides|investor presentation|earnings (?:call )?(?:slides|presentation)|conference call (?:slides|presentation)|slide deck|results presentation)\b/i.test(head)||
    /(?:conferencecallprese\w*|earningsslides|investorpresentation|slidedeck)\.(?:html?|pdf|txt)$/i.test(file))return 'PRESENTATION';
 if(/\b(?:conference call script|earnings (?:call )?script|prepared remarks (?:of|for|by))\b/i.test(head)||
    /(?:callscript|preparedremarks)\.(?:html?|pdf|txt)$/i.test(file)||
    /\bprepared remarks\b/i.test(head)&&/\b(?:open (?:the )?(?:lines?|call) for questions|proceed with the Q&A session|taking your questions)\b/i.test(body.slice(-400)))return 'OTHER_COMPANY_DOC';
 if(/\b(?:transcript of|call transcript|earnings transcript)\b/i.test(head))return 'TRANSCRIPT';
 if(/\b(?:for immediate release|press release|news release|(?:announces|reports) (?:its )?(?:first|second|third|fourth|full.year|Q[1-4])[^.!?]{0,80}results)\b/i.test(head)||
    /(?:pressrelease|earningsrelease)\.(?:html?|pdf|txt)$/i.test(file))return 'RESULTS_RELEASE';
 return 'TRANSCRIPT';
}

// Prior SEC filings where the stored text was shortened or expired. Exact
// accession, issuer and filing day only. A new exhibit must be read afresh.
// Digests refer to htmlToText from edgar-guidance-backfill.mjs, UTF-8. Only
// compact readVoice outputs are retained, never the underlying transcripts.
export function secVoice(ticker:string,day:string,url:string):Voice|undefined {
 const item=exhibits.get(url);
 return item?.kind==='TRANSCRIPT'&&item.ticker===ticker&&item.day===day?item.voice:undefined;
}

const filings:Exhibit[]=[
  {
    "ticker": "BRC",
    "day": "2026-12-08",
    "url": "https://www.sec.gov/Archives/edgar/data/746598/000074659826000060/f27q1conferencecallprese.htm",
    "textSha256": "5802271f643aa559516c9ac47ff21bf1fb292b83e6241b72c69fdb43a08829eb",
    "kind": "PRESENTATION"
  },
  {
    "ticker": "WYY",
    "day": "2026-11-16",
    "url": "https://www.sec.gov/Archives/edgar/data/1034760/000165495426009819/wyy_ex991.htm",
    "textSha256": "7c5309da6a26a52678862f299ddacb196aa725e5bbbfc04ea99837c14c802b94",
    "kind": "TRANSCRIPT",
    "voice": {
      "milestone": "The ATV contract remains on target for launch in Q4.",
      "management": {
        "facts": 16,
        "confidence": 1,
        "risks": 5,
        "quote": "Total revenue for the quarter increased 27% to $45.1 million from $35.5 million in the same period last year."
      },
      "analysts": {
        "praise": 1,
        "concern": 0,
        "quote": "Great quarter, great update."
      }
    }
  },
  {
    "ticker": "INUV",
    "day": "2026-11-13",
    "url": "https://www.sec.gov/Archives/edgar/data/829323/000165495426009773/inuvo_ex992.htm",
    "textSha256": "d3bb1996b6df8fb0c0fc55b9af06b1f0b6c11c237cf4ec08d7c2c4127f11421e",
    "kind": "OTHER_COMPANY_DOC"
  },
  {
    "ticker": "OPRX",
    "day": "2026-11-13",
    "url": "https://www.sec.gov/Archives/edgar/data/1448431/000144843126000022/ex992transcript.htm",
    "textSha256": "44d3545411b7559f430bd441a8e8ef58fbe8b41b4ab9ce2d0a9cf9b2eea24a4a",
    "kind": "TRANSCRIPT",
    "voice": {
      "management": {
        "facts": 9,
        "confidence": 2,
        "risks": 2,
        "quote": "Third quarter revenue was $21.6 million, a decrease of 17% from the $26.1 million recognized during the same period in 2025."
      }
    }
  },
  {
    "ticker": "MRDN",
    "day": "2026-11-12",
    "url": "https://www.sec.gov/Archives/edgar/data/1437925/000147793226006829/meridian_ex991.htm",
    "textSha256": "11fdf40c2af9d3381ead61c69c40df0ade4a92a90c8fc23fddd2d5c3f3b26421",
    "kind": "TRANSCRIPT",
    "voice": {
      "management": {
        "facts": 18,
        "confidence": 1,
        "risks": 0,
        "quote": "Revenue was $46 million, down 3% from a year ago."
      }
    }
  },
  {
    "ticker": "PXLW",
    "day": "2026-11-12",
    "url": "https://www.sec.gov/Archives/edgar/data/1040161/000104016126000046/q32026conferencecallscript.htm",
    "textSha256": "f495f85338422ecca65267f0abef1769c1485ab1fefcba0640ff4fdbdd387b69",
    "kind": "OTHER_COMPANY_DOC"
  },
  {
    "ticker": "PEBO",
    "day": "2026-10-26",
    "url": "https://www.sec.gov/Archives/edgar/data/318300/000031830026000235/ex991q32026conferencecallt.htm",
    "textSha256": "40f98956e15500f9ad489cd710bc99f7ae5bf9b739a7f5b5a17ac0c2cbe03e22",
    "kind": "TRANSCRIPT",
    "voice": {
      "management": {
        "facts": 17,
        "confidence": 0,
        "risks": 1,
        "quote": "For the third quarter, we reported diluted earnings per share of $0.91."
      }
    }
  }
];
const exhibits=new Map(filings.map(x=>[x.url,x]));
