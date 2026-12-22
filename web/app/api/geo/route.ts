import { NextRequest, NextResponse } from 'next/server';
import { countryFromHeaders } from '@/lib/geo';

/** Per-visitor country hint. Must never be cached by the CDN. */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return NextResponse.json(
    { country: countryFromHeaders(req.headers) },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
