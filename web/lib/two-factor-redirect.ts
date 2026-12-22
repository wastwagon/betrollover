import { NextResponse } from 'next/server';

/** Backend asked for an authenticator code: send the browser to /login to collect it. */
export function twoFactorChallengeRedirect(
  data: unknown,
  base: string,
  redirectPath?: string | null,
): NextResponse | null {
  const d = data as { two_factor_required?: boolean; challenge_token?: string } | null;
  if (!d?.two_factor_required || typeof d.challenge_token !== 'string') return null;
  const url = new URL('/login', base);
  url.searchParams.set('twofa', d.challenge_token);
  if (redirectPath && redirectPath.startsWith('/') && !redirectPath.startsWith('//') && redirectPath !== '/dashboard') {
    url.searchParams.set('redirect', redirectPath);
  }
  return NextResponse.redirect(url, 302);
}
