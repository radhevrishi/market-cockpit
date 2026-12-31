import { THEMES } from './live-theme-baskets';
import { getThemesByRegion } from './critical-themes';
import { normalizeAnswer } from './ask-report';
export type Basket = { id: string; name: string; members: string[] };
export function baskets(m: 'US' | 'IN', custom: Basket[] = []): Basket[] {
  const live = THEMES.map((t) => ({
    id: t.id,
    name: t.label,
    members: t.tickers
      .filter(
        (x) => ['NASDAQ', 'NYSE', 'AMEX'].includes(x.exchange) === (m === 'US'),
      )
      .map((x) => x.ticker),
  }));
  const structural = getThemesByRegion(m).map((t) => ({
    id: t.id,
    name: t.name,
    members: t.leaders.map((x) => x.ticker),
  }));
  return [
    ...live,
    ...structural,
    ...custom.filter((x) => x.id.startsWith('custom:')),
  ];
}
const rules: [RegExp, string, string?][] = [
  [/\bnuclear\b|\bsmrs?\b/i, 'NUCLEAR'],
  [/uranium|nuclear fuel/i, 'us-uranium-nuclear-fuel'],
  [/semiconduc|chip manufacturing/i, 'SEMICONDUCTORS'],
  [/defen[cs]e|aerospace/i, 'DEFENSE', 'in-defence-indigenization'],
  [/data[ -]?cent|AI infra/i, 'AI_INFRA', 'in-data-center-build'],
  [
    /electricity shortage|power grid|transformers?|grid equipment/i,
    'GRID_TECH',
    'in-power-grid-tnd',
  ],
  [/water treatment|desalination/i, 'water-treatment'],
  [/specialty chemicals/i, 'in-china-plus-one-chemicals'],
  [/pharma generics|pharma theme/i, 'in-pharma-us-generics'],
  [/cybersecurity/i, 'us-cyber-defense'],
  [/rare earth|critical minerals/i, 'us-critical-minerals'],
  [/space economy|space tech/i, 'SPACE'],
  [/railway|rail electrif|rolling stock/i, 'in-rail-modernization'],
];
export function themeFor(
  q: string,
  m: 'IN' | 'US',
  choice = 'auto',
  custom: Basket[] = [],
) {
  if (choice === 'discover') return null;
  const choices = baskets(m, custom);
  if (choice !== 'auto')
    return (
      choices.find((t) => t.id === choice) ?? {
        id: choice,
        name: 'Selected theme',
        members: [],
      }
    );
  const match = choices
    .filter(
      (t) =>
        t.name.length > 3 && q.toLowerCase().includes(t.name.toLowerCase()),
    )
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (match) return match;
  const rule = rules.find(([re]) => re.test(q));
  if (!rule) return null;
  const id = m === 'IN' && rule[2] ? rule[2] : rule[1];
  return (
    choices.find((t) => t.id === id) ?? {
      id,
      name: 'Requested theme',
      members: [],
    }
  );
}
// Fail closed if a numbered recommendation escapes the candidate list.
export function validPicks(answer: string, allowed: Set<string>) {
  for (const [, token] of normalizeAnswer(answer).matchAll(
    /\[([A-Z0-9.&_-]+)\](?!\()/g,
  )) {
    if (!/^D\d+$|^\d+$/.test(token) && !allowed.has(token)) return false;
  }
  return true;
}
