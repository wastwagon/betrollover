'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/context/LanguageContext';
import {
  deleteMarketplaceSavedFilter,
  listMarketplaceSavedFilters,
  saveMarketplaceFilter,
  type MarketplaceSavedFilter,
} from '@/lib/marketplace-saved-filters';

type MarketplaceSavedFiltersBarProps = {
  current: Omit<MarketplaceSavedFilter, 'id' | 'createdAt' | 'name'>;
  hasActiveFilters: boolean;
  onApply: (filter: MarketplaceSavedFilter) => void;
};

export function MarketplaceSavedFiltersBar({
  current,
  hasActiveFilters,
  onApply,
}: MarketplaceSavedFiltersBarProps) {
  const t = useT();
  const [saved, setSaved] = useState<MarketplaceSavedFilter[]>([]);
  const [naming, setNaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSaved(listMarketplaceSavedFilters());
  }, []);

  useEffect(() => {
    if (naming) {
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [naming]);

  const commitSave = () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    setSaved(saveMarketplaceFilter({ ...current, name: trimmed }));
    setDraftName('');
    setNaming(false);
  };

  if (!hasActiveFilters && saved.length === 0) return null;

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 min-w-0">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] shrink-0">
        {t('marketplace.saved_filters')}
      </span>
      {saved.map((f) => (
        <span
          key={f.id}
          className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--border)] bg-[var(--card)] pl-2.5 pr-1 py-1 text-xs text-[var(--text)]"
        >
          <button
            type="button"
            onClick={() => onApply(f)}
            className="font-medium hover:text-[var(--primary)] touch-target max-w-[9rem] truncate"
            title={f.name}
          >
            {f.name}
          </button>
          <button
            type="button"
            onClick={() => setSaved(deleteMarketplaceSavedFilter(f.id))}
            className="touch-target rounded-sm px-1.5 text-[var(--text-muted)] hover:text-red-600"
            aria-label={t('marketplace.saved_filters_delete')}
          >
            ×
          </button>
        </span>
      ))}
      {hasActiveFilters ? (
        naming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitSave();
            }}
            className="inline-flex items-center gap-1.5"
          >
            <input
              ref={inputRef}
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setNaming(false);
                  setDraftName('');
                }
              }}
              placeholder={t('marketplace.saved_filters_prompt')}
              aria-label={t('marketplace.saved_filters_prompt')}
              maxLength={40}
              className="h-8 w-40 rounded-[var(--radius-xs)] border border-[var(--primary)] bg-[var(--card)] px-3 text-xs text-[var(--text)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draftName.trim()}
              className="h-8 rounded-[var(--radius-xs)] bg-[var(--primary)] px-3 text-xs font-semibold text-white disabled:opacity-40"
            >
              {t('common.save')}
            </button>
            <button
              type="button"
              onClick={() => {
                setNaming(false);
                setDraftName('');
              }}
              className="h-8 rounded-[var(--radius-xs)] px-2 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label={t('common.cancel')}
            >
              ×
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setNaming(true)}
            className="touch-target rounded-[var(--radius-xs)] border border-dashed border-[var(--primary)]/50 px-3 py-1 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--primary)]/10"
          >
            {t('marketplace.saved_filters_save')}
          </button>
        )
      ) : null}
    </div>
  );
}
