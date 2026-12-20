import { NextResponse } from 'next/server';
import { pullFreeVipStatus } from '@/lib/free-vip-sync';

export const dynamic = 'force-dynamic';

/** Called by the admin VIP mode switch so this web instance picks up the new mode immediately. */
export async function POST() {
  const enabled = await pullFreeVipStatus();
  return NextResponse.json({ enabled });
}
