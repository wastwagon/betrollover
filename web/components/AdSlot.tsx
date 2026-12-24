'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useT } from '@/context/LanguageContext';
import { getApiUrl, getAdImageUrl, TELEGRAM_ADS_URL } from '@/lib/site-config';
import { trackEvent } from '@/lib/analytics';

interface AdCampaign {
  id: number;
  advertiserName: string;
  imageUrl: string;
  targetUrl: string;
  width?: number;
  height?: number;
}

interface AdSlotProps {
  zoneSlug: string;
  className?: string;
  /** Wide banner zone — still fluid on mobile (no fixed 728px min-width). */
  fullWidth?: boolean;
  /** Skip the Telegram fallback when the zone has no paid campaign. */
  hideFallback?: boolean;
}

const TELEGRAM_ICON = (
  <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
  </svg>
);

export function AdSlot({ zoneSlug, className = '', fullWidth = false, hideFallback = false }: AdSlotProps) {
  const t = useT();
  const [ad, setAd] = useState<AdCampaign | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${getApiUrl()}/ads/zone/${zoneSlug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setAd(data))
      .catch(() => setAd(null))
      .finally(() => setLoading(false));
  }, [zoneSlug]);

  // Record impression when ad is displayed (once per mount)
  useEffect(() => {
    if (!ad?.id) return;
    fetch(`${getApiUrl()}/ads/impression/${ad.id}`, { method: 'POST' }).catch(() => {});
  }, [ad?.id]);

  /** Never use fixed minWidth (e.g. 728px) — it breaks mobile and causes horizontal overflow. */
  const shell = `w-full max-w-full min-w-0 box-border ${className}`;
  const placeholderMinH = fullWidth ? 'min-h-[72px] sm:min-h-[90px]' : 'min-h-[200px] sm:min-h-[250px]';

  if (loading) {
    if (hideFallback) return null;
    return (
      <div className={`${shell} skeleton rounded-[var(--radius)] ${placeholderMinH}`} aria-hidden />
    );
  }

  if (!ad) {
    if (hideFallback) return null;
    const token = () =>
      typeof window !== 'undefined' ? localStorage.getItem('token') || undefined : undefined;

    return (
      <div
        className={`${shell} flex flex-col items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--separator)] bg-[var(--card)] p-4 text-center ${placeholderMinH}`}
      >
        <a
          href={TELEGRAM_ADS_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackEvent('telegram_cta_clicked', { source: `ad_slot_${zoneSlug}` }, token())}
          className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-sm bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800"
        >
          {TELEGRAM_ICON}
          <span className="truncate">{t('ads.telegram_join')}</span>
        </a>
        <span className="max-w-full px-1 text-[10px] text-[var(--text-muted)]">{t('ads.telegram_sub')}</span>
      </div>
    );
  }

  const handleClick = () => {
    fetch(`${getApiUrl()}/ads/click/${ad.id}`, { method: 'POST' }).catch(() => {});
  };

  const imgW = ad.width && ad.width > 0 ? ad.width : 300;
  const imgH = ad.height && ad.height > 0 ? ad.height : 250;
  const maxDisplayH = fullWidth ? 'min(120px, 40vw)' : 'min(400px, 70vh)';

  return (
    <div className={`${shell} ${placeholderMinH} flex flex-col justify-center`}>
      <Link
        href={ad.targetUrl}
        target="_blank"
        rel="noopener noreferrer sponsored"
        onClick={handleClick}
        className="block w-full max-w-full rounded-xl overflow-hidden border border-[var(--separator)] hover:border-[var(--primary)]/30 transition-colors bg-[var(--card)]/40"
      >
        <div
          className="relative w-full mx-auto max-w-full"
          style={{
            aspectRatio: `${imgW} / ${imgH}`,
            maxHeight: maxDisplayH,
          }}
        >
          <Image
            src={getAdImageUrl(ad.imageUrl) || ad.imageUrl}
            alt={`Ad: ${ad.advertiserName}`}
            fill
            sizes="(max-width: 768px) 100vw, 728px"
            className="object-contain object-center"
            unoptimized
          />
        </div>
      </Link>
      <span className="block text-[10px] text-[var(--text-muted)] mt-1 text-center">Ad</span>
    </div>
  );
}
