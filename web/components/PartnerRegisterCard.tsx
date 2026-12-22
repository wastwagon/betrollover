'use client';

import Image from 'next/image';
import { useT } from '@/context/LanguageContext';
import { trackEvent } from '@/lib/analytics';
import { PARTNER_1XBET_REGISTER_URL } from '@/lib/partners';

type PartnerRegisterCardProps = {
  /** Where the card is shown, stored with the click event. */
  placement: string;
  className?: string;
};

export function PartnerRegisterCard({ placement, className = '' }: PartnerRegisterCardProps) {
  const t = useT();

  const onClick = () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || undefined : undefined;
    trackEvent('partner_register_clicked', { source: placement, partner: '1xbet' }, token);
  };

  const steps = [
    t('partner.1xbet_step_register'),
    t('partner.1xbet_step_deposit'),
    t('partner.1xbet_step_bet'),
  ];

  return (
    <aside
      className={`relative min-w-0 overflow-hidden rounded-2xl border border-[#1e3a8a]/40 text-white shadow-[0_16px_48px_rgba(2,12,32,0.45)] ${className}`}
      aria-label={t('partner.1xbet_aria')}
    >
      <div className="absolute inset-0" aria-hidden>
        <Image
          src="/images/partners/1xbet-promo-stadium.jpg"
          alt=""
          fill
          sizes="(max-width: 768px) 100vw, 896px"
          className="scale-105 object-cover object-[70%_40%]"
          priority={false}
        />
      </div>
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(2,11,28,0.94) 0%, rgba(4,20,51,0.86) 48%, rgba(2,11,28,0.62) 100%)',
        }}
        aria-hidden
      />
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(0deg, rgba(2,44,22,0.45) 0%, transparent 55%)',
        }}
        aria-hidden
      />

      <div className="relative flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Image
            src="/images/partners/1xbet-logo.png"
            alt="1xBet"
            width={120}
            height={35}
            className="h-8 w-auto rounded-[var(--radius-xs)] shadow-md ring-1 ring-white/20"
          />
          <span className="rounded-[var(--radius-xs)] border border-emerald-300/30 bg-emerald-400/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-100">
            {t('partner.sponsored')}
          </span>
          <span className="rounded-[var(--radius-xs)] border border-amber-300/40 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-amber-100">
            {t('partner.1xbet_bonus_badge')}
          </span>
        </div>

        <div className="min-w-0">
          <p className="font-display text-[18px] font-semibold leading-snug tracking-tight text-white drop-shadow-sm sm:text-[21px]">
            {t('partner.1xbet_title')}
          </p>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-white/85 sm:text-[14px]">
            {t('partner.1xbet_body')}
          </p>
        </div>

        <ol className="flex flex-wrap gap-2" aria-label={t('partner.1xbet_steps_aria')}>
          {steps.map((label, index) => (
            <li
              key={label}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-xs)] border border-white/20 bg-black/35 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-[2px]"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#22c55e] text-[10px] font-bold text-[#052e16]">
                {index + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>

        <div className="flex w-full flex-col items-stretch gap-2 pt-0.5">
          <a
            href={PARTNER_1XBET_REGISTER_URL}
            target="_blank"
            rel="sponsored noopener noreferrer"
            onClick={onClick}
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#22c55e] px-5 text-sm font-semibold text-[#052e16] shadow-[0_10px_28px_rgba(34,197,94,0.4)] transition-colors hover:bg-[#4ade80] sm:max-w-sm"
          >
            {t('partner.1xbet_cta')}
          </a>
          <p className="text-[10px] leading-snug text-white/70 sm:max-w-sm">
            {t('partner.1xbet_disclaimer')}
          </p>
        </div>
      </div>
    </aside>
  );
}
