import Link from 'next/link';
import { buttonClassName } from '@/components/ui/button-styles';
import { getLocale, buildT } from '@/lib/i18n';
import { HERO_LCP_MOBILE_AVIF, HERO_LCP_DESKTOP_AVIF } from '@/lib/marketing-assets';
import { FREE_VIP_HREF, isFreeVipEnabled } from '@/lib/free-vip';

/**
 * Static hero. Kept out of the homepage data fetch so the LCP image and H1
 * can be sent before marketplace and leaderboard requests finish.
 */
export async function HomeHeroBanner() {
  const t = buildT(await getLocale());
  const freeVip = isFreeVipEnabled();

  return (
    <section
      className="relative w-full min-w-0 overflow-hidden text-white"
      aria-labelledby="home-hero-title"
    >
      <div className="absolute inset-0">
        <picture>
          <source
            media="(max-width: 767px)"
            srcSet={HERO_LCP_MOBILE_AVIF}
            type="image/avif"
          />
          <source
            media="(min-width: 768px)"
            srcSet={HERO_LCP_DESKTOP_AVIF}
            type="image/avif"
          />
          <source
            media="(max-width: 767px)"
            srcSet="/images/marketing/hero-stadium-800.webp"
            type="image/webp"
          />
          <source
            media="(min-width: 768px)"
            srcSet="/images/marketing/hero-stadium-1280.webp"
            type="image/webp"
          />
          <img
            src={HERO_LCP_MOBILE_AVIF}
            alt={t('home.hero_image_alt')}
            width={800}
            height={533}
            sizes="100vw"
            fetchPriority="high"
            decoding="sync"
            // Keep LCP paint cheap: no CSS filter on the LCP image (filters delay compositing).
            className="absolute inset-0 h-full w-full object-cover object-[center_42%]"
          />
        </picture>
        <div
          className="absolute inset-0"
          style={{
            // Subtle grade lives on the overlay so the LCP <img> can paint immediately.
            background:
              'linear-gradient(105deg, rgba(4, 22, 18, 0.72) 0%, rgba(4, 22, 18, 0.45) 32%, rgba(4, 22, 18, 0.12) 58%, transparent 72%), linear-gradient(180deg, transparent 40%, rgba(4, 22, 18, 0.5) 100%), linear-gradient(0deg, rgba(255,255,255,0.04), rgba(255,255,255,0.04))',
          }}
          aria-hidden
        />
      </div>

      <div className="relative mx-auto flex min-h-[340px] w-full max-w-7xl flex-col justify-end px-4 pb-6 pt-10 sm:min-h-[400px] sm:px-6 sm:pb-10 sm:pt-16 lg:px-8 lg:pb-12">
        <div className="max-w-xl">
          <p className="mb-2.5 max-w-full rounded-[var(--radius-xs)] border border-white/40 bg-black/50 px-3 py-1.5 text-[11px] font-semibold uppercase leading-snug tracking-[0.1em] text-white">
            {freeVip ? t('free_vip.hero_badge') : t('home.hero_badge')}
          </p>
          <h1
            id="home-hero-title"
            className="max-w-lg text-[1.5rem] font-semibold leading-[1.15] tracking-tight text-white sm:text-4xl"
            style={{ textShadow: '0 1px 3px rgba(0,0,0,0.65), 0 2px 18px rgba(0,0,0,0.4)' }}
          >
            {t('home.hero_title')}
          </h1>
          <p
            className="mt-2 max-w-md text-sm font-medium leading-relaxed text-white/95 sm:mt-3 sm:text-[15px]"
            style={{ textShadow: '0 1px 3px rgba(0,0,0,0.65), 0 2px 18px rgba(0,0,0,0.4)' }}
          >
            {t('home.hero_subtitle')}
          </p>
          {/* Refund rule shown once in the badge above — avoid repeating hero_escrow_line here. */}
        </div>

        <div className="mt-4 grid w-full max-w-md grid-cols-2 gap-2 sm:mt-7 sm:flex sm:max-w-none sm:flex-row sm:flex-wrap sm:gap-2.5">
          <Link
            href="/marketplace"
            className={buttonClassName({ className: 'min-h-[46px] px-3 text-[13px] sm:min-h-[48px] sm:min-w-[10.5rem] sm:px-5 sm:text-sm' })}
          >
            {t('home.hero_cta_primary')}
          </Link>
          <Link
            href={freeVip ? FREE_VIP_HREF : '/buy-football-tips'}
            className="inline-flex min-h-[46px] items-center justify-center rounded-[var(--radius-sm)] border border-white/45 bg-white/15 px-3 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/25 sm:min-h-[48px] sm:min-w-[10.5rem] sm:px-5 sm:py-3 sm:text-sm"
          >
            {freeVip ? t('free_vip.cta') : t('home.hero_cta_vip')}
          </Link>
          <Link
            href="/register"
            className="col-span-2 inline-flex min-h-[40px] items-center justify-center px-2 py-1.5 text-[13px] font-semibold text-white/95 underline-offset-4 hover:underline sm:col-span-1 sm:min-h-[48px] sm:px-4 sm:py-3 sm:text-sm"
          >
            {t('home.hero_cta_secondary')} →
          </Link>
        </div>
      </div>
    </section>
  );
}
