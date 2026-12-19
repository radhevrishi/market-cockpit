import { NextResponse } from 'next/server';
import { parseJourneyGoal } from '@/lib/journey-goal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ goal: parseJourneyGoal(process.env.MC_JOURNEY_GOAL_JSON) }, {
    headers: { 'cache-control': 'private, no-store' },
  });
}
