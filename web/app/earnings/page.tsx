'use client';

import { useCallback, useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useLanguage, useT, type SupportedLanguage } from '@/context/LanguageContext';
import { intlLocaleForLanguage } from '@/lib/intl-locale';
import { useCurrency } from '@/context/CurrencyContext';
import { Money } from '@/components/Money';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { PageHeader } from '@/components/PageHeader';
import { AdSlot } from '@/components/AdSlot';
import { getApiUrl } from '@/lib/site-config';
import { PullToRefresh } from '@/components/ios/PullToRefresh';
import { buttonClassName } from '@/components/ui/Button';
import { IconShield } from '@/components/ios/icons';
import { RESULT_CHIP, OUTCOME_TEXT } from '@/lib/result-chip';
import { SegmentedControl } from '@/components/ios/SegmentedControl';

// Load chart lazily — avoids SSR issues with recharts
const AreaChart    = dynamic(() => import('recharts').then(m => m.AreaChart), { ssr: false });
const Area         = dynamic(() => import('recharts').then(m => m.Area), { ssr: false });
const XAxis        = dynamic(() => import('recharts').then(m => m.XAxis), { ssr: false });
const YAxis        = dynamic(() => import('recharts').then(m => m.YAxis), { ssr: false });
const CartesianGrid = dynamic(() => import('recharts').then(m => m.CartesianGrid), { ssr: false });
const Tooltip      = dynamic(() => import('recharts').then(m => m.Tooltip), { ssr: false });
const ResponsiveContainer = dynamic(() => import('recharts').then(m => m.ResponsiveContainer), { ssr: false });

// ─── Types ─────────────────────────────────────────────────────────────────────
interface WalletTransaction {
  id: number;
  type: string;
  amount: string | number;
  currency?: string;
  status: string;
  reference?: string | null;
  description?: string | null;
  createdAt: string;
}

