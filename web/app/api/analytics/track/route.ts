import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:6001';

/**
 * Proxy analytics track to the backend. If the backend returns 404 (e.g. old
 * API image without the route), respond with 200 so the console stays clean.
 * Do not forward the page's HTTP Referer — that is always this origin and
 * would classify every hit as Direct. The beacon body sends document.referrer.
 */
function getClientIp(request: NextRequest): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || null;
  return request.headers.get('x-real-ip') || null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const clientIp = getClientIp(request);
    const payload = { ...body, ...(clientIp && { clientIp }) };
    const authorization = request.headers.get('authorization');
    const userAgent = request.headers.get('user-agent');
    const res = await fetch(`${BACKEND_URL}/api/v1/analytics/track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization ? { Authorization: authorization } : {}),
        ...(userAgent ? { 'User-Agent': userAgent } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok && res.status !== 404) {
      return NextResponse.json(
        await res.json().catch(() => ({ message: 'Track failed' })),
        { status: res.status }
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
