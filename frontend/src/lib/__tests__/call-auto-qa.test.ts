import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoQuestions } from '../call-auto-qa';

const question = 'What level of capital spending have you budgeted for this year?';
const answer = 'We have budgeted INR700 crores, but timing depends on deliveries.';
const header = 'Example Bearings Limited\nQ2 & H1 FY27 Post Earnings Conference Call\nOctober 30, 2026 11:00 AM IST';

test('named analyst and executive, repeated headers and real PDF pages', () => {
  const raw = [
    'Exchange cover letter',
    header + '\nMANAGEMENT: MR. RAJ KUMAR – CHIEF FINANCIAL OFFICER\nModerator: The first question is from the line of Mira Shah. Please proceed.\nMira Shah: Thank you. What level of capital spending\nPage 1 of 3',
    header + '\nhave you budgeted for this year?\nPage 2 of 3',
    header + '\nRaj Kumar: ' + answer + '\nPage 3 of 3',
  ].join('\f');
  assert.deepEqual(autoQuestions(raw), [{ question, answer, page: 2, answerPage: 4, asker: 'Mira Shah', speaker: 'Raj Kumar' }]);
});

test('collapsed PDF text with roles has no invented names or page numbers', () => {
  const text = 'Page 7 of 19 Analyst: ' + question + ' Management: ' + answer;
  assert.deepEqual(autoQuestions(text), [{ question, answer }]);
  assert.deepEqual(autoQuestions('Q: ' + question + '\nA: ' + answer), [{ question, answer }]);
  assert.deepEqual(autoQuestions('Meera (Analyst): ' + question + '\nJohn Smith (CFO): ' + answer),
    [{ question, answer, asker: 'Meera', speaker: 'John Smith' }]);
});

test('never crosses a speaker, audio interruption, missing chunk or unverified label', () => {
  for (const gap of ['Operator: Please proceed.', 'Moderator: Thanks, we have another caller.', 'Analyst 2: Let me add some context.',
    'Unidentified Speaker: Thanks for your time.', '[…]', '[truncated]', '[inaudible]', '...']) {
    assert.deepEqual(autoQuestions('Analyst: ' + question + '\n' + gap + '\nCEO: ' + answer), [], gap);
  }
  assert.deepEqual(autoQuestions('Reader Name: ' + question + '\nOther Name: ' + answer), []);
  assert.deepEqual(autoQuestions('Operator: ' + question + '\nManagement: ' + answer), []);
  assert.deepEqual(autoQuestions('CFO: ' + question + '\nCEO: ' + answer), []);
  assert.deepEqual(autoQuestions('Analyst: ' + question + '\nAnalyst: ' + answer), []);
  assert.deepEqual(autoQuestions('Analyst: Can you hear me clearly?\nCEO: Yes, please go ahead with your question.'), []);
  assert.deepEqual(autoQuestions('Analyst: ' + question + '\nCEO: Can you repeat the question?'), []);
  assert.deepEqual(autoQuestions('Analyst: ' + question + '\nCEO: We have budgeted a total of...'), []);
  assert.deepEqual(autoQuestions('Analyst: ' + question + '\nCEO: John, if you can take that question, please.'), []);
});

test('a later good pair survives interruptions, a long reply ends at a sentence, and duplicate turns collapse', () => {
  const raw = 'Analyst: Am I audible?\nOperator: You are.\n' +
    ('Analyst: ' + question + '\nCEO: ' + answer + ' ' + 'Some further detail. '.repeat(60) + '\n').repeat(2);
  const items = autoQuestions(raw);
  assert.equal(items.length, 1);
  assert.equal(items[0].question, question);
  assert.ok(items[0].answer.startsWith(answer));
  assert.ok(items[0].answer.length <= 642);
  assert.ok(items[0].answer.endsWith('. …'));
});

test('standalone speaker labels and a corrected page boundary stay attributed', () => {
  const raw = 'Meera Rao – Analyst\n' + question + '\fJohn Lewis – CFO\n' + answer;
  assert.deepEqual(autoQuestions(raw), [{ question, answer, page: 1, answerPage: 2, asker: 'Meera Rao', speaker: 'John Lewis' }]);
  assert.deepEqual(autoQuestions('Analyst:\n' + question + '\nCEO:\f' + answer), [{ question, answer, page: 1, answerPage: 2 }]);
});

test('PDF footers inside questions and before answers do not masquerade as speakers', () => {
  const footer = '\nClassification: Public\nCorporate Office: Main Road, Mumbai\nCIN: L12345MH2020PLC123456\nClassification: Internal';
  const raw = 'Moderator: The first question is from the line of Mira Shah. Please proceed.\n' +
    'Mira Shah: What level of capital spending' + footer + '\fhave you budgeted for this year?\n' +
    'CEO:\n7\nPUBLIC COPY\f' + answer + '\n8\nPUBLIC COPY';
  assert.deepEqual(autoQuestions(raw), [{ question, answer, page: 1, answerPage: 3, asker: 'Mira Shah' }]);
});

test('a business head addressing another executive is not an investor question', () => {
  const raw = 'MANAGEMENT: MR. JOHN LEWIS – HEAD OF PHARMACEUTICAL BUSINESS\n' +
    'Moderator: Please proceed.\nJohn Lewis: Our customer engagement continues, okay?\nCEO: ' + answer;
  assert.deepEqual(autoQuestions(raw), []);
});

test('opening remarks and a polite go-ahead do not permanently reclassify the executive', () => {
  const raw = 'Moderator: Before we take questions, I now hand the conference over to Raj Kumar, Chief Financial Officer.\n' +
    'Raj Kumar: Thank you. Please go ahead.\nModerator Thank you. Next question is from the line of Mira Shah.\n' +
    'Mira Shah: ' + question + '\nRaj Kumar: ' + answer;
  assert.deepEqual(autoQuestions(raw), [{ question, answer, asker: 'Mira Shah', speaker: 'Raj Kumar' }]);
  assert.deepEqual(autoQuestions('Analyst: ' + question + '\nCEO: Please continue with your questions, and I will answer them together.'), []);
});

test('standalone executive roles and wrapped speaker columns preserve names and answer text', () => {
  const raw = 'Analyst: ' + question + '\nShri Raj Kumar, MD & CEO\n' + answer;
  assert.deepEqual(autoQuestions(raw), [{ question, answer, speaker: 'Shri Raj Kumar' }]);
  const columns = 'Management: Mr. Raj Kumar, Chief Financial Officer\nAnalyst: ' + question +
    '\nMr. Raj    We have budgeted INR700 crores,\nKumar      but timing depends on deliveries.';
  assert.deepEqual(autoQuestions(columns), [{ question, answer, speaker: 'Mr. Raj Kumar' }]);
});
