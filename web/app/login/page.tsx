'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useT } from '@/context/LanguageContext';
import { AuthCard, AuthPageFallback, AuthShell } from '@/components/AuthShell';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';
import { AppleSignInButton } from '@/components/AppleSignInButton';
import { ApiErrorBanner } from '@/components/ApiErrorBanner';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { isGoogleSignInEnabled } from '@/lib/auth-features';
import { getApiUrl } from '@/lib/site-config';
import { consumeOAuthSessionToken, setAuthToken } from '@/lib/auth-token-storage';
import { Button } from '@/components/ui/Button';
import { Input, fieldControlClassName } from '@/components/ui/Input';

/** Relative in-app path only; blocks protocol-relative and off-site redirects. */
function safePostLoginPath(redirectParam: string | null): string {
  if (!redirectParam?.trim()) return '/dashboard';
  const p = redirectParam.trim();
  if (!p.startsWith('/') || p.startsWith('//')) return '/dashboard';
  return p;
}

function OauthContinueBlock({
  loading,
  oauthRedirect,
}: {
  loading: boolean;
  oauthRedirect?: string;
}) {
  const t = useT();
  const [hasOauth, setHasOauth] = useState(false);

  useEffect(() => {
    const google = isGoogleSignInEnabled();
    const apple = !!(process.env.NEXT_PUBLIC_APPLE_CLIENT_ID || process.env.APPLE_CLIENT_ID || '').trim();
    setHasOauth(google || apple);
  }, []);

  if (!hasOauth) return null;

  return (
    <>
      <div className="relative my-4">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[var(--separator)]" />
        </div>
        <div className="relative flex justify-center text-sm">
          <span className="px-3 bg-[var(--card)] text-[var(--text-muted)]">{t('auth.or_continue_with')}</span>
        </div>
      </div>
      <GoogleSignInButton variant="signin" redirect={oauthRedirect} className="mb-4" disabled={loading} />
      <AppleSignInButton variant="signin" className="mb-4" disabled={loading} />
    </>
  );
}

function LoginForm() {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const nextPath = safePostLoginPath(redirectParam);
  const oauthRedirect = nextPath !== '/dashboard' ? nextPath : undefined;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');

  // Read error from URL only after mount to avoid React hydration mismatch (#418) with useSearchParams
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlError = params.get('error');
    if (urlError) setError(decodeURIComponent(urlError));
    const twofa = params.get('twofa');
    if (twofa) setChallenge(twofa);
  }, []);

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${getApiUrl()}/auth/2fa/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge_token: challenge, code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.access_token !== 'string') {
        setError(getApiErrorMessage(data, t('auth.twofa_invalid')));
        return;
      }
      if (!setAuthToken(data.access_token.trim())) {
        setError(t('auth.storage_unavailable'));
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError(t('auth.server_error'));
    } finally {
      setLoading(false);
    }
  };

  const backToSignIn = () => {
    setChallenge(null);
    setCode('');
    setError('');
    if (typeof window !== 'undefined' && window.location.search.includes('twofa=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('twofa');
      window.history.replaceState(null, '', url.toString());
    }
  };

  useEffect(() => {
    let cancelled = false;
    // Consume and clear short-lived oauth cookie if present.
    // This prevents stale cookie state from blocking future login attempts.
    const consumeSessionCookie = async () => {
      try {
        const token = await consumeOAuthSessionToken();
        if (!token || cancelled) return;
        router.push(nextPath);
        router.refresh();
      } catch {
        // Best-effort only; normal login still works without this.
      }
    };
    void consumeSessionCookie();
    return () => {
      cancelled = true;
    };
  }, [router, nextPath]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // Direct login flow (same as registration): store access token in localStorage.
      // Avoids reliance on short-lived auth cookies that can get stale across browsers/devices.
      const res = await fetch(`${getApiUrl()}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({ message: 'Login failed' }));
      if (res.ok && data?.two_factor_required && typeof data.challenge_token === 'string') {
        setChallenge(data.challenge_token);
        setPassword('');
        return;
      }
      if (!res.ok || typeof data?.access_token !== 'string' || !data.access_token.trim()) {
        setError(getApiErrorMessage(data, t('auth.invalid_credentials')));
        return;
      }

      if (!setAuthToken(data.access_token.trim())) {
        setError(t('auth.storage_unavailable'));
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch (err) {
      console.error('Login error:', err);
      setError(t('auth.server_error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <AuthCard>
            <div className="text-center mb-6 sm:mb-8">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)] mb-2 sm:sr-only">{t('auth.login')}</h1>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">{t('auth.sign_in_desc')}</p>
            </div>
            {challenge ? (
              <form onSubmit={handleVerifyCode} className="space-y-5 min-w-0">
                <div>
                  <h2 className="text-lg font-semibold text-[var(--text)] mb-1">{t('auth.twofa_title')}</h2>
                  <p className="text-sm text-[var(--text-muted)]">{t('auth.twofa_prompt')}</p>
                </div>
                <Input
                  id="twofa-code"
                  name="code"
                  label={t('auth.twofa_code')}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  inputMode="text"
                  maxLength={16}
                  disabled={loading}
                  className="min-h-[48px] px-4 py-3 text-base tracking-[0.3em] text-center"
                  placeholder="123456"
                />
                {error && <ApiErrorBanner message={error} onRetry={() => setError('')} className="mb-2" />}
                <Button type="submit" fullWidth size="lg" disabled={loading || code.trim().length < 6}>
                  {loading ? t('auth.twofa_verifying') : t('auth.twofa_verify')}
                </Button>
                <button type="button" onClick={backToSignIn} className="w-full text-sm text-[var(--primary)] font-medium hover:underline">
                  {t('auth.twofa_back')}
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-5 min-w-0">
              <Input
                id="email"
                name="email"
                type="email"
                label={t('auth.email')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                disabled={loading}
                className="min-h-[48px] px-4 py-3 text-base"
                placeholder="you@example.com"
              />
              <div className="min-w-0">
                <label htmlFor="password" className="block text-sm font-medium text-[var(--text)] mb-1.5">
                  {t('auth.password')}
                </label>
                <div className="relative min-w-0">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    disabled={loading}
                    className={fieldControlClassName(undefined, 'min-h-[48px] px-4 py-3 pr-12 text-base')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 touch-target inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                      </svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
                <div className="flex justify-end mt-2">
                  <Link href="/forgot-password" className="text-sm text-[var(--primary)] hover:underline font-medium">
                    {t('auth.forgot_password')}
                  </Link>
                </div>
              </div>
              {error && (
                <ApiErrorBanner
                  message={error}
                  onRetry={() => setError('')}
                  showHint
                  className="mb-2"
                />
              )}
              <OauthContinueBlock loading={loading} oauthRedirect={oauthRedirect} />
              <Button type="submit" fullWidth size="lg" disabled={loading} leading={loading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : undefined}>
                {loading ? t('auth.signing_in') : t('auth.login')}
              </Button>
            </form>
            )}
            <p className="text-center text-sm text-[var(--text-muted)] mt-6">
              {t('auth.no_account')}{' '}
              <Link href="/register" className="text-[var(--primary)] font-medium hover:underline">
                {t('auth.register')}
              </Link>
            </p>
      </AuthCard>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthPageFallback />}>
      <LoginForm />
    </Suspense>
  );
}
