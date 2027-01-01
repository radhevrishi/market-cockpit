// Both routes must check the caller's owner session before reading the cache.
import { GET as ownerHealth } from '../../v1/system-health/route';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){return ownerHealth(req);}
