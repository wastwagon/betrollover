import { NextResponse } from 'next/server';
import { BASE_CURRENCY, FALLBACK_RATES, sanitizeRates } from '@/lib/currency';

const UPSTREAM = `https://open.er-api.com/v6/latest/${BASE_CURRENCY}`;

export const revalidate = 3600;

export async function GET() {
  try {
    const res = await fetch(UPSTREAM, { next: { revalidate: 3600 } });
    if (!res.ok) throw new Error(`upstream ${res.status}`);
    const data = await res.json();
    const rates = data?.result === 'success' ? sanitizeRates(data.rates) : null;
    if (!rates) throw new Error('invalid upstream payload');
    const updatedAt =
      typeof data.time_last_update_unix === 'number' ? data.time_last_update_unix * 1000 : Date.now();
    return NextResponse.json(
      { rates: { ...FALLBACK_RATES, ...rates }, updatedAt, source: 'live' },
      { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } },
    );
  } catch {
    return NextResponse.json(
      { rates: FALLBACK_RATES, updatedAt: null, source: 'fallback' },
      { headers: { 'Cache-Control': 'public, s-maxage=300' } },
    );
  }
}
