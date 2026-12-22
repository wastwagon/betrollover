'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isFreeVipEnabled } from '@/lib/free-vip';

export type AdminHubKey =
  | 'desks'
  | 'finance'
  | 'subscriptions'
  | 'moderation'
  | 'fixtures'
  | 'content'
  | 'settings';

export interface AdminHubTab {
  href: string;
  label: string;
  badge?: string;
}

export function getAdminHubTabs(hub: AdminHubKey): AdminHubTab[] {
  const freeVip = isFreeVipEnabled();
  switch (hub) {
    case 'desks':
      return [
        { href: '/admin/acca-desk', label: freeVip ? 'Acca Desk & Rollover' : 'Acca Desk & Rollover', badge: freeVip ? 'Free VIP' : undefined },
        { href: '/admin/sure-two-fold', label: 'Low Odds · Two-Match' },
        { href: '/admin/ai-predictions', label: 'Legacy 1-Fixture AI' },
      ];
    case 'finance':
      return [
        { href: '/admin/deposits', label: 'Deposits' },
        { href: '/admin/withdrawals', label: 'Withdrawals' },
        { href: '/admin/escrow', label: 'Settlement' },
        { href: '/admin/wallet', label: 'Wallets' },
        { href: '/admin/purchases', label: 'Purchases' },
      ];
    case 'subscriptions':
      return [
        { href: '/admin/subscriptions', label: freeVip ? 'Tipster Subscribers' : 'VIP Subscribers' },
        { href: '/admin/ai-tipster-packages', label: freeVip ? 'AI Packages (paused)' : 'AI Packages' },
      ];
    case 'moderation':
      return [
        { href: '/admin/support', label: 'Support Tickets' },
        { href: '/admin/chat', label: 'Chat Moderation' },
        { href: '/admin/pick-comments', label: 'Pick Comments' },
      ];
    case 'fixtures':
      return [
        { href: '/admin/fixtures', label: 'Football Fixtures' },
        { href: '/admin/sports', label: 'Multi-Sport Sync' },
      ];
    case 'content':
      return [
        { href: '/admin/news', label: 'News' },
        { href: '/admin/resources', label: 'Resources' },
        { href: '/admin/content', label: 'Static Pages' },
        { href: '/admin/ads', label: 'Ads' },
        { href: '/admin/seo', label: 'SEO / GSC' },
      ];
    case 'settings':
      return [
        { href: '/admin/settings', label: 'Platform Settings' },
        { href: '/admin/email', label: 'Email & Campaigns' },
      ];
  }
}

export function AdminHubTabs({ hub, className = 'mb-6' }: { hub: AdminHubKey; className?: string }) {
  const pathname = usePathname();
  const tabs = getAdminHubTabs(hub);

  return (
    <nav
      aria-label="Section navigation"
      className={`${className} flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide -mx-1 px-1`}
    >
      {tabs.map((tab) => {
        const active = pathname === tab.href || (tab.href !== '/admin/settings' && pathname?.startsWith(`${tab.href}/`));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-3.5 py-2 text-xs font-semibold border transition-colors ${
              active
                ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                : 'bg-[var(--card)] text-[var(--text-muted)] border-[var(--separator)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
            }`}
          >
            <span>{tab.label}</span>
            {tab.badge ? (
              <span
                className={`rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  active ? 'bg-white/20 text-white' : 'bg-[var(--primary-light)] text-[var(--primary)]'
                }`}
              >
                {tab.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
