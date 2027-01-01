import { normalizeSpeakerLabels } from './call-auto-summary';

// Excerpts only. A speaker label, even an unknown one, ends the preceding
// turn. Never search ahead for a more convenient answer.
type Pair = {
  question: string; answer: string; page?: number; answerPage?: number;
  asker?: string; speaker?: string;
};
type Turn = {
  name: string; key: string; text: string; title: string; page: number;
};

const operator = /\b(?:operator|moderator|coordinator|facilitator|host|emcee|anchor)\b/i;
const analyst = /^(?:analyst|questioner|question|q|investor|participant|unidentified analyst|unidentified participant)(?: \d+)?$/i;
const executive = /^(?:management|company|answer|a|ceo|cfo|coo|md|chairman|managing director|company management)$/i;
const title = /\b(?:cfo|ceo|coo|cmd|md|chairman|managing director|chief (?:financial|executive|operating) officer|founder|executive director|president|head of)\b/i;
const metadata = /^(?:classification|CIN|registered office|corporate office|website|email|telephone|scrip code|subject|symbol)$/i;
const introducing = /\b(?:(?:next |first |following )questions? (?:is |comes? |will be )?from|next in line|please (?:proceed|go ahead)|kindly unmute|question queue|press (?:star|\*)|over to (?:the )?management|hand (?:the )?(?:conference|call) over)\b/i;
const audio = /\b(?:audible|hear (?:me|us|you)|voice (?:is|was)|speak (?:up|louder)|repeat (?:that|the question|your question)|on mute|unmute|line (?:is |was )?(?:not )?clear)\b/i;
const handoff = /\b(?:you (?:can |want to |like to )?(?:take|answer|address|respond to)|(?:please|will|can|to) (?:take|answer|address) (?:this|it|that|the question)|request .{1,40} to (?:answer|respond)|let me hand|over to you|back (?:in|to) (?:the )?queue|please come back|come back in (?:the )?queue)\b/i;
const procedural = /\b(?:please (?:go on|continue with)|I (?:will|can) (?:give you the answers|answer them together)|I am noting it|join (?:back )?(?:in )?the queue|should be able to answer)\b/i;
const gap = /\[(?:…|\.{3}|truncated|missing[^\]]{0,35}|inaudible|omitted|unintelligible)\]|(?:^|\n)\s*(?:…|\.{3})\s*(?:\n|$)/i;
const keyOf = (s: string) => s.toLowerCase().replace(/^(?:mr|mrs|ms|dr|shri)\.?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

// Remove running heads only at page margins. Preserve the separators, since
// printed numbers often omit an exchange cover sheet or restart mid-file.
function withoutMargins(text: string): string {
  const pages = text.replace(/\r\n?/g, '\n').replace(/[\t \u00a0]+/g, ' ')
    .replace(/^[\uF02D• ]+/gm, '').split('\f')
    .map(page => page.trim().split(/\n+/).map(s => s.trim()).filter(Boolean));
  const counts = new Map<string, number>();
  for (const lines of pages) {
    for (const line of new Set([...lines.slice(0, 4), ...lines.slice(-3)])) {
      if (line.length >= 8 && line.length <= 110 && !/[?!]|:(?:\s|$)/.test(line)) counts.set(line, (counts.get(line) || 0) + 1);
    }
  }
  return pages.map(lines => lines.filter((line, i) => {
    if (/^(?:page )?\d+ *(?:[0o]f|\/) *\d+$/i.test(line)) return false;
    if (i >= 4 && i < lines.length - 3) return true;
    if (/^(?:page )?\d{1,3}$/i.test(line) && (i === 0 || i === lines.length - 1 ||
      i === lines.length - 2 && (counts.get(lines[i + 1]) || 0) >= 2)) return false;
    if (/^(?:[\w .&()'-]{2,75} (?:Limited|Ltd\.?)|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d{1,2},? 20\d\d(?: [\d: ]+(?:AM|PM) IST)?)$/i.test(line)) return false;
    if (/^[^:?!]{0,80}(?:earnings|results) (?:conference )?call(?: transcript)? \d{1,3}$/i.test(line)) return false;
    return (counts.get(line) || 0) < 2;
  }).join('\n')).join('\n\f\n');
}

export function speakerTurns(raw: string): Turn[] {
  // A surname can wrap below a name in a narrow left-hand speaker column.
  // Join only if the complete name occurs independently in the printed roster.
  const roster = ' ' + keyOf(raw.slice(0, 8000)) + ' ';
  raw = raw.replace(/(?:^|(?<=\f))((?:Mr|Mrs|Ms|Dr)\.? +[A-Z][a-z]+(?: [A-Z][a-z]+)?) {2,}([^\n\f]+)\n([A-Z][a-z]+)(?: {2,}|(?=\n))/gm,
    (original, name, speech, surname) => roster.includes(' ' + keyOf(name + ' ' + surname) + ' ')
      ? name + ' ' + surname + ': ' + speech + '\n' : original);
  // A standalone "Name, MD & CEO" is a label, unlike an introduction
  // inside the moderator's speech. Preserve the name and the physical page.
  raw = raw.replace(/^((?:(?:Mr|Mrs|Ms|Dr|Shri)\.? )?[A-Z][A-Za-z.'’-]+(?: [A-Z][A-Za-z.'’-]+){1,3}),[ \t]+((?:MD|CEO|CFO|CMD|COO|Managing Director|Chairman|Executive Director)(?: *(?:&|and) *(?:MD|CEO|CFO|Managing Director))?)[ \t]*$/gm, '$1 ($2):');
  const text = withoutMargins(normalizeSpeakerLabels(raw)
    .replace(/^(Moderator|Operator)[ \t]+(?=(?:Thank you|The next question|Next question)\b)/gm, '$1: '));
  // Colon labels survive both PDF layout text and the archive's collapsed
  // whitespace. Bracketed roles and timestamps belong to the label.
  const label = /(?:^|\s)((?:(?:Mr|Mrs|Ms|Dr|Shri)\.? )?[A-Z][A-Za-z.\u2019'-]{0,28}(?: [A-Z][A-Za-z.\u2019'-]{0,28}){0,4}(?: \d{1,2})?)(?: *(?:[–—-] |\()([^:\n\f)]{1,85})\)?)?(?: *\[\d{1,2}:\d\d(?::\d\d)?\])? *:[ \t]*/g;
  const out: Turn[] = [];
  let at = 0, page = 1;
  function finish(end: number) {
    const part = text.slice(at, end), turn = out[out.length - 1];
    if (turn) {
      turn.text = part.trim();
      turn.page += part.slice(0, part.length - part.trimStart().length).split('\f').length - 1;
    }
    page += part.split('\f').length - 1;
  }
  for (const m of text.matchAll(label)) {
    finish(m.index!);
    const name = m[1];
    out.push({ name, key: keyOf(name), title: m[2] || '', text: '', page });
    at = m.index! + m[0].length;
  }
  finish(text.length);
  return out;
}

function question(body: string): string {
  const clean = tidy(body).replace(/^- +/, '').replace(/^(?:(?:ok(?:ay)?|hi|hello|yes|thank you|thanks|good (?:morning|evening|afternoon)|congrat\w*)(?:[,. ](?![^.!?]{0,100}\?)[^.!?]{0,115})?[.!] +)+/i, '');
  if (gap.test(body) || clean.length < 18 || audio.test(clean) || introducing.test(clean)) return '';
  const end = clean.lastIndexOf('?');
  if (end < 0 && !/\b(?:(?:could|can|would) you (?:please )?(?:explain|share|help|give|clarify|comment)|wanted to (?:ask|understand)|my (?:first |second )?question is)\b/i.test(clean)) return '';
  const first = clean.indexOf('?');
  const q = first >= 90 && end > 350 ? clean.slice(0, first + 1) : end < 0 ? clean : clean.slice(0, end + 1);
  if (q.length < 18 || !/[a-z]{4}/i.test(q) || /\.{2,}\?|\b(?:and going forward|can you throw some light|what is that about)\?$/i.test(q) && q.length < 42) return '';
  if (q.length <= 380) return q;
  const start = q.length - 380;
  const boundary = q.slice(start).search(/[.!?] [A-Z]/);
  return boundary >= 0 && boundary < 305 ? q.slice(start + boundary + 2) : '';
}

function answer(body: string): string {
  const a = tidy(body).replace(/^- +/, '');
  if (gap.test(body) || /\.{2,}$|…$/.test(a) || handoff.test(a.slice(0, 170)) || procedural.test(a.slice(0, 170))) return '';
  if (a.length < 18 || (a.length < 35 && !/\d/.test(a)) || introducing.test(a) || audio.test(a)) return '';
  if (/\?|\b(?:my (?:first |second )?question|thanks for the opportunity|please go ahead|thank you for joining|operator instructions)\b/i.test(a.replace(/(?:\byou know|, (?:right|okay))\?/gi, ''))) return '';
  if (/^(?:thank you|thanks|yes|okay|all right|no|sure|sir|very much|[.,! ])+$/i.test(a)) return '';
  if (a.length <= 640 && /[.!][”"]?$/.test(a)) return a;
  // No half-sentences or clipped monetary amounts, including at the end of
  // a truncated document. Avoid periods in titles and currency abbreviations.
  const cut = [...a.slice(0, 641).matchAll(/(?<!\b(?:Mr|Ms|Dr|Rs|Mrs|Cr|Nos|Ltd))\.(?=\s)/gi)].pop()?.index;
  return cut && cut >= 55 ? a.slice(0, cut + 1) + ' …' : '';
}

function excerptPage(turn: Turn, excerpt: string): number {
  const offset = tidy(turn.text).indexOf(excerpt);
  if (offset <= 0) return turn.page;
  let left = offset, page = turn.page;
  for (const part of turn.text.split('\f')) {
    left -= tidy(part).length + 1;
    if (left < 0) break;
    page++;
  }
  return page;
}

export function autoQuestions(text: string): Pair[] {
  if (typeof text !== 'string' || !text || /\[(?:…|\.{3}|truncated|omitted)\]/i.test(text)) return [];
  const all = speakerTurns(text.slice(0, 500_000));
  const paged = text.includes('\f');
  const head = ' ' + keyOf(text.slice(0, 12000)) + ' ';
  const hosts = new Set<string>(), analysts = new Set<string>(), management = new Set<string>();
  const replies = new Map<string, number>();
  const questions = new Set<string>();
  for (let i = 0; i < all.length; i++) {
    const t = all[i], prev = all[i - 1];
    // Executives also say "please go ahead" and repeat parts of a question.
    // Exclude that individual turn, but only infer a host from queue instructions.
    if (operator.test(t.name) || operator.test(t.title) || /\b(?:question queue|press (?:star|\*)|you may unmute yourself|we have unmuted your mic|(?:first|next) question (?:is |comes )?from (?:the line of|Mr\.|Ms\.) )/i.test(tidy(t.text).slice(0, 600))) hosts.add(t.key);
    if (analyst.test(t.name) || /\b(?:analyst|participant|investor(?! relations))\b/i.test(t.title)) analysts.add(t.key);
    if (t.text.includes('?')) questions.add(t.key);
    if (executive.test(t.name) || executive.test(t.title) || title.test(t.title)) management.add(t.key);
    // The opening moderator script mentions "questions" and the executive's
    // name too. Require the name immediately after the caller introduction.
    if (prev && hosts.has(prev.key)) {
      const caller = keyOf(prev.text).match(/\b(?:questions? (?:(?:is|comes|will be) )?from (?:the line of )?|next in line (?:is )?)(?:(?:mr|mrs|ms|dr|shri) )?(.+)/);
      if (caller && (caller[1] + ' ').startsWith(t.key + ' ')) analysts.add(t.key);
    }
    if (t.name.includes(' ') && !management.has(t.key)) {
      const pos = head.indexOf(' ' + t.key + ' ');
      if (pos >= 0 && title.test(head.slice(pos + t.key.length + 2, pos + t.key.length + 48))) management.add(t.key);
    }
    // A named management speaker may be absent from the printed roster.
    // Require multiple independent responses before relying on that pattern.
    if (prev && prev.text.includes('?') && !hosts.has(prev.key) && !t.text.includes('?') && t.text.length >= 35) {
      replies.set(t.key, (replies.get(t.key) || 0) + 1);
    }
  }

  const out: Pair[] = [], seen = new Set<string>();
  for (let i = 1; i < all.length; i++) {
    const q = all[i - 1], a = all[i];
    if (metadata.test(q.name) || metadata.test(a.name) || hosts.has(q.key) || hosts.has(a.key) || q.key === a.key || management.has(q.key) || analysts.has(a.key)) continue;
    if (!management.has(a.key) && /^[A-Z]{2,5}$/.test(a.name)) continue;
    if (!management.has(a.key) && ((replies.get(a.key) || 0) < 2 || (!analysts.has(q.key) && !hosts.size))) continue;
    if (questions.has(a.key) && !management.has(a.key) && (replies.get(a.key) || 0) < 4) continue;
    const direct = management.has(a.key) && (replies.get(a.key) || 0) >= 2 &&
      /\b(?:my (?:first |second )?question|can (?:we|you)|could you|do you|does your|what (?:is|would|are)|how (?:much|will|do)|are (?:you|we))\b/i.test(q.text);
    if ((replies.get(q.key) || 0) >= 2 || (!analysts.has(q.key) && (!q.text.includes('?') || (!hosts.size && !direct)))) continue;
    const ask = question(q.text), reply = answer(a.text);
    if (!ask || !reply || seen.has(ask)) continue;
    seen.add(ask);
    out.push({ question: ask, answer: reply,
      ...(paged ? { page: excerptPage(q, ask), answerPage: a.page } : {}),
      ...(!analyst.test(q.name) ? { asker: q.name } : {}),
      ...(!executive.test(a.name) ? { speaker: a.name } : {}),
    });
  }
  return out;
}
