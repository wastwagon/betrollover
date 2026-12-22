import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { buildOAuthCompleteLoginUrl } from '@/lib/oauth-complete-url';
import { twoFactorChallengeRedirect } from '@/lib/two-factor-redirect';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:6001';
export const GOOGLE_OAUTH_STATE_COOKIE = 'google_oauth_state';
export const OAUTH_TOKEN_COOKIE = 'br_oauth_token';

type GoogleOAuthStatePayload = { v: 1; exp: number; n: string; next: string | null; nonce?: string };

/**
 * HMAC-signed OAuth `state` so `/callback` can verify CSRF without relying on the
 * state cookie (WKWebView vs Safari / Custom Tabs use different cookie jars).
 */
export function buildGoogleOAuthState(
  secret: string,
  next: string | null,
  nonce?: string | null,
): string {
  const n = crypto.randomBytes(16).toString('hex');
  const payload: GoogleOAuthStatePayload = {
    v: 1,
    exp: Date.now() + 15 * 60 * 1000,
    n,
    next: next && next.startsWith('/') && !next.startsWith('//') ? next.slice(0, 512) : null,
    nonce: typeof nonce === 'string' && nonce.trim() ? nonce.trim().slice(0, 128) : undefined,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyGoogleOAuthState(
  state: string | null,
  secret: string,
): { ok: true; next: string | null; nonce: string | null } | { ok: false } {
  if (!state || !secret) return { ok: false };
  const dot = state.lastIndexOf('.');
  if (dot <= 0) return { ok: false };
  const payloadB64 = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false };
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as GoogleOAuthStatePayload;
    if (parsed.v !== 1 || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return { ok: false };
    if (typeof parsed.n !== 'string' || !parsed.n) return { ok: false };
    const next =
      typeof parsed.next === 'string' && parsed.next.startsWith('/') && !parsed.next.startsWith('//')
        ? parsed.next
        : null;
    const nonce =
      typeof parsed.nonce === 'string' && parsed.nonce.trim() ? parsed.nonce.trim() : null;
    return { ok: true, next, nonce };
  } catch {
    return { ok: false };
  }
}

export function getRedirectBase(request: NextRequest): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL;
  if (appUrl && appUrl.startsWith('http')) return appUrl.replace(/\/$/, '');
  try {
    const u = new URL(request.url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return 'http://localhost:6002';
  }
}

function cookieSecure(request: NextRequest): boolean {
  return request.nextUrl.protocol === 'https:' || process.env.NODE_ENV === 'production';
}

/**
 * Verify Google `id_token` with the API and redirect the browser, optionally setting
 * the short-lived session cookie consumed by `/login` and `/register`.
 */
export async function completeGoogleSignInFromIdToken(
  request: NextRequest,
  idToken: string,
  redirectPath?: string | null,
): Promise<NextResponse> {
  const base = getRedirectBase(request);
  const loginUrl = new URL('/login', base);

  const trimmed = idToken.trim();
  if (!trimmed) {
    loginUrl.searchParams.set('error', 'Google sign-in failed: no token received');
    return NextResponse.redirect(loginUrl, 302);
  }

  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: trimmed }),
    });

    const raw = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(raw) as unknown;
    } catch {
      data = { message: raw || 'Invalid response' };
    }

    if (!res.ok) {
      loginUrl.searchParams.set(
        'error',
        getApiErrorMessage(data, `Sign-in failed (${res.status})`),
      );
      return NextResponse.redirect(loginUrl, 302);
    }

    const challengeRedirect = twoFactorChallengeRedirect(data, base, redirectPath);
    if (challengeRedirect) return challengeRedirect;

    const token = (data as { access_token?: string }).access_token;

    if (!token) {
      loginUrl.searchParams.set('error', 'No token received');
      return NextResponse.redirect(loginUrl, 302);
    }

    const redirectTo = buildOAuthCompleteLoginUrl(
      request,
      typeof redirectPath === 'string' && redirectPath.startsWith('/') ? redirectPath : '/dashboard',
    );
    const response = NextResponse.redirect(redirectTo, 302);
    response.cookies.set(OAUTH_TOKEN_COOKIE, token, {
      httpOnly: true,
      secure: cookieSecure(request),
      sameSite: 'lax',
      maxAge: 120,
      path: '/',
    });
    return response;
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Google sign-in failed';
    loginUrl.searchParams.set('error', msg);
    return NextResponse.redirect(loginUrl, 302);
  }
}
