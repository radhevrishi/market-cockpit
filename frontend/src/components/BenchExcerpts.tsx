'use client';
import { useQuery } from '@tanstack/react-query';

// Mounted only inside an expanded US earnings card.
export function BenchExcerpts({ reference }: { reference: string }) {
  const query = useQuery<string[]>({
    queryKey: ['filing-excerpts', reference],
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/v1/bench-us?view=excerpts&ref=' + encodeURIComponent(reference), {
        cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      });
      if (!res.ok) throw new Error('Excerpt unavailable');
      const data = await res.json();
      if (data.ref !== reference || !Array.isArray(data.snippets) || !data.snippets.length ||
        !data.snippets.every((s: unknown) => typeof s === 'string')) throw new Error('Invalid excerpt');
      return data.snippets;
    },
    staleTime: Infinity, retry: false,
  });
  if (query.isError) return <p role="status">Filing excerpts unavailable. <button type="button"
    onClick={() => void query.refetch()}>Retry excerpts</button></p>;
  if (!query.data) return <p role="status">Loading filing excerpts…</p>;
  return <div style={{ overflowWrap: 'anywhere' }}>{query.data.map((s, i) =>
    <blockquote style={{ margin: '6px 0', borderLeft: '2px solid var(--mc-bg-4)', paddingLeft: 8, fontSize: 13 }} key={i}>“{s}”</blockquote>)}</div>;
}
