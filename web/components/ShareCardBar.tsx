'use client';

import { useLanguage } from '@/context/LanguageContext';
import { useAppFeedback } from '@/components/feedback/AppFeedback';
import { trackEvent } from '@/lib/analytics';

interface ShareCardBarProps {
  /** Relative or absolute URL to share. */
  path: string;
  /** Short message shown before the URL on WhatsApp / Telegram. */
  shareText: string;
  /** Analytics context label (e.g. 'tipster_profile', 'rollover_board'). */
  source: string;
  compact?: boolean;
}

export function ShareCardBar({ path, shareText, source, compact = false }: ShareCardBarProps) {
  const { lang } = useLanguage();
  const { notify } = useAppFeedback();
  const isFr = lang === 'fr';

  const resolveUrl = () => {
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    if (typeof window !== 'undefined') {
      const prefix = isFr && !path.startsWith('/fr') ? '/fr' : '';
      return `${window.location.origin}${prefix}${path.startsWith('/') ? path : `/${path}`}`;
    }
    return path;
  };

  const handleWhatsApp = () => {
    const url = resolveUrl();
    trackEvent('share_click', { channel: 'whatsapp', source });
    window.open(`https://wa.me/?text=${encodeURIComponent(`${shareText} ${url}`)}`, '_blank', 'noopener,noreferrer');
  };

  const handleTelegram = () => {
    const url = resolveUrl();
    trackEvent('share_click', { channel: 'telegram', source });
    window.open(
      `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const handleCopy = async () => {
    const url = resolveUrl();
    trackEvent('share_click', { channel: 'copy', source });
    try {
      await navigator.clipboard.writeText(url);
      notify(isFr ? 'Lien copié !' : 'Link copied!', 'success');
    } catch {
      notify(isFr ? 'Impossible de copier le lien.' : 'Could not copy link.', 'error');
    }
  };

  const btnCls = compact
    ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-xs)] text-[11px] font-semibold border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--bg-warm)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer'
    : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-semibold border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--bg-warm)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer';

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={isFr ? 'Partager' : 'Share'}>
      <button type="button" onClick={handleWhatsApp} className={btnCls}>
        <span>WhatsApp</span>
      </button>
      <button type="button" onClick={handleTelegram} className={btnCls}>
        <span>Telegram</span>
      </button>
      <button type="button" onClick={handleCopy} className={btnCls}>
        <span>{isFr ? 'Copier le lien' : 'Copy link'}</span>
      </button>
    </div>
  );
}
