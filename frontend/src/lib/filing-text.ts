// zzz1386 — one cleaner for an exchange filing line shown on Home. NSE / BSE lines carry letter boilerplate before the real text:
// "Acme Limited has informed the Exchange about …", "As filed: “… Dear Sir/Madam, Pursuant to Regulation 30 of the SEBI (Listing
// Obligations and Disclosure Requirements) Regulations, 2015, we hereby inform you that …". Strip it so the line starts with what
// happened. Pure; never adds words, only removes the boilerplate.
import { stripFilingBoilerplate } from './transformational/core';

export function cleanFilingLine(t0: string | null | undefined): string {
  let t = String(t0 || '').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  t = t.replace(/^As filed:\s*/i, '').replace(/^[“"]\s*/, '');
  t = stripFilingBoilerplate(t);
  // "<Company> has informed the Exchange (about | regarding | that) …"
  t = t.replace(/^.{2,120}?\bha(?:s|ve) informed the Exchanges?\s+(?:about|regarding|that|of|on)?\s*(?:the\s+)?/i, '');
  t = t.replace(/^.{2,120}?\bha(?:s|ve) submitted to the Exchanges?\s+(?:a\s+)?(?:copy of\s+)?/i, '');
  // "a press release dated December 09, 2026, titled \"HFCL Board Approves …\"" → the title itself
  t = t.replace(/^(?:a\s+)?(?:press release|media release|intimation|disclosure|update)(?:\s+dated\s+[^,]{3,40},?\s*\d{0,4})?,?\s*(?:titled|captioned|regarding|on|about)?\s*[“"]?\s*/i, (m) => (/titled|captioned|dated/i.test(m) ? '' : m));
  // letter opening
  t = t.replace(/\bDear Sir(?:s)?\s*\/?\s*(?:Madam)?,?\s*/gi, '').replace(/\bRespected Sir(?:s)?,?\s*/gi, '');
  t = t.replace(/\b(?:Pursuant to|In terms of|Further to)\s+(?:Regulation|Reg\.?)\s*\d+[^,.;]{0,160}?(?:Regulations?,?\s*(?:20\d\d)?|LODR\)?)\s*(?:\([^)]{0,60}\))?,?\s*/i, '');
  t = t.replace(/^(?:we\s+)?(?:would like to|wish to|hereby|are pleased to|write to)?\s*(?:hereby\s+)?(?:inform|intimate|submit|state)\s+(?:you\s+)?(?:that\s+)?/i, '');
  t = t.replace(/^(?:this is to inform (?:you )?that)\s*/i, '');
  // the same phrase left in the middle once a subject line is in front of it ("Clearance for Capacity Expansion we hereby inform you that …")
  t = t.replace(/\s+(?:we\s+)?(?:would like to |wish to )?(?:hereby\s+)?(?:inform|intimate)\s+(?:you\s+)?that\s+/i, ' — ');
  t = t.replace(/^[,;:—–-]+\s*/, '').replace(/[“”"]+\.?$/, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}
