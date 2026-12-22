'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useCurrency } from '@/context/CurrencyContext';
import { BASE_CURRENCY, CURRENCIES, formatAmount } from '@/lib/currency';
import { intlLocaleForLanguage } from '@/lib/intl-locale';
import { localizeHref } from '@/lib/locale-path';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { PageHeader } from '@/components/PageHeader';
import { AppFooter } from '@/components/AppFooter';
import { AdSlot } from '@/components/AdSlot';
import { useLanguage } from '@/context/LanguageContext';

export default function ConverterPage() {
  const { t, lang } = useLanguage();
  const { rates, currency: selected } = useCurrency();
  const [amount, setAmount] = useState('25');

  const ghs = parseFloat(amount) || 0;
  const rateFormatter = new Intl.NumberFormat(intlLocaleForLanguage(lang), { maximumSignificantDigits: 4 });
  const currencyNames =
    typeof Intl.DisplayNames === 'function'
      ? new Intl.DisplayNames([intlLocaleForLanguage(lang)], { type: 'currency' })
      : null;

  const rows = CURRENCIES.filter((c) => c.code !== BASE_CURRENCY)
    .map((c) => {
      const rate = rates[c.code] ?? 0;
      return { ...c, rate, converted: rate > 0 && ghs > 0 ? formatAmount(ghs, c.code, rates, { lang }).primary : '—' };
    })
    .sort((a, b) => Number(b.code === selected.code) - Number(a.code === selected.code));

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] w-full min-w-0 max-w-full overflow-x-hidden">
      <UnifiedHeader />

      <main className="section-ux-page flex-1 w-full min-w-0">
        <PageHeader
          label={t('tools.badge')}
          title={t('tools.converter_title')}
          tagline={t('tools.converter_tagline')}
        />

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 mb-6">
          <Link
            href={localizeHref('/', lang)}
            className="inline-flex justify-center items-center gap-2 px-4 py-2 rounded-[var(--radius-sm)] border border-[var(--separator)] bg-[var(--card)] text-sm font-medium text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] transition-colors w-full sm:w-auto"
          >
            {t('nav.home')}
          </Link>
          <Link
            href={localizeHref('/wallet', lang)}
            className="inline-flex justify-center items-center gap-2 px-4 py-2 rounded-[var(--radius-sm)] border border-[var(--separator)] bg-[var(--card)] text-sm font-medium text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] transition-colors w-full sm:w-auto"
          >
            {t('nav.wallet')}
          </Link>
        </div>

        <div className="mb-6">
          <AdSlot zoneSlug="tools-converter-full" fullWidth className="w-full max-w-3xl" />
        </div>

        {/* Input */}
        <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-6 mb-6 shadow-sm">
          <label className="block text-sm font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-wider">
            {t('tools.converter_amount_label')}
          </label>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
            <span className="text-3xl font-bold text-[var(--primary)] flex-shrink-0">GHS</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="flex-1 min-w-0 text-2xl sm:text-3xl font-bold bg-transparent outline-none text-[var(--text)] border-b-2 border-[var(--primary)] pb-1"
              placeholder="0.00"
            />
          </div>
        </div>

        {/* Results */}
        <div className="space-y-2">
          {rows.map((c) => (
            <div
              key={c.code}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-xl border border-[var(--separator)] bg-[var(--card)] hover:border-[var(--primary)] transition-colors min-w-0"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-2xl">{c.flag}</span>
                <div>
                  <p className="font-semibold text-sm">{lang === 'fr' ? currencyNames?.of(c.code) ?? c.name : c.name}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {t('tools.converter_rate_line', { rate: c.rate > 0 ? rateFormatter.format(c.rate) : '—', code: c.code })}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xl font-bold text-[var(--primary)] tabular-nums">{c.converted}</p>
                <p className="text-xs text-[var(--text-muted)]">{c.code}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Disclaimer */}
        <div className="mt-8 p-4 bg-[var(--accent-light)] border border-[var(--accent)]/30 rounded-xl text-sm text-[var(--text)]">
          <p className="font-semibold mb-1">{t('tools.converter_reference_title')}</p>
          <p>{t('tools.converter_reference_body')}</p>
        </div>
      </main>

      <AppFooter />
    </div>
  );
}
