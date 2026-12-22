'use client';

import { useT } from '@/context/LanguageContext';
import { Badge, type BadgeTone } from '@/components/ui/Badge';

/**
 * Platform-operated tipsters (classic AI + Acca Desk). Public label is always "AI tipster".
 */
export function AiTipsterBadge({
  className = '',
  tone = 'ai',
  tipsterType: _tipsterType,
}: {
  className?: string;
  tone?: BadgeTone;
  tipsterType?: string | null;
}) {
  const t = useT();
  return (
    <Badge
      tone={tone}
      className={className}
      title={t('tipster.ai_badge_title')}
      aria-label={t('tipster.ai_badge_aria')}
    >
      {t('tipster.ai_badge')}
    </Badge>
  );
}
