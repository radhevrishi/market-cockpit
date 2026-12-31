import { randomUUID } from 'node:crypto';
import { getSiteSessionOwner } from '@/lib/site-session';
import { checkRateLimit } from '@/lib/rateLimit';
import { chartListStore, parseChartList } from '@/lib/command-center/chart-list';

export const dynamic = 'force-dynamic';
// Short-lived single-instance handoff. A restart or another replica must fail closed.
const lists = chartListStore();
const reply = (body:unknown, status=200) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

export async function POST(req: Request) {
  if (req.headers.get('sec-fetch-site') !== 'same-origin' || !req.headers.get('content-type')?.startsWith('application/json')) return reply(null,403);
  const owner = await getSiteSessionOwner(req);
  if (!owner) return reply(null,403);
  if (!checkRateLimit('chart-selection', 60, 60000).allowed) return reply(null,429);
  if (Number(req.headers.get('content-length')) > 200000) return reply(null,413);
  const text = await req.text();
  if (text.length > 200000) return reply(null,413);
  let input:unknown;
  try { input = JSON.parse(text); } catch { return reply(null,400); }
  const value = parseChartList(input,Date.now());
  if (!value) return reply(null,400);
  const id = randomUUID();
  lists.put(id,owner,value);
  return reply({id});
}

export async function GET(req: Request) {
  const owner = await getSiteSessionOwner(req);
  if (!owner) return reply(null,403);
  const value = lists.read(new URL(req.url).searchParams.get('id') ?? '',owner,Date.now());
  return reply(value,value ? 200 : 404);
}
