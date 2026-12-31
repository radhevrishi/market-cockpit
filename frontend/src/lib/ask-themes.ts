import {
  themesForRegion,
  drillSymbolsFor,
  subThemesFor,
} from './theme-universe';
import { THEMES } from './live-theme-baskets';
import { getThemesByRegion } from './critical-themes';
import { normalizeAnswer } from './ask-report';
export type Basket = { id: string; name: string; members: string[] };
type Market = 'US' | 'IN';
const bare = (s: string) => s.toUpperCase().replace(/\.(NS|BO)$/, '');
export function rotationBaskets(m: Market): Basket[] {
  return themesForRegion(m === 'IN' ? 'india' : 'us').flatMap((t) => {
    const id = 'rotation:' + t.id;
    return [
      { id, name: t.name, members: drillSymbolsFor(t).map(bare) },
      ...(subThemesFor(t.id) || []).map((sub) => ({
        id: id + ':' + sub.name,
        name: t.name + ' › ' + sub.name,
        members: sub.members.map(bare),
      })),
    ];
  });
}
export function rotationSymbols(m: Market, ids: string[]) {
  const selected = new Set(ids.map((id) => 'rotation:' + id));
  return [
    ...new Set(
      rotationBaskets(m)
        .filter((t) => selected.has(t.id))
        .flatMap((t) => t.members),
    ),
  ];
}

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
    ...rotationBaskets(m),
    ...live,
    ...structural,
    ...custom.filter((x) => x.id.startsWith('custom:')),
  ];
}
const rules: [RegExp, string, string?][] = [
  [/\bnuclear\b|\bsmrs?\b|uranium/i, 'us-nuclear'],
  [/semiconduc|chip manufacturing/i, 'us-semis'],
  [/defen[cs]e|aerospace/i, 'us-defense', 'in-defence'],
  [/data[ -]?cent|AI infra/i, 'us-datacenter', 'in-datacenter'],
  [
    /electricity shortage|power grid|transformers?|grid equipment/i,
    '',
    'in-power',
  ],
  [/water treatment|desalination/i, 'us-water'],
  [/specialty chemicals/i, '', 'in-chemicals'],
  [/pharma generics|pharma theme/i, '', 'in-pharma'],
  [/cybersecurity/i, 'us-cyber'],
  [/rare earth|critical minerals/i, 'us-critminerals'],
  [/space economy|space tech/i, 'us-space'],
  [/railway|rail electrif|rolling stock/i, '', 'in-railways'],
];
const words = (s: string) =>
  ' ' +
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim() +
  ' ';
export function themeFor(
  q: string,
  m: Market,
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
  const query = words(
    q.replace(/\b(cash(?: flow)?|next|revenue|lead)[ -]generation\b/gi, ''),
  );
  const rotation = choices.filter((t) => t.id.startsWith('rotation:'));
  const match = rotation
    .map((t) => ({ t, label: t.name.split(' › ').pop()! }))
    .filter(({ label }) => label.length > 2 && query.includes(words(label)))
    .sort((a, b) => b.label.length - a.label.length)[0];
  const rule = rules.find(([re]) => re.test(q));
  if (!rule) return match?.t ?? null;
  const id = 'rotation:' + (m === 'IN' ? rule[2] : rule[1]);
  // A narrower match must belong to the requested parent theme.
  if (match?.t.id.startsWith(id + ':')) return match.t;
  return (
    rotation.find((t) => t.id === id) ?? {
      id: 'rotation:missing',
      name: 'Requested topic',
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
