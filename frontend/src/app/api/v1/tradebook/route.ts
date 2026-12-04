// zzz1231 — the owner's broker tradebook.
//   GET                       → uploaded files
//   GET ?analytics=1[&force=1] → returns, holdings, P&L, dividends (lib/tradebook)
//   POST { file, trades, last, uploadId, offset } → stages chunks and commits complete files
//   DELETE ?confirm=1         → forgets every uploaded trade
import { NextRequest, NextResponse } from 'next/server';
import { clearTradebook, saveTradebookUpload, tradebookAnalytics, tradebookFiles, TradebookUploadConflict } from '@/lib/tradebook/server';
import { TradeExecutionConflict } from '@/lib/tradebook/identity-conflicts';
import { validateTradebookUpload } from '@/lib/tradebook/import-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const u = new URL(req.url);
  try {
    if (u.searchParams.get('analytics') === '1') return NextResponse.json(await tradebookAnalytics(u.searchParams.get('force') === '1'), { headers: NO_STORE });
    return NextResponse.json({ ok: true, files: await tradebookFiles() }, { headers: NO_STORE });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 300) }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: NextRequest) {
  let batch:ReturnType<typeof validateTradebookUpload>;
  try { batch=validateTradebookUpload(await req.json()); }
  catch(e) { return NextResponse.json({ok:false,error:e instanceof SyntaxError?'Invalid JSON':e instanceof Error?e.message:'Invalid tradebook batch'},{status:400,headers:NO_STORE}); }
  try {
    const r=await saveTradebookUpload(batch);
    return NextResponse.json({ok:true,...r,received:batch.trades.length},{headers:NO_STORE});
  } catch (e) {
    if (e instanceof TradebookUploadConflict || e instanceof TradeExecutionConflict) return NextResponse.json({ok:false,error:e.message},{status:409,headers:NO_STORE});
    return NextResponse.json({ok:false,error:'Tradebook write not confirmed'},{status:503,headers:NO_STORE});
  }
}

export async function DELETE(req: NextRequest) {
  if (new URL(req.url).searchParams.get('confirm') !== '1') return NextResponse.json({ ok: false, error: 'add ?confirm=1' }, { status: 400 });
  await clearTradebook();
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
