'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { DashboardShell } from '@/components/DashboardShell';
import { PageHeader } from '@/components/PageHeader';
import { AdSlot } from '@/components/AdSlot';
import { useLanguage, useT } from '@/context/LanguageContext';
import { useCurrency } from '@/context/CurrencyContext';
import { Money } from '@/components/Money';
import { REFERRAL_REWARD_GHS } from '@/lib/referral';
import { intlLocaleForLanguage } from '@/lib/intl-locale';
import { getApiUrl } from '@/lib/site-config';
import { PullToRefresh } from '@/components/ios/PullToRefresh';
import { Button, buttonClassName } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { OUTCOME_TEXT } from '@/lib/result-chip';
import { withUtm } from '@/lib/utm';

interface Conversion {
  id: number;
  referredUser: { displayName: string; username: string } | null;
  rewardAmount: number;
  rewardCredited: boolean;
  firstPurchaseAt: string | null;
  joinedAt: string;
}

interface ReferralStats {
  code: string;
  totalReferrals: number;
  totalCredited: number;
  rewardPerReferral: number;
  conversions: Conversion[];
}

function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <Button type="button" onClick={copy} size="sm" className="shrink-0">
      {copied ? t('invite.copied') : t('invite.copy')}
    </Button>
  );
}

export default function InvitePage() {
  const router = useRouter();
  const t = useT();
  const { lang } = useLanguage();
  const { format } = useCurrency();
  const [stats, setStats] = useState<ReferralStats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) { router.push('/login?redirect=/invite'); return; }
    try {
      const r = await fetch(`${getApiUrl()}/referrals/my`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) setStats(await r.json());
    } finally { setLoading(false); }
  }, [router]);

  useEffect(() => { load(); }, [load]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const registerBase = stats ? `${origin}/register?ref=${stats.code}` : '';
  const shareUrl = registerBase
    ? withUtm(registerBase, { source: 'invite', medium: 'share', campaign: 'referral' })
    : '';
  const telegramShareUrl = registerBase
    ? withUtm(registerBase, { source: 'telegram', medium: 'social', campaign: 'invite' })
    : '';
  const whatsappShareUrl = registerBase
    ? withUtm(registerBase, { source: 'whatsapp', medium: 'social', campaign: 'invite' })
    : '';
  const shareText = stats
    ? `Join me on BetRollover — the AI-powered tipster marketplace! Sign up with this link (your referral is tracked automatically): ${shareUrl}`
    : '';
  const whatsappHref = whatsappShareUrl ? `https://wa.me/?text=${encodeURIComponent(`Join me on BetRollover — ${whatsappShareUrl}`)}` : '';
  const telegramHref = telegramShareUrl ? `https://t.me/share/url?url=${encodeURIComponent(telegramShareUrl)}&text=${encodeURIComponent(shareText)}` : '';

  return (
    <DashboardShell>
        <div className="section-ux-dashboard-shell max-w-2xl mx-auto w-full min-w-0 overflow-x-hidden px-4 sm:px-0">
        <PullToRefresh onRefresh={load} disabled={loading}>
          <PageHeader
            label={t('invite.grow_together')}
            title={t('invite.invite_earn')}
            tagline={t('invite.invite_desc', { amount: format(stats?.rewardPerReferral ?? REFERRAL_REWARD_GHS).primary })}
          />

        <div className="mb-6">
          <AdSlot zoneSlug="invite-full" fullWidth className="w-full max-w-3xl" />
        </div>

        {loading ? (
          <div className="space-y-4">
            {[1,2].map((i) => <div key={i} className="h-24 rounded-2xl skeleton" />)}
          </div>
        ) : !stats ? (
          <div className="ios-grouped-section p-8 text-center">
            <p className="text-[var(--text-muted)]">{t('invite.load_failed')}</p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Summary stats */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              {[
                { label: t('invite.invites_sent'), value: stats.totalReferrals },
                { label: t('invite.reward_invite'), value: <Money ghs={stats.rewardPerReferral} /> },
                { label: t('invite.total_credited'), value: <Money ghs={stats.totalCredited} /> },
              ].map((c) => (
                <div key={c.label} className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-4 text-center">
                  <p className="text-[17px] font-semibold tracking-tight text-[var(--text)] tabular-nums">{c.value}</p>
                  <p className="text-[11px] text-[var(--text-tertiary)] mt-1 uppercase tracking-[0.08em]">{c.label}</p>
                </div>
              ))}
            </div>

            {/* Referral code */}
            <div className="ios-grouped-section p-5 min-w-0">
              <p className="text-[12px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.08em] mb-2">{t('invite.your_referral_code')}</p>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
                <span className="flex-1 min-w-0 font-mono text-xl sm:text-2xl font-bold text-[var(--primary)] tracking-widest break-all">
                  {stats.code}
                </span>
                <CopyButton text={stats.code} />
              </div>
            </div>

            {/* Share link */}
            <div className="ios-grouped-section p-5 min-w-0">
              <p className="text-[12px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.08em] mb-2">{t('invite.share_link')}</p>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
                <div className="flex-1 min-w-0">
                  <Input
                    readOnly
                    value={shareUrl}
                    aria-label={t('invite.share_link')}
                    className="truncate text-[var(--text-muted)]"
                  />
                </div>
                <CopyButton text={shareUrl} />
              </div>
            </div>

            {/* Share message */}
            <div className="ios-grouped-section p-5 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 mb-2 min-w-0">
                <p className="text-[12px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.08em] min-w-0">{t('invite.share_message')}</p>
                <CopyButton text={shareText} />
              </div>
              <p className="text-sm text-[var(--text-muted)] bg-[var(--fill-secondary)]/50 rounded-xl p-3 whitespace-pre-wrap break-words min-w-0">{shareText}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClassName({ size: 'sm' })}
                >
                  {t('invite.share_whatsapp')}
                </a>
                <a
                  href={telegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClassName({ size: 'sm', variant: 'secondary' })}
                >
                  {t('invite.share_telegram')}
                </a>
              </div>
            </div>

            {/* How it works */}
            <div className="rounded-2xl border border-[var(--primary)]/20 bg-[var(--primary-light)]/70 p-5">
              <p className="text-[13px] font-semibold text-[var(--text)] mb-3">{t('invite.how_it_works')}</p>
              <div className="space-y-2.5">
                {[
                  ['1', t('invite.step1')],
                  ['2', t('invite.step2')],
                  ['3', t('invite.step3')],
                  ['4', t('invite.step4')],
                ].map(([step, text]) => (
                  <div key={step} className="flex items-start gap-3">
                    <span className="flex-shrink-0 w-7 h-7 rounded-full bg-[var(--fill-secondary)] text-[var(--text-muted)] text-[12px] font-semibold flex items-center justify-center">
                      {step}
                    </span>
                    <p className="text-[14px] leading-relaxed text-[var(--text-muted)]">{text}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Conversions list */}
            {stats.conversions.length > 0 && (
              <div className="ios-grouped-section overflow-hidden">
                <p className="text-[12px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.08em] px-5 pt-4 pb-2">
                  {t('invite.your_referrals')}
                </p>
                <div className="divide-y divide-[var(--separator)]">
                  {stats.conversions.map((c) => (
                    <div key={c.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3 px-5 py-3 min-w-0">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)]">
                          {c.referredUser?.displayName ?? t('invite.user')}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {t('invite.joined')} {new Date(c.joinedAt).toLocaleDateString(intlLocaleForLanguage(lang), { day:'numeric', month:'short' })}
                          {c.firstPurchaseAt && ` · ${t('invite.purchased')} ${new Date(c.firstPurchaseAt).toLocaleDateString(intlLocaleForLanguage(lang), { day:'numeric', month:'short' })}`}
                        </p>
                      </div>
                      <span className={`text-sm font-semibold ${c.rewardCredited ? OUTCOME_TEXT.positive : 'text-[var(--text-muted)]'}`}>
                        {c.rewardCredited ? <Money ghs={c.rewardAmount} signed /> : t('invite.pending')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}
        </PullToRefresh>
      </div>
    </DashboardShell>
  );
}
