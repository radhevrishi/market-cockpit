import { POST as uploadTradebook } from '../route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// An older deployment must reject staged writes during rollout instead of
// processing them through its batch-by-batch endpoint.
export const POST = uploadTradebook;
