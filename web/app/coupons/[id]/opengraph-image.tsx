import { ImageResponse } from 'next/og';
import { serverT } from '@/lib/i18n';
import { couponDisplayTitle, fetchPublicCouponMeta } from '@/lib/seo/public-content';

export const runtime = 'nodejs';
export const alt = 'BetRollover Football Pick';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 120;

export default async function CouponOpenGraphImage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: raw } = await params;
  const id = parseInt(raw, 10);
  const coupon = Number.isFinite(id) ? await fetchPublicCouponMeta(id, { revalidate: 120 }) : null;

  const title = coupon ? couponDisplayTitle(coupon) : serverT('seo.pick_fallback_title', 'en');
  const oddsNum = coupon?.totalOdds != null ? Number(coupon.totalOdds) : NaN;
  const oddsText = Number.isFinite(oddsNum) && oddsNum > 0 ? `${oddsNum.toFixed(2)}x` : 'Live odds';
  const priceNum = coupon?.price != null ? Number(coupon.price) : 0;
  const isFree = !Number.isFinite(priceNum) || priceNum <= 0;
  const priceText = isFree ? 'FREE' : `GHS ${priceNum.toFixed(2)}`;
  const tipsterName =
    coupon?.tipster?.displayName || (coupon?.tipster?.username ? `@${coupon.tipster.username}` : 'BetRollover Tipster');
  const winRate =
    coupon?.tipster?.winRate != null && Number.isFinite(Number(coupon.tipster.winRate))
      ? `${Number(coupon.tipster.winRate).toFixed(0)}% win rate`
      : null;

  const result = (coupon?.result || 'pending').toLowerCase();
  const statusLabel =
    result === 'won'
      ? 'SETTLED · WON'
      : result === 'lost'
        ? 'SETTLED · LOST'
        : result === 'void'
          ? 'SETTLED · VOID'
          : isFree
            ? 'FREE PICK'
            : 'LIVE PICK · REFUND-PROTECTED';
  const statusBg =
    result === 'won'
      ? '#059669'
      : result === 'lost'
        ? '#dc2626'
        : result === 'void'
          ? '#4b5563'
          : '#047857';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #07130f 0%, #0b1f18 55%, #0b0c0e 100%)',
          color: '#f2f2f4',
          padding: '54px 60px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '14px',
                background: '#047857',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '24px',
                fontWeight: 800,
                color: '#ffffff',
              }}
            >
              BR
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '26px', fontWeight: 700, letterSpacing: '-0.02em' }}>BetRollover</span>
              <span style={{ fontSize: '15px', color: '#9ca3af' }}>Ghana Verified Tipster Marketplace</span>
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              padding: '10px 20px',
              borderRadius: '999px',
              background: statusBg,
              color: '#ffffff',
              fontSize: '17px',
              fontWeight: 700,
              letterSpacing: '0.04em',
            }}
          >
            {statusLabel}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              fontSize: '48px',
              fontWeight: 800,
              lineHeight: 1.15,
              letterSpacing: '-0.025em',
              color: '#ffffff',
              maxHeight: '170px',
              overflow: 'hidden',
            }}
          >
            {title.length > 78 ? `${title.slice(0, 75)}…` : title}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '22px', color: '#cbd5e1' }}>
            <span>By {tipsterName}</span>
            {winRate ? <span style={{ color: '#34d399', fontWeight: 700 }}>· {winRate}</span> : null}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgba(255,255,255,0.14)',
            paddingTop: '26px',
          }}
        >
          <div style={{ display: 'flex', gap: '40px' }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '15px', color: '#9ca3af', textTransform: 'uppercase' }}>Total Odds</span>
              <span style={{ fontSize: '36px', fontWeight: 800, color: '#34d399' }}>{oddsText}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '15px', color: '#9ca3af', textTransform: 'uppercase' }}>Price</span>
              <span style={{ fontSize: '36px', fontWeight: 800, color: '#fbbf24' }}>{priceText}</span>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span style={{ fontSize: '18px', fontWeight: 600, color: '#e5e7eb' }}>betrollover.com</span>
            <span style={{ fontSize: '15px', color: '#9ca3af' }}>Paid picks that lose are refunded to your wallet · 18+</span>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
