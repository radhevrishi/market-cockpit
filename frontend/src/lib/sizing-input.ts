export function sizingErrors(capital: number, cap: number, count: number) {
  const messages: string[] = [];
  if (!Number.isFinite(capital) || capital < 0.01) messages.push('Enter positive capital to build a plan.');
  if (!Number.isFinite(cap) || cap < 1 || cap > 100) messages.push('Maximum single position must be 1–100%.');
  if (!Number.isInteger(count) || count < 1 || count > 100) messages.push('Choose a whole number of names from 1 to 100.');
  return messages;
}
