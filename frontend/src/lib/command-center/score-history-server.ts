import {dbQuery} from '../db';
import {ensureSchema} from '../db-migrate';
import {publicationQuery} from '../screener/build-lease';
import {marketDate,addDays,sessionCloseUtc,lastCompletedSession} from '../exchange-calendar';
import type {ScreenMarket,ScreenRow} from '../screener/types';
import {captureDay,summarizeHistory,SCORE_HISTORY_KIND,type ScoreDay} from './score-history';
// Reuse the screener writer's existing least-privilege storage. One immutable JSONB record per market session.
// This is an archive namespace, not a mutable technical-cache entry. No extra provider calls or schema changes.
export async function archiveScoreDay(m:ScreenMarket,rows:readonly ScreenRow[],previous:(t:string)=>{prevD?:string|null;prevClose?:number|null}|undefined,now=new Date()){
 const date=marketDate(m,now),close=sessionCloseUtc(m,date);
 if(close===null||now.getTime()<close+15*60000||lastCompletedSession(m,now)!==date)return;
 const existing=await publicationQuery('SELECT 1 FROM screener_store WHERE market=$1 AND ticker=$2 AND kind=$3',[m,date,SCORE_HISTORY_KIND]);
 if(existing.length)return;
 const day=captureDay(m,rows,previous,now);if(!day)return;
 await publicationQuery('INSERT INTO screener_store (market,ticker,kind,payload,updated_at) VALUES ($1,$2,$3,$4,now()) ON CONFLICT (market,ticker,kind) DO NOTHING',[m,date,SCORE_HISTORY_KIND,JSON.stringify(day)]);
}
export async function readScoreHistory(m:ScreenMarket,now=new Date()){
 if(!await ensureSchema())throw Error('Score archive database unavailable');
 const asOf=lastCompletedSession(m,now),from=addDays(asOf,-180);
 const raw=await dbQuery<{payload:ScoreDay}>('SELECT payload FROM screener_store WHERE market=$1 AND kind=$2 AND ticker BETWEEN $3 AND $4 ORDER BY ticker',[m,SCORE_HISTORY_KIND,from,asOf]);
 const days=raw.map(r=>r.payload).filter(d=>d&&Array.isArray(d.points)&&typeof d.date==='string');
 return summarizeHistory(m,days,now);
}