interface PublishedPick {
  id: number;
  title: string;
  sport?: string;
  price: number;
  totalOdds: number;
  totalPicks: number;
  result?: string;
  status?: string;
  purchaseCount?: number;
  createdAt?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const TX_TYPE_KEYS: Record<string, string> = {
  payout:     'earnings.tx_pick_won',
  commission: 'earnings.tx_platform_fee',
  refund:     'earnings.tx_escrow_refund',
  deposit:    'earnings.tx_deposit',
  withdrawal: 'earnings.tx_withdrawal',
  purchase:   'earnings.tx_purchase',
  credit:     'wallet.credit',
  adjustment: 'earnings.tx_admin_adjustment',
};

const TX_COLOR: Record<string, string> = {
  payout:     OUTCOME_TEXT.positive,
  commission: 'text-[var(--accent)]',
  refund:     'text-[var(--accent)]',
  deposit:    'text-[var(--primary)]',
  withdrawal: OUTCOME_TEXT.negative,
  purchase:   OUTCOME_TEXT.muted,
  credit:     'text-[var(--primary)]',
  adjustment: OUTCOME_TEXT.negative,
};

const RESULT_STYLE: Record<string, string> = {
  won:     RESULT_CHIP.won,
  lost:    RESULT_CHIP.lost,
  pending: RESULT_CHIP.pending,
  void:    RESULT_CHIP.void,
};

function sportInitial(sport?: string) {
  return (sport?.trim().charAt(0) || 'P').toUpperCase();
}

function formatDate(s: string, lang: SupportedLanguage) {
  return new Date(s).toLocaleDateString(intlLocaleForLanguage(lang), { day: 'numeric', month: 'short', year: 'numeric' });
}
function formatMonth(s: string, lang: SupportedLanguage) {
  return new Date(s).toLocaleDateString(intlLocaleForLanguage(lang), { month: 'short', year: '2-digit' });
}

const TX_STATUS_KEYS: Record<string, string> = {
  pending: 'wallet.status_pending',
  processing: 'wallet.status_processing',
  completed: 'wallet.status_completed',
  failed: 'wallet.status_failed',
  rejected: 'wallet.status_rejected',
  cancelled: 'wallet.status_cancelled',
};

// ─── Page ──────────────────────────────────────────────────────────────────────
export default function EarningsPage() {
  const router = useRouter();
  const t = useT();
  const { lang } = useLanguage();
  const { format, currency, rates } = useCurrency();
  const money = (ghs: number) => format(ghs).primary;
  const chartRate = currency.code === 'GHS' ? 1 : rates[currency.code] ?? 1;

  const [balance, setBalance] = useState<number | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [publishedPicks, setPublishedPicks] = useState<PublishedPick[]>([]);
  const [loading, setLoading] = useState(true);
  const [txFilter, setTxFilter] = useState<'all' | 'payout' | 'commission' | 'withdrawal'>('all');

  const [reviewSummary, setReviewSummary] = useState<{ avg: number; total: number } | null>(null);

  const loadEarnings = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login?redirect=/earnings');
      return;
    }
    const h = { Authorization: `Bearer ${token}` };
    let userId: number | null = null;
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      userId = payload.sub ?? null;
    } catch {
      /* ignore */
    }
    try {
      const [balData, txData, picksPayload, revData] = await Promise.all([
        fetch(`${getApiUrl()}/wallet/balance`, { headers: h }).then((r) => (r.ok ? r.json() : null)),
        fetch(`${getApiUrl()}/wallet/transactions?limit=100`, { headers: h }).then((r) => (r.ok ? r.json() : [])),
        fetch(`${getApiUrl()}/accumulators/my`, { headers: h }).then((r) => (r.ok ? r.json() : [])),
        userId
          ? fetch(`${getApiUrl()}/reviews/tipster/${userId}?limit=1`).then((r) => (r.ok ? r.json() : null))
          : Promise.resolve(null),
      ]);
      if (balData) setBalance(Number(balData.balance));
      setTransactions(Array.isArray(txData) ? txData : (txData?.items ?? []));
      setPublishedPicks(Array.isArray(picksPayload) ? picksPayload : (picksPayload?.items ?? []));
      if (revData?.total > 0) setReviewSummary({ avg: revData.avg, total: revData.total });
    } catch {
      /* noop */
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadEarnings();
  }, [loadEarnings]);

  // Net payouts credited to wallet (after commission deduction)
  const totalEarned = useMemo(() =>
    transactions.filter(t => t.type === 'payout' && t.status !== 'failed')
      .reduce((s, t) => s + Number(t.amount), 0),
    [transactions]
  );

  // Real platform commission only (pick settlement rows use reference commission-pick-*)
  const totalCommissionDeducted = useMemo(() =>
    transactions.filter(
      t =>
        t.type === 'commission' &&
        t.status === 'completed' &&
        (t.reference?.startsWith('commission-') ?? false),
    )
      .reduce((s, t) => s + Number(t.amount), 0),
    [transactions]
  );

  // Gross = net payouts + commission already deducted
  const totalGross = useMemo(() => totalEarned + totalCommissionDeducted, [totalEarned, totalCommissionDeducted]);

  const totalWithdrawn = useMemo(() =>
    transactions.filter(t => t.type === 'withdrawal' && t.status === 'completed')
      .reduce((s, t) => s + Number(t.amount), 0),
    [transactions]
  );

  const pendingWithdrawal = useMemo(() =>
    transactions.filter(t => t.type === 'withdrawal' && (t.status === 'pending' || t.status === 'processing'))
      .reduce((s, t) => s + Number(t.amount), 0),
    [transactions]
  );

  // Monthly earnings chart data (last 6 months from payout txns)
  const chartData = useMemo(() => {
    const monthMap = new Map<string, number>();
    transactions
      .filter(t => t.type === 'payout')
      .forEach(t => {
        const key = formatMonth(t.createdAt, lang);
        monthMap.set(key, (monthMap.get(key) ?? 0) + Number(t.amount));
      });
    return Array.from(monthMap.entries())
      .slice(-6)
      .map(([month, earned]) => ({ month, earned: Number(earned.toFixed(2)) }));
  }, [transactions, lang]);

  // Pick revenue breakdown
  const topRevenuePicks = useMemo(() =>
    publishedPicks
      .filter(c => Number(c.price) > 0 && (c.purchaseCount ?? 0) > 0)
      .sort((a, b) => (b.purchaseCount ?? 0) * Number(b.price) - (a.purchaseCount ?? 0) * Number(a.price))
      .slice(0, 10),
    [publishedPicks]
  );

  const filteredTx = useMemo(() => {
    if (txFilter === 'payout') return transactions.filter(t => t.type === 'payout');
    if (txFilter === 'commission')
      return transactions.filter(t => t.type === 'commission' && (t.reference?.startsWith('commission-') ?? false));
    if (txFilter === 'withdrawal') return transactions.filter(t => t.type === 'withdrawal');
    return transactions;
  }, [transactions, txFilter]);

  // Build a commission lookup by pick reference (e.g. "pick-42") for inline display
  const commissionByRef = useMemo(() => {
    const map = new Map<string, number>();
    transactions
      .filter(t => t.type === 'commission' && t.reference?.startsWith('commission-'))
      .forEach(t => {
        // reference = "commission-pick-42" → base pick ref = "pick-42"
        const pickRef = t.reference!.replace(/^commission-/, '');
        map.set(pickRef, Number(t.amount));
      });
    return map;
  }, [transactions]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full">
        <UnifiedHeader />
        <main className="section-ux-page space-y-6 w-full min-w-0 max-w-full">
          {[1,2,3].map(i => <div key={i} className="h-32 rounded-2xl skeleton bg-[var(--card)]" />)}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full">
      <UnifiedHeader />
      <main className="section-ux-page w-full min-w-0 max-w-full">
        <PullToRefresh onRefresh={loadEarnings} disabled={loading}>
        <PageHeader
          label={t('earnings.title')}
          title={t('earnings.subtitle')}
          tagline={t('earnings.track_desc_full')}
        />

        {/* ── Summary cards (KPIs first) ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-5 min-w-0">
          <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-5 min-w-0">
            <p className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">{t('earnings.wallet_balance')}</p>
            <p className="text-lg font-semibold text-[var(--primary)] tabular-nums">
              {balance !== null ? <Money ghs={balance} /> : '—'}
            </p>
            <Link href="/wallet" className="text-xs text-[var(--primary)] hover:underline mt-1 inline-block">{t('earnings.manage_wallet')}</Link>
          </div>

          <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-5 min-w-0">
            <p className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">{t('earnings.net_earned')}</p>
            <p className="text-lg font-semibold text-[var(--success)] tabular-nums"><Money ghs={totalEarned} /></p>
            <p className="text-xs text-[var(--text-muted)] mt-1">{t('earnings.from_payouts', { n: String(transactions.filter(tx => tx.type === 'payout').length) })}</p>
          </div>

          <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-5 min-w-0">
            <p className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">{t('earnings.platform_fee')}</p>
            <p className="text-lg font-semibold text-[var(--accent)] tabular-nums"><Money ghs={totalCommissionDeducted} /></p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {totalGross > 0
                ? t('earnings.gross_pct', { pct: ((totalCommissionDeducted / totalGross) * 100).toFixed(1), gross: money(totalGross) })
                : t('earnings.deducted_before')}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-5 min-w-0">
            <p className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">{t('earnings.withdrawn')}</p>
            <p className="text-lg font-semibold text-[var(--text)] tabular-nums"><Money ghs={totalWithdrawn} /></p>
            {pendingWithdrawal > 0 && (
              <p className="text-xs text-[var(--accent)] mt-1">{money(pendingWithdrawal)} {t('earnings.pending')}</p>
            )}
          </div>
        </div>

        {/* ── Payout breakdown banner (only shown when commission exists) ── */}
        {totalCommissionDeducted > 0 && (
          <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-light)] px-5 py-3.5 mb-8 flex flex-wrap items-center gap-4 text-sm min-w-0">
            <IconShield className="w-5 h-5 text-[var(--accent)] shrink-0" />
            <div className="flex-1 min-w-0">
              <span className="font-semibold text-[var(--text)]">{t('earnings.gross_revenue')}: {money(totalGross)}</span>
              <span className="text-[var(--text-muted)] mx-2">−</span>
              <span className="text-[var(--text)]">{t('earnings.platform_fee_label')} {money(totalCommissionDeducted)}</span>
              <span className="text-[var(--text-muted)] mx-2">=</span>
              <span className="font-semibold text-[var(--success)]">{t('earnings.net_payout')} {money(totalEarned)}</span>
            </div>
            <button
              type="button"
              onClick={() => setTxFilter('commission')}
              className="w-full sm:w-auto text-xs text-[var(--accent)] border border-[var(--accent)]/40 rounded-[var(--radius-xs)] px-3 py-1 hover:bg-[var(--card)] transition-colors text-center"
            >
              {t('earnings.view_fee_breakdown')}
            </button>
          </div>
        )}

        {/* ── Compact collapsible payout split reference ── */}
        <details className="group ios-grouped-section px-4 py-3 mb-6 min-w-0">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-[var(--text)] select-none [&::-webkit-details-marker]:hidden">
            <span>{t('earnings.fee_how_title')} · {t('earnings.split_short')}</span>
            <span className="text-[var(--primary)] group-open:hidden">{t('earnings.details_toggle')} ▾</span>
            <span className="hidden text-[var(--primary)] group-open:inline">{t('earnings.hide_toggle')} ▴</span>
          </summary>
          <p className="text-xs text-[var(--text-muted)] mt-2 leading-relaxed">{t('earnings.fee_how_body')}</p>
        </details>

        {/* ── Earnings chart ── */}
        {chartData.length > 0 && (
          <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-5 mb-6 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text)] mb-4">{t('earnings.monthly_earnings', { currency: currency.code })}</h2>
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={chartData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="earnGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={(v: number) => Math.round(v * chartRate).toLocaleString(intlLocaleForLanguage(lang))} />
                <Tooltip
                  formatter={((v: any) => [money(Number(v ?? 0)), t('earnings.earned')]) as any}
                  contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--text)' }}
                />
                <Area type="monotone" dataKey="earned" stroke="#10b981" strokeWidth={2} fill="url(#earnGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8 min-w-0">
          {/* ── Pick performance ── */}
          <div className="ios-grouped-section overflow-hidden min-w-0">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-5 py-4 border-b border-[var(--separator)] min-w-0">
              <h2 className="text-sm font-semibold text-[var(--text)] min-w-0">{t('earnings.top_revenue')}</h2>
              <Link href="/my-picks" className="text-xs text-[var(--primary)] hover:underline w-fit shrink-0">{t('earnings.view_all_picks')}</Link>
            </div>

            {topRevenuePicks.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[var(--text-muted)]">{t('earnings.no_paid_sold')}</p>
                <Link href="/create-pick" className="text-xs text-[var(--primary)] hover:underline mt-1 inline-block">{t('earnings.create_pick_link')}</Link>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--separator)]">
                {topRevenuePicks.map((c) => {
                  const revenue = (c.purchaseCount ?? 0) * Number(c.price);
                  return (
                    <li key={c.id}>
                      <Link href={`/coupons/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-[var(--fill-secondary)]/40 transition-colors group min-w-0">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--fill-secondary)] text-[11px] font-semibold text-[var(--text-muted)]">
                          {sportInitial(c.sport)}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-[var(--text-muted)] break-words">
                            {c.purchaseCount} {c.purchaseCount !== 1 ? t('earnings.purchases') : t('earnings.purchase')} × {money(Number(c.price))}
                          </p>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p className="text-sm font-bold text-[var(--success)]"><Money ghs={revenue} /></p>
                          <span className={`text-xs px-1.5 py-0.5 rounded font-semibold ${RESULT_STYLE[c.result ?? 'pending']}`}>
                            {c.result ? t(`earnings.result_${c.result}` as 'earnings.result_won') : t('earnings.result_pending')}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* ── Pick stats summary ── */}
          <div className="rounded-2xl border border-[var(--separator)] bg-[var(--card)] p-5 min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 min-w-0">
              <h2 className="text-sm font-semibold text-[var(--text)] min-w-0">{t('earnings.pick_stats')}</h2>
              {reviewSummary && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="flex">
                    {[1,2,3,4,5].map(s => (
                      <span key={s} className={`text-sm ${s <= Math.round(reviewSummary.avg) ? 'text-[var(--accent)]' : 'text-[var(--separator)]'}`}>★</span>
                    ))}
                  </span>
                  <span className="text-sm font-bold text-[var(--accent)]">{reviewSummary.avg}</span>
                  <span className="text-xs text-[var(--text-muted)]">({reviewSummary.total} {reviewSummary.total !== 1 ? t('earnings.reviews') : t('earnings.review')})</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5 min-w-0">
              {[
                { label: t('earnings.total_picks'), value: publishedPicks.length },
                { label: t('earnings.active'), value: publishedPicks.filter(c => c.status === 'active' && c.result === 'pending').length },
                { label: t('earnings.won'), value: publishedPicks.filter(c => c.result === 'won').length, color: OUTCOME_TEXT.positive },
                { label: t('earnings.lost'), value: publishedPicks.filter(c => c.result === 'lost').length, color: OUTCOME_TEXT.negative },
                { label: t('earnings.free'), value: publishedPicks.filter(c => Number(c.price) === 0).length },
                { label: t('earnings.paid'), value: publishedPicks.filter(c => Number(c.price) > 0).length, color: 'text-[var(--accent)]' },
              ].map(({ label, value, color }) => (
                <div key={label} className="rounded-xl bg-[var(--bg)] border border-[var(--separator)] p-3 text-center">
                  <p className={`text-xl font-bold ${color ?? 'text-[var(--text)]'}`}>{value}</p>
                  <p className="text-[11px] text-[var(--text-muted)] uppercase tracking-wide mt-0.5">{label}</p>
                </div>
              ))}
            </div>

            {publishedPicks.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">{t('earnings.win_rate')}</p>
                {(() => {
                  const settled = publishedPicks.filter(c => c.result === 'won' || c.result === 'lost');
                  const won = publishedPicks.filter(c => c.result === 'won').length;
                  const rate = settled.length > 0 ? (won / settled.length) * 100 : 0;
                  return (
                    <div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between mb-1 min-w-0">
                        <span className="text-xs text-[var(--text-muted)] min-w-0">{won}W / {settled.length - won}L</span>
                        <span className="text-sm font-bold text-[var(--success)] shrink-0 tabular-nums">{settled.length > 0 ? `${rate.toFixed(1)}%` : '—'}</span>
                      </div>
                      {settled.length > 0 && (
                        <div className="h-2 rounded-full bg-[var(--border)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--success)] transition-all"
                            style={{ width: `${Math.min(rate, 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="mt-5 flex flex-col sm:flex-row gap-2">
              <Link
                href="/create-pick"
                className={buttonClassName({ fullWidth: true, className: 'sm:flex-1 sm:w-auto' })}
              >
                {t('earnings.new_pick')}
              </Link>
              <Link
                href="/wallet"
                className="w-full sm:flex-1 text-center py-2 rounded-[var(--radius-sm)] border border-[var(--separator)] text-sm font-semibold text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] transition-colors"
              >
                {t('earnings.withdraw')}
              </Link>
            </div>
          </div>
        </div>

        {/* ── Transaction history ── */}
        <div className="ios-grouped-section overflow-hidden min-w-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between px-5 py-4 border-b border-[var(--separator)] min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text)] min-w-0">{t('earnings.tx_history')}</h2>
            <SegmentedControl
              aria-label={t('earnings.tx_history')}
              className="max-w-none"
              options={[
                { value: 'all' as const, label: t('earnings.filter_all') },
                { value: 'payout' as const, label: t('earnings.filter_payouts') },
                { value: 'commission' as const, label: t('earnings.filter_fees') },
                { value: 'withdrawal' as const, label: t('earnings.filter_withdrawals') },
              ]}
              value={txFilter}
              onChange={setTxFilter}
            />
          </div>

          {filteredTx.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-[var(--text-muted)]">{txFilter === 'all' ? t('earnings.no_tx_all') : t('earnings.no_tx', { type: txFilter })}</p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--separator)]">
              {filteredTx.slice(0, 50).map((tx) => {
                const isPlatformFee =
                  tx.type === 'commission' && (tx.reference?.startsWith('commission-') ?? false);
                const isMisclassifiedCredit =
                  tx.type === 'commission' && !isPlatformFee && Number(tx.amount) > 0;
                const isCredit =
                  ['payout', 'deposit', 'refund', 'credit'].includes(tx.type) || isMisclassifiedCredit;
                const displayType = isMisclassifiedCredit ? 'credit' : tx.type;
                const colorClass = TX_COLOR[displayType] ?? 'text-[var(--text)]';
                // For payout rows, look up the commission that was deducted for the same pick
                const matchedCommission = tx.type === 'payout' && tx.reference
                  ? commissionByRef.get(tx.reference) ?? null
                  : null;
                const gross = matchedCommission !== null
                  ? Number(tx.amount) + matchedCommission
                  : null;
                const rawAmt = Number(tx.amount);
                const amtMag = Math.abs(rawAmt);
                const amtSign = isPlatformFee ? '−' : rawAmt > 0 ? '+' : '−';
                return (
                  <li key={tx.id} className={`flex items-center gap-4 px-5 py-3.5 min-w-0 ${isPlatformFee ? 'bg-[var(--accent-light)]' : ''}`}>
                    <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 bg-[var(--fill-secondary)] border border-[var(--separator)]">
                      <span className={`text-xs font-bold uppercase ${colorClass}`}>
                        {(displayType.slice(0, 1) || '?')}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-[var(--text)] truncate">
                        {TX_TYPE_KEYS[displayType] ? t(TX_TYPE_KEYS[displayType]) : displayType}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {formatDate(tx.createdAt, lang)}
                        {tx.reference && <span className="ml-2 font-mono opacity-60">· {tx.reference.slice(0, 16)}</span>}
                      </p>
                      {/* Gross/fee/net breakdown for payout rows */}
                      {gross !== null && matchedCommission !== null && (
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                          {t('earnings.gross_minus_fee', { gross: money(gross), fee: money(matchedCommission), net: money(Number(tx.amount)) })}
                        </p>
                      )}
                      {tx.description && !gross && (
                        <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">{tx.description}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className={`text-sm font-bold tabular-nums ${isCredit ? OUTCOME_TEXT.positive : isPlatformFee ? 'text-[var(--accent)]' : colorClass}`}>
                        <Money ghs={amtMag} negative={amtSign === '−'} signed={amtSign === '+'} />
                      </p>
                      <p className={`text-[11px] capitalize mt-0.5 ${
                        tx.status === 'completed' ? (isPlatformFee ? 'text-[var(--accent)]' : OUTCOME_TEXT.positive)
                          : tx.status === 'pending' || tx.status === 'processing' ? 'text-[var(--accent)]'
                          : tx.status === 'failed' ? OUTCOME_TEXT.negative
                          : 'text-[var(--text-muted)]'
                      }`}>
                        {isPlatformFee ? t('earnings.deducted') : TX_STATUS_KEYS[tx.status] ? t(TX_STATUS_KEYS[tx.status]) : tx.status}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="mt-6">
          <AdSlot zoneSlug="earnings-full" fullWidth className="w-full max-w-3xl" />
        </div>
        </PullToRefresh>
      </main>
    </div>
  );
}
