'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiUrl } from '@/lib/site-config';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import { useT } from '@/context/LanguageContext';
import { useCurrency } from '@/context/CurrencyContext';

const PRICES = [20, 50, 100] as const;

/** "Would you pay for VIP later?" — trust-phase signal for when to switch Free VIP to paid. */
export function FreeVipWaitlist({ source = 'home', className = 'mt-6 max-w-4xl' }: { source?: string; className?: string }) {
  const t = useT();
  const { format } = useCurrency();
  const [token, setToken] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('token');
    setToken(stored);
    if (!stored) return;
    fetch(`${getApiUrl()}/free-vip/waitlist/me`, { headers: { Authorization: `Bearer ${stored}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { joined?: boolean } | null) => setJoined(!!payload?.joined))
      .catch(() => {});
  }, []);

  const join = async (priceGhs: number) => {
    if (!token || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const res = await fetch(`${getApiUrl()}/free-vip/waitlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ priceGhs, source }),
      });
      if (res.ok) setJoined(true);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`${className} rounded-2xl border border-dashed border-[var(--separator)] px-4 py-4`}>
      {joined ? (
        <p className="text-sm text-[var(--text)]">{t('free_vip.waitlist_thanks')}</p>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--text)]">{t('free_vip.waitlist_title')}</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{t('free_vip.waitlist_sub')}</p>
            {failed ? (
              <p role="alert" className="text-xs text-[var(--destructive)] mt-1">
                {t('free_vip.waitlist_error')}
              </p>
            ) : null}
          </div>
          {token ? (
            <div className="flex flex-wrap gap-2 shrink-0">
              {PRICES.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={saving}
                  onClick={() => join(p)}
                  className="rounded-[var(--radius-xs)] border border-[var(--separator)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-60"
                >
                  {t('free_vip.waitlist_price', { price: format(p).primary })}
                </button>
              ))}
            </div>
          ) : (
            <Link
              href={loginRedirectUrl('/#free-vip')}
              className="shrink-0 text-xs font-semibold text-[var(--primary)] hover:underline"
            >
              {t('free_vip.waitlist_sign_in')}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
