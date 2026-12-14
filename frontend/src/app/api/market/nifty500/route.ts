import { fetchNifty500 } from '@/lib/nse';
import { niftySymbols } from '@/lib/rerating-data';

export async function GET() {
  try {
    const index = await fetchNifty500();
    const symbols = niftySymbols(index?.data);
    return Response.json({ symbols }, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch {
    return Response.json({ error: 'NIFTY 500 constituents unavailable' }, { status: 503 });
  }
}
