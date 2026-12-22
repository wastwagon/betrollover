'use client';

import { useT } from '@/context/LanguageContext';
import { useCurrency } from '@/context/CurrencyContext';
import { REFERRAL_REWARD_GHS } from '@/lib/referral';
import { FREE_VIP_HREF, isFreeVipEnabled } from '@/lib/free-vip';
import { isHumanVipPackagesEnabled, isSubscriptionsEnabled } from '@/lib/subscriptions-enabled';
import {
  IconBag,
  IconBell,
  IconCart,
  IconChat,
  IconCreditCard,
  IconDiamond,
  IconEarnings,
  IconPackage,
  IconPerson,
  IconPicks,
  IconShield,
  IconStar,
  IconTarget,
  IconTrending,
  IconTrophy,
  IconUsers,
  IconWallet,
} from '@/components/ios/icons';
import { DashAction } from './DashAction';
import type { DashboardSurface, PurchaseStats, User } from './types';

function SectionLabel({ children }: { children: string }) {
  return (
    <h2 className="text-[13px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.08em] mb-2 sm:mb-3 px-0.5">
      {children}
    </h2>
  );
}

export function DashboardActionGroups({
  surface,
  user,
  purchaseStats,
  pendingWithdrawalCount,
  unreadNotifications,
}: {
  surface: DashboardSurface;
  user: User | null;
  purchaseStats: PurchaseStats | null;
  pendingWithdrawalCount: number;
  unreadNotifications: number;
}) {
  const t = useT();
  const { format } = useCurrency();
  const vip = isSubscriptionsEnabled();
  const humanVip = isHumanVipPackagesEnabled();
  const freeVipOn = isFreeVipEnabled();

  return (
    <section className="mb-6 sm:mb-8 space-y-6">
      {surface === 'buy' ? (
        <div>
          <SectionLabel>{t('dashboard.section_buy')}</SectionLabel>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {freeVipOn ? (
              <DashAction
                href={FREE_VIP_HREF}
                icon={<IconStar className="w-5 h-5" />}
                title={t('free_vip.nav')}
                desc={t('free_vip.cta')}
                primary
              />
            ) : null}
            <DashAction
              href="/rollover"
              icon={<IconTrending className="w-5 h-5" />}
              title={t('nav.rollover')}
              desc={t('rollover.title')}
            />
            <DashAction
              href="/marketplace"
              icon={<IconCart className="w-5 h-5" />}
              title={t('dashboard.marketplace')}
              desc={t('dashboard.card_marketplace_desc')}
            />
            <DashAction
              href="/my-purchases"
              icon={<IconBag className="w-5 h-5" />}
              title={t('nav.purchases')}
              desc={
                purchaseStats && purchaseStats.total > 0
                  ? t('dashboard.card_my_purchases_total', { n: String(purchaseStats.total) })
                  : t('dashboard.card_my_purchases_empty')
              }
            />
            {vip ? (
              <DashAction
                href="/subscriptions/marketplace"
                icon={<IconDiamond className="w-5 h-5" />}
                title={t('dashboard.card_vip_marketplace')}
                desc={t('dashboard.card_vip_marketplace_desc')}
              />
            ) : null}
            <DashAction
              href="/leaderboard"
              icon={<IconTrophy className="w-5 h-5" />}
              title={t('dashboard.card_leaderboard')}
              desc={t('dashboard.card_leaderboard_desc')}
            />
          </div>
        </div>
      ) : null}
      {surface === 'sell' ? (
        <div>
          <SectionLabel>{t('dashboard.section_sell')}</SectionLabel>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <DashAction href="/create-pick" icon={<IconTarget className="w-5 h-5" />} title={t('dashboard.create_pick')} desc={t('dashboard.card_create_desc')} primary />
            <DashAction href="/my-picks" icon={<IconPicks className="w-5 h-5" />} title={t('dashboard.my_picks')} desc={t('dashboard.card_my_picks_desc')} />
            {humanVip ? (
              <DashAction
                href="/dashboard/subscription-packages"
                icon={<IconPackage className="w-5 h-5" />}
                title={t('tipster.subscription_packages')}
                desc={t('dashboard.card_subscription_desc')}
              />
            ) : null}
            <DashAction href="/earnings" icon={<IconEarnings className="w-5 h-5" />} title={t('dashboard.card_earnings')} desc={t('dashboard.card_earnings_desc')} />
            <DashAction href="/wallet" icon={<IconWallet className="w-5 h-5" />} title={t('dashboard.card_wallet')} desc={t('dashboard.card_wallet_desc')} />
            <DashAction
              href="/wallet#withdraw"
              icon={<IconCreditCard className="w-5 h-5" />}
              title={t('dashboard.card_withdrawals')}
              desc={
                <>
                  {t('dashboard.card_withdrawals_desc')}
                  {pendingWithdrawalCount > 0 ? (
                    <span className="text-[var(--accent)] font-medium">
                      {' · '}
                      {t('dashboard.pending_withdrawal_hint', { n: String(pendingWithdrawalCount) })}
                    </span>
                  ) : null}
                </>
              }
              overlay={
                pendingWithdrawalCount > 0 ? (
                  <span className="absolute -top-1 -right-1 min-w-[1.25rem] h-5 px-1 rounded-full bg-[var(--accent)] text-[var(--bg)] text-[11px] font-bold flex items-center justify-center border-2 border-[var(--card)]">
                    {pendingWithdrawalCount > 9 ? '9+' : pendingWithdrawalCount}
                  </span>
                ) : null
              }
            />
          </div>
        </div>
      ) : null}
      {surface === 'buy' ? (
        <div>
          <SectionLabel>{t('dashboard.section_account')}</SectionLabel>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <DashAction href="/profile" icon={<IconPerson className="w-5 h-5" />} title={t('dashboard.card_profile')} desc={t('dashboard.card_profile_desc')} />
            <DashAction
              href={user?.username ? `/tipsters/${user.username}` : '/tipsters'}
              icon={<IconUsers className="w-5 h-5" />}
              title={t('dashboard.card_my_profile')}
              desc={t('dashboard.card_my_profile_desc')}
            />
            <DashAction href="/invite" icon={<IconStar className="w-5 h-5" />} title={t('dashboard.invite')} desc={t('dashboard.card_invite_desc', { amount: format(REFERRAL_REWARD_GHS).primary })} />
            <DashAction
              href="/notifications"
              icon={<IconBell className="w-5 h-5" />}
              title={t('dashboard.card_notifications')}
              desc={
                unreadNotifications > 0
                  ? t('dashboard.card_notifications_unread', { n: String(unreadNotifications) })
                  : t('dashboard.card_notifications_none')
              }
              overlay={
                unreadNotifications > 0 ? (
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[var(--destructive)] text-white text-[11px] font-bold flex items-center justify-center">
                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                  </span>
                ) : null
              }
            />
            {vip ? (
              <DashAction href="/subscriptions" icon={<IconDiamond className="w-5 h-5" />} title={t('dashboard.card_subscriptions')} desc={t('dashboard.card_subscriptions_desc')} />
            ) : null}
            <DashAction href="/community" icon={<IconChat className="w-5 h-5" />} title={t('dashboard.card_community')} desc={t('dashboard.card_community_desc')} />
            <DashAction href="/support" icon={<IconShield className="w-5 h-5" />} title={t('dashboard.card_support')} desc={t('dashboard.card_support_desc')} />
          </div>
        </div>
      ) : null}
    </section>
  );
}
