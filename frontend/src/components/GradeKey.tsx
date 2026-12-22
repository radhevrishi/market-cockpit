'use client';
// zzz1445 — one letter, several meanings: an "A" on Multibagger is a sound company, an "A" on Command Center is a good chart moment.
// This line says what the letter means on THIS page and, when opened, everywhere else.
const KEYS = [
  { id: 'multibagger', where: 'Multibagger', what: 'the company', text: 'Growth, returns on capital, debt, cash and price together. A+ from 90 points, A 80, B+ 68, B 55, C 42. Red flags can lower it. It says nothing about when to enter.' },
  { id: 'buy-score', where: 'Command Center (buy score)', what: 'the chart today', text: 'Strength against other stocks, trend, distance from an entry, base and volume. A from 75 points, B 60, C 45. In tests this helped in India and was not confirmed in the USA.' },
  { id: 'options', where: 'Options Ideas, Entry Desk chart column', what: 'one trade setup', text: 'A means past setups of this type paid in the same market conditions. A+ is an A with a fresh reason (strong result or heavy volume). Most single trades still lose.' },
  { id: 'volume', where: 'Volume (accumulation) grade', what: 'buying pressure', text: 'More and heavier up days than down days over the last weeks. A and B need every volume check to pass. It ignores the business.' },
  { id: 'turnaround', where: 'Turnarounds', what: 'the repair', text: 'How far a weak company has improved. A means a clear repair, not a strong company.' },
] as const;

export function GradeKey({ page }: { page: (typeof KEYS)[number]['id'] }) {
  const own = KEYS.find((k) => k.id === page)!;
  return (
    <details style={{ fontSize: 13.5, lineHeight: 1.5, margin: '6px 0', color: 'var(--mc-text-2)' }}>
      <summary style={{ cursor: 'pointer' }}><b style={{ color: 'var(--mc-text-1)' }}>What does the grade letter mean?</b> Here it rates {own.what}. Other tabs use the same letters for other things.</summary>
      <ul style={{ margin: '8px 0 4px', paddingLeft: 18 }}>
        {KEYS.map((k) => <li key={k.id} style={{ marginBottom: 6 }}><b style={{ color: 'var(--mc-text-1)' }}>{k.where}: {k.what}.</b> {k.text}</li>)}
      </ul>
    </details>
  );
}
