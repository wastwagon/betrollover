'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { DashboardShell } from '@/components/DashboardShell';
import { PageHeader } from '@/components/PageHeader';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { SuccessToast } from '@/components/SuccessToast';
import { useToast } from '@/hooks/useToast';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { useLanguage, useT } from '@/context/LanguageContext';
import { localizeHref } from '@/lib/locale-path';
import { useCurrency } from '@/context/CurrencyContext';
import { Money } from '@/components/Money';
import { fetchSellingThresholds, SELLING_THRESHOLDS_FALLBACK, type SellingThresholds } from '@/lib/selling-thresholds';
import { Button } from '@/components/ui/Button';
import { Input, Field, fieldControlClassName } from '@/components/ui/Input';
import { useAppFeedback } from '@/components/feedback/AppFeedback';

interface SubscriptionPackage {
  id: number;
  name: string;
  price: number;
  durationDays: number;
  status: string;
  includedSlipsPerPeriod?: number | null;
}

export default function SubscriptionPackagesPage() {
  const { notify, askConfirm } = useAppFeedback();
  const router = useRouter();
  const t = useT();
  const { lang } = useLanguage();
  const { format, currency } = useCurrency();
  const [packages, setPackages] = useState<SubscriptionPackage[]>([]);
  const [thresholds, setThresholds] = useState<SellingThresholds>(SELLING_THRESHOLDS_FALLBACK);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const { showSuccess, clearSuccess, success: toastSuccess } = useToast();
  const [form, setForm] = useState({
    name: '',
    price: '',
    durationDays: '30',
  });

  useEffect(() => {
    void fetchSellingThresholds().then(setThresholds);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login?redirect=/dashboard/subscription-packages');
      return;
    }
    fetch(`${getApiUrl()}/users/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        if (!r.ok || r.status === 401) {
          router.push('/login?redirect=/dashboard/subscription-packages');
          return null;
        }
        return r.json();
      })
      .then((user) => {
        if (!user?.id) return;
        return fetch(`${getApiUrl()}/subscriptions/packages?tipsterId=${user.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      })
      .then((r) => (r?.ok ? r.json() : []))
      .then((arr) => setPackages(Array.isArray(arr) ? arr : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [router]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem('token');
    if (!token) return;
    const price = parseFloat(form.price);
    const durationDays = parseInt(form.durationDays, 10) || 30;
    if (!form.name.trim() || isNaN(price) || price <= 0) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${getApiUrl()}/subscriptions/packages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: form.name.trim(),
          price,
          durationDays,
        }),
      });
      if (res.ok) {
        const pkg = await res.json();
        setPackages((prev) => [pkg, ...prev]);
        setForm({ name: '', price: '', durationDays: '30' });
        showSuccess(t('vip_pkg.created'));
      } else {
        const err = await res.json().catch(() => ({}));
        notify.error(getApiErrorMessage(err, t('vip_pkg.create_failed')));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <DashboardShell>
        <div className="section-ux-dashboard-shell">
          <LoadingSkeleton count={2} variant="list" />
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell>
      {toastSuccess ? <SuccessToast message={toastSuccess} onClose={clearSuccess} /> : null}
      <div className="section-ux-dashboard-shell">
        <Link href={localizeHref('/dashboard', lang)} className="inline-block text-sm text-[var(--primary)] hover:underline mb-4">
          {t('vip_pkg.back_dashboard')}
        </Link>
        <PageHeader
          label={t('vip_pkg.label')}
          title={t('vip_pkg.title')}
          tagline={t('subscriptions.seller_package_tagline')}
        />
        <p className="text-sm text-[var(--text-muted)] mb-4 max-w-xl border border-amber-200/80 bg-amber-50/50 dark:bg-amber-950/20 rounded-xl px-4 py-3 leading-relaxed">
          {t('subscriptions.vip_create_eligibility', {
            minRoi: String(thresholds.minimumROI),
            minWr: String(thresholds.minimumWinRate),
          })}
        </p>
        <p className="text-sm text-[var(--text-muted)] mb-4 max-w-xl leading-relaxed">
          {t('subscriptions.seller_package_rules')}
        </p>
        <p className="text-sm text-[var(--text-muted)] mb-4 max-w-xl">
          {t('subscriptions.period_end_split')}
        </p>

        {packages.length > 0 && (
          <p className="text-sm text-[var(--text-muted)] mb-4 max-w-xl">
            {t('vip_pkg.one_active')}
          </p>
        )}

        {packages.length === 0 && (
        <form onSubmit={handleCreate} className="rounded-[var(--radius)] p-6 mb-8 border border-[var(--separator)] bg-[var(--card)] max-w-xl w-full min-w-0">
          <h3 className="font-semibold text-[var(--text)] mb-4">{t('vip_pkg.new_package')}</h3>
          <div className="space-y-4">
            <Input
              id="vip-package-name"
              label={t('vip_pkg.name_label')}
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={t('vip_pkg.name_placeholder')}
              required
              aria-required="true"
            />
            <Input
              id="vip-package-price"
              label={t('create_pick.price_label')}
              hint={
                currency.code !== 'GHS' && Number(form.price) > 0
                  ? t('currency.approx_hint', { amount: format(Number(form.price)).primary, code: currency.code })
                  : undefined
              }
              type="number"
              step="0.01"
              min="0"
              value={form.price}
              onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
              placeholder="0"
              required
              aria-required="true"
            />
            <Field label={t('vip_pkg.duration_label')} htmlFor="vip-package-duration">
              <select
                id="vip-package-duration"
                value={form.durationDays}
                onChange={(e) => setForm((f) => ({ ...f, durationDays: e.target.value }))}
                className={fieldControlClassName()}
                required
                aria-required="true"
              >
                {['7', '30', '90', '365'].map((d) => (
                  <option key={d} value={d}>{t('buy.days_unit', { days: d })}</option>
                ))}
              </select>
            </Field>
            <Button type="submit" disabled={submitting} fullWidth>
              {submitting ? t('vip_pkg.creating') : t('vip_pkg.create')}
            </Button>
          </div>
        </form>
        )}

        <section>
          <h3 className="font-semibold text-[var(--text)] mb-4">{t('vip_pkg.your_packages')}</h3>
          {packages.length === 0 ? (
            <p className="text-[var(--text-muted)]">{t('vip_pkg.none_yet')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="rounded-xl p-4 border border-[var(--border)] bg-[var(--card)]"
                >
                  <h4 className="font-semibold text-[var(--text)]">{pkg.name}</h4>
                  <p className="text-lg font-bold text-[var(--primary)]"><Money ghs={pkg.price} />{t('vip_pkg.per_days', { days: String(pkg.durationDays) })}</p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    {t('subscriptions.cadence_tipster', {
                      n: String(pkg.includedSlipsPerPeriod ?? 2),
                      days: String(pkg.durationDays),
                    })}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">{t('subscriptions.period_end_split')}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
