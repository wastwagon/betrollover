'use client';

import { usePathname } from 'next/navigation';
import { BottomSheet } from './BottomSheet';
import { ThemeToggle } from '@/components/theme/ThemeControls';
import { GroupedListSection, GroupedListButton } from './GroupedList';
import {
  IconDashboard,
  IconPerson,
  IconWallet,
  IconEarnings,
  IconPicks,
  IconBag,
  IconStar,
  IconBell,
  IconLogout,
  IconRocket,
} from './icons';
import { isSubscriptionsEnabled } from '@/lib/subscriptions-enabled';

export interface MobileAccountSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  doneLabel: string;
  logoutLabel: string;
  balance: number | null;
  balanceFormatted: string;
  walletLabel: string;
  pendingWithdrawalCount: number;
  unreadCount: number;
  accaEnabled?: boolean;
  onSignOut: () => void;
  labels: {
    createPick: string;
    accaBuilder?: string;
    dashboard: string;
    profile: string;
    wallet: string;
    earnings: string;
    myPicks: string;
    myPurchases: string;
    subscriptions: string;
    notifications: string;
    invite: string;
  };
}

function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href + '/');
}

export function MobileAccountSheet({
  open,
  onClose,
  title,
  doneLabel,
  logoutLabel,
  balance,
  balanceFormatted,
  walletLabel,
  pendingWithdrawalCount,
  unreadCount,
  accaEnabled,
  onSignOut,
  labels,
}: MobileAccountSheetProps) {
  const pathname = usePathname();

  // Real <a href> rows (no preventDefault). WKWebView/iPad follows native links even
  // if a parent overlay or React state update races the click.

  const items = [
    { href: '/dashboard', icon: <IconDashboard />, label: labels.dashboard },
    { href: '/profile', icon: <IconPerson />, label: labels.profile },
    {
      href: '/wallet',
      icon: <IconWallet />,
      label: labels.wallet,
      badge: pendingWithdrawalCount > 0 ? String(pendingWithdrawalCount) : undefined,
      badgeClassName: 'bg-[var(--accent)]',
    },
    { href: '/earnings', icon: <IconEarnings />, label: labels.earnings },
    { href: '/my-picks', icon: <IconPicks />, label: labels.myPicks },
    { href: '/my-purchases', icon: <IconBag />, label: labels.myPurchases },
    { href: '/invite', icon: <IconRocket />, label: labels.invite },
    ...(isSubscriptionsEnabled()
      ? [{ href: '/subscriptions', icon: <IconStar />, label: labels.subscriptions }]
      : []),
    {
      href: '/notifications',
      icon: <IconBell />,
      label: labels.notifications,
      badge: unreadCount > 0 ? String(unreadCount) : undefined,
      badgeClassName: 'bg-[var(--destructive)]',
    },
  ];

  return (
    <BottomSheet open={open} onClose={onClose} title={title} doneLabel={doneLabel} maxHeightClass="max-h-[min(88dvh,640px)]">
      {balance !== null ? (
        <a
          href="/wallet"
          className="block w-full text-left px-4 py-3 border-b border-[var(--separator)] hover:bg-[var(--fill-secondary)] touch-manipulation"
        >
          <p className="text-xs font-medium text-[var(--text-muted)] mb-0.5">{walletLabel}</p>
          <p className="text-xl font-semibold text-[var(--text)] tabular-nums">{balanceFormatted}</p>
        </a>
      ) : null}
      <div className={`px-4 pt-3 ${accaEnabled && labels.accaBuilder ? 'grid grid-cols-2 gap-2' : ''}`}>
        <a
          href="/create-pick"
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--primary)] px-3 py-2.5 text-[14px] font-semibold text-white touch-manipulation hover:bg-[var(--primary-hover)]"
        >
          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
          </svg>
          <span className="truncate">{labels.createPick}</span>
        </a>
        {accaEnabled && labels.accaBuilder ? (
          <a
            href="/acca-generator"
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--separator)] bg-[var(--card)] px-3 py-2.5 text-[14px] font-semibold text-[var(--text)] touch-manipulation hover:bg-[var(--fill-secondary)]"
          >
            <svg className="h-4 w-4 shrink-0 text-[var(--primary)]" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
            </svg>
            <span className="truncate">{labels.accaBuilder}</span>
          </a>
        ) : null}
      </div>
      <GroupedListSection className="mb-0 mt-2">
        {items.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className={`ios-list-row flex items-center gap-3 px-4 py-3 min-h-[44px] w-full text-left border-b border-[var(--separator)] last:border-b-0 transition-colors touch-manipulation ${
              isActive(pathname, item.href)
                ? 'bg-[var(--primary-light)] text-[var(--primary)]'
                : 'text-[var(--text)] hover:bg-[var(--fill-secondary)]'
            }`}
          >
            <span className="shrink-0 text-[var(--primary)]">{item.icon}</span>
            <span className="flex-1 text-[15px]">{item.label}</span>
            {item.badge ? (
              <span
                className={`min-w-[20px] h-5 px-1.5 flex items-center justify-center text-[11px] font-bold text-white rounded-full ${item.badgeClassName}`}
              >
                {item.badge}
              </span>
            ) : null}
          </a>
        ))}
        <div className="px-4 py-3 border-b border-[var(--separator)]">
          <ThemeToggle compact />
        </div>
        <GroupedListButton
          icon={<IconLogout />}
          label={logoutLabel}
          onClick={() => {
            onClose();
            onSignOut();
          }}
          destructive
        />
      </GroupedListSection>
    </BottomSheet>
  );
}
