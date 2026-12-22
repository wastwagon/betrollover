'use client';

import { LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING } from '@betrollover/shared-types';
import { useT } from '@/context/LanguageContext';

export type TipsterReviewSnippet = {
  id: number;
  rating: number;
  comment: string | null;
  reviewer?: { displayName?: string | null } | null;
};

type TipsterTrustStripProps = {
  settledCount: number;
  avgOdds?: number | null;
  avgRating?: number | null;
  reviewCount?: number | null;
  reviews?: TipsterReviewSnippet[];
  /** Optional 1–5 star counts for histogram (keys 1..5). */
  ratingHistogram?: Partial<Record<1 | 2 | 3 | 4 | 5, number>> | null;
  compact?: boolean;
  className?: string;
};

function Stars({ avg }: { avg: number }) {
  const rounded = Math.round(avg);
  return (
    <span className="flex" aria-hidden>
      {[1, 2, 3, 4, 5].map((s) => (
        <span key={s} className={`text-sm ${s <= rounded ? 'text-[var(--accent)]' : 'text-[var(--separator)]'}`}>
          ★
        </span>
      ))}
    </span>
  );
}

/** Settled sample size + ratings — Tipstrr-style trust near tipster numbers. */
export function TipsterTrustStrip({
  settledCount,
  avgOdds,
  avgRating,
  reviewCount,
  reviews = [],
  ratingHistogram = null,
  compact = false,
  className = '',
}: TipsterTrustStripProps) {
  const t = useT();
  const hasRating = avgRating != null && (reviewCount ?? 0) > 0;
  const snippets = reviews.filter((r) => r.comment?.trim()).slice(0, compact ? 1 : 3);
  const earlySample =
    settledCount > 0 && settledCount < LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING;

  const histTotal =
    ratingHistogram != null
      ? [1, 2, 3, 4, 5].reduce((s, star) => s + (ratingHistogram[star as 1 | 2 | 3 | 4 | 5] ?? 0), 0)
      : 0;

  if (settledCount <= 0 && !hasRating && snippets.length === 0 && !(avgOdds && avgOdds > 0)) {
    return null;
  }

  return (
    <div className={`min-w-0 ${className}`}>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${compact ? 'text-[11px]' : 'text-xs'}`}>
        {settledCount > 0 ? (
          <span className="inline-flex items-center rounded-[var(--radius-xs)] bg-[var(--fill-secondary)] px-2 py-1 font-semibold text-[var(--text)] tabular-nums">
            {t('tipster.settled', { n: String(settledCount) })}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-[var(--radius-xs)] bg-[var(--fill-secondary)] px-2 py-1 font-medium text-[var(--text-muted)]">
            {t('tipster.stats_update')}
          </span>
        )}
        {earlySample ? (
          <span
            className="inline-flex items-center rounded-[var(--radius-xs)] bg-[var(--accent-light)] px-2 py-1 font-semibold text-[var(--accent)]"
            title={t('tipster.early_sample_hint', {
              n: String(LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING),
            })}
          >
            {t('tipster.early_sample')}
          </span>
        ) : null}
        {avgOdds != null && avgOdds > 0 ? (
          <span className="text-[var(--text-muted)] tabular-nums">
            {t('tipster.avg_odds')} {Number(avgOdds).toFixed(2)}
          </span>
        ) : null}
        {hasRating ? (
          <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
            <Stars avg={avgRating!} />
            <span className="font-semibold tabular-nums text-[var(--accent)]">
              {Number(avgRating).toFixed(1)}
            </span>
            <span className="text-[var(--text-muted)]">
              ({reviewCount} {(reviewCount ?? 0) !== 1 ? t('tipster.reviews') : t('tipster.review')})
            </span>
          </span>
        ) : null}
      </div>

      {!compact && earlySample ? (
        <p className="mt-1.5 text-[11px] text-[var(--accent)] leading-snug">
          {t('tipster.early_sample_hint', {
            n: String(LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING),
          })}
        </p>
      ) : null}

      {!compact && histTotal > 0 ? (
        <div className="mt-3 space-y-1" aria-label={t('tipster.rating_histogram')}>
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const count = ratingHistogram?.[star] ?? 0;
            const pct = histTotal > 0 ? (count / histTotal) * 100 : 0;
            return (
              <div key={star} className="flex items-center gap-2 text-[11px]">
                <span className="w-6 tabular-nums text-[var(--text-muted)] shrink-0">{star}★</span>
                <div className="flex-1 h-1.5 rounded-full bg-[var(--fill-secondary)] overflow-hidden min-w-0">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-6 text-right tabular-nums text-[var(--text-muted)] shrink-0">{count}</span>
              </div>
            );
          })}
        </div>
      ) : null}

      {!compact && snippets.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {snippets.map((r) => (
            <li
              key={r.id}
              className="rounded-xl border border-[var(--separator)] bg-[var(--card)] px-3 py-2.5"
            >
              <div className="flex items-center gap-1.5 mb-1">
                <Stars avg={r.rating} />
                {r.reviewer?.displayName ? (
                  <span className="text-[11px] font-medium text-[var(--text-muted)] truncate">
                    {r.reviewer.displayName}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-[var(--text)] leading-relaxed line-clamp-3">{r.comment}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
