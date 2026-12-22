'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT, useLanguage } from '@/context/LanguageContext';
import { useCurrency } from '@/context/CurrencyContext';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAppFeedback } from '@/components/feedback/AppFeedback';

type Period = 'daily' | 'weekly' | 'monthly';
type Limits = Record<Period, number | null>;
type RgState = {
  limits: Limits;
  pending: { limits: Limits; effectiveAt: string } | null;
  spent: Record<Period, number>;
  selfExcludedUntil: string | null;
  selfExclusionOptions: number[];
};

const PERIODS: Period[] = ['daily', 'weekly', 'monthly'];

function authHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export function SpendingLimitsSection() {
  const t = useT();
  const { lang } = useLanguage();
  const { askConfirm } = useAppFeedback();
  const { formatGhs } = useCurrency();
  const [state, setState] = useState<RgState | null>(null);
  const [draft, setDraft] = useState<Record<Period, string>>({ daily: '', weekly: '', monthly: '' });
  const [breakDays, setBreakDays] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = (data: RgState) => {
    setState(data);
    setDraft({
      daily: data.limits.daily?.toString() ?? '',
      weekly: data.limits.weekly?.toString() ?? '',
      monthly: data.limits.monthly?.toString() ?? '',
    });
  };

  const load = useCallback(async () => {
    const res = await fetch(`${getApiUrl()}/responsible-gambling/me`, { headers: authHeaders() }).catch(() => null);
    if (res?.ok) apply(await res.json());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (path: string, method: 'PUT' | 'POST', body: object, okText: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/responsible-gambling/${path}`, { method, headers: authHeaders(), body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ ok: false, text: getApiErrorMessage(data, t('profile.twofa_failed')) });
        return;
      }
      apply(data);
      setMsg({ ok: true, text: okText });
    } finally {
      setBusy(false);
    }
  };

  const saveLimits = (e: React.FormEvent) => {
    e.preventDefault();
    const body = Object.fromEntries(PERIODS.map((p) => [p, draft[p].trim() === '' ? null : Number(draft[p])]));
    void send('limits', 'PUT', body, t('rg.limits_saved'));
  };

  const takeBreak = async () => {
    if (!breakDays) return;
    if (!(await askConfirm({ message: t('rg.break_confirm', { days: String(breakDays) }), tone: 'danger' }))) return;
    void send('self-exclude', 'POST', { days: breakDays }, t('rg.break_started'));
  };

  const fmtDate = (iso: string) => new Date(iso).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  if (!state) return null;

  return (
    <section id="spending-limits" className="ios-grouped-section p-5 min-w-0 scroll-mt-24">
      <h2 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">{t('rg.title')}</h2>
      <p className="text-sm text-[var(--text-muted)] mb-4">{t('rg.desc')}</p>

      {state.selfExcludedUntil && (
        <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
          {t('rg.on_break', { date: fmtDate(state.selfExcludedUntil) })}
        </p>
      )}

      <form onSubmit={saveLimits} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          {PERIODS.map((p) => (
            <div key={p} className="min-w-0">
              <Input
                label={t(`rg.limit_${p}`)}
                type="number"
                min={1}
                step={0.01}
                inputMode="decimal"
                value={draft[p]}
                onChange={(e) => setDraft((d) => ({ ...d, [p]: e.target.value }))}
                placeholder={t('rg.no_limit')}
              />
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t('rg.spent', { amount: formatGhs(state.spent[p]) })}
              </p>
            </div>
          ))}
        </div>
        {state.pending && (
          <p className="text-xs text-[var(--text-muted)]">
            {t('rg.pending', { date: fmtDate(state.pending.effectiveAt) })}
          </p>
        )}
        <p className="text-xs text-[var(--text-muted)]">{t('rg.limit_rules')}</p>
        <Button type="submit" size="md" disabled={busy}>{t('rg.save_limits')}</Button>
      </form>

      <div className="mt-6 pt-5 border-t border-[var(--separator)] space-y-3">
        <p className="font-semibold text-sm text-[var(--text)]">{t('rg.break_title')}</p>
        <p className="text-sm text-[var(--text-muted)]">{t('rg.break_desc')}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('rg.break_title')}>
          {state.selfExclusionOptions.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setBreakDays(d)}
              className={`min-h-[36px] rounded-[var(--radius-xs)] border px-3 text-xs font-semibold transition-colors ${
                breakDays === d
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                  : 'border-[var(--separator)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--primary)]/50'
              }`}
            >
              {t(d === 1 ? 'rg.break_1' : 'rg.break_days', { days: String(d) })}
            </button>
          ))}
        </div>
        <Button type="button" size="md" variant="secondary" disabled={busy || !breakDays} onClick={takeBreak}>
          {t('rg.break_start')}
        </Button>
      </div>

      {msg && <p className={`mt-3 text-sm ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--destructive)]'}`}>{msg.text}</p>}
    </section>
  );
}
