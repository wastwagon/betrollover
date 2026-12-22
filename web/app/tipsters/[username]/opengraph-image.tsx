import { ImageResponse } from 'next/og';
import { getLocale, serverT } from '@/lib/i18n';
import { fetchTipsterProfileForSeo } from '@/lib/seo/public-content';
import { formatRoiPercent } from '@/lib/tipster-profit';

export const runtime = 'nodejs';
export const alt = 'BetRollover Verified Tipster Record';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function TipsterOpenGraphImage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const locale = await getLocale();
  const result = await fetchTipsterProfileForSeo(username);
  const tip = result.state === 'found' ? result.data.tipster : null;

  const displayName = tip?.display_name || `@${username}`;
  const handle = `@${tip?.username || username}`;
  const winRate = tip ? `${Number(tip.win_rate || 0).toFixed(1)}%` : '—';
  const roiNum = tip ? Number(tip.roi || 0) : 0;
  const roiText = tip ? formatRoiPercent(roiNum) : '—';
  const settledCount = tip ? String(tip.total_predictions ?? 0) : '—';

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
              <span style={{ fontSize: '15px', color: '#9ca3af' }}>
                {serverT('seo.og_tipster_brand_sub', locale)}
              </span>
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              padding: '10px 20px',
              borderRadius: '999px',
              background: 'rgba(16, 185, 129, 0.18)',
              border: '1px solid rgba(52, 211, 153, 0.4)',
              color: '#34d399',
              fontSize: '17px',
              fontWeight: 700,
            }}
          >
            {serverT('seo.og_tipster_badge', locale)}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '56px', fontWeight: 800, letterSpacing: '-0.025em', color: '#ffffff' }}>
            {displayName}
          </div>
          <div style={{ fontSize: '26px', color: '#34d399', fontWeight: 600 }}>{handle}</div>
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
          <div style={{ display: 'flex', gap: '48px' }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '15px', color: '#9ca3af', textTransform: 'uppercase' }}>
                {serverT('seo.og_tipster_win_rate', locale)}
              </span>
              <span style={{ fontSize: '36px', fontWeight: 800, color: '#ffffff' }}>{winRate}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '15px', color: '#9ca3af', textTransform: 'uppercase' }}>
                {serverT('seo.og_tipster_profit', locale)}
              </span>
              <span style={{ fontSize: '36px', fontWeight: 800, color: roiNum >= 0 ? '#34d399' : '#f87171' }}>
                {roiText}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '15px', color: '#9ca3af', textTransform: 'uppercase' }}>
                {serverT('seo.og_tipster_settled', locale)}
              </span>
              <span style={{ fontSize: '36px', fontWeight: 800, color: '#fbbf24' }}>{settledCount}</span>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span style={{ fontSize: '18px', fontWeight: 600, color: '#e5e7eb' }}>betrollover.com</span>
            <span style={{ fontSize: '15px', color: '#9ca3af' }}>
              {serverT('seo.og_tipster_footer', locale)}
            </span>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
