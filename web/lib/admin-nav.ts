import type { ComponentType } from 'react';
import {
  IconHome,
  IconDashboard,
  IconTrending,
  IconChart,
  IconStar,
  IconUsers,
  IconCart,
  IconCreditCard,
  IconChat,
  IconClipboard,
  IconBell,
  IconLive,
  IconBook,
  IconSettings,
} from '@/components/ios/icons';
import { isSubscriptionsEnabled } from '@/lib/subscriptions-enabled';
import { isFreeVipEnabled } from '@/lib/free-vip';

export type AdminNavGroup =
  | 'Overview'
  | 'Commerce & Finance'
  | 'People & Community'
  | 'Data, Content & System';

export type AdminNavItem = {
  href: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  group: AdminNavGroup;
  /** Child route prefixes that should also highlight this hub in the sidebar. */
  matchPrefixes?: string[];
  /** Default: both. Home/Dashboard stay sidebar-only. */
  where?: 'sidebar' | 'dashboard' | 'both';
  /** Surface in Admin Home Quick Actions (top daily operator hubs). */
  quick?: boolean;
};

export function getAdminNavItems(): AdminNavItem[] {
  const vip = isSubscriptionsEnabled();
  const freeVip = isFreeVipEnabled();
  const items: AdminNavItem[] = [
    { href: '/', icon: IconHome, label: 'Back to Site', group: 'Overview', where: 'sidebar' },
    { href: '/dashboard', icon: IconDashboard, label: 'Dashboard', group: 'Overview', where: 'sidebar' },
    { href: '/admin/analytics', icon: IconTrending, label: 'Analytics', group: 'Overview', quick: true },
    {
      href: '/admin/acca-desk',
      icon: IconChart,
      label: freeVip ? 'Free VIP & Desks' : 'Desks & Rollover',
      group: 'Overview',
      matchPrefixes: ['/admin/acca-desk', '/admin/sure-two-fold', '/admin/ai-predictions', '/admin/vip-tipster'],
      quick: true,
    },
    {
      href: '/admin/marketplace',
      icon: IconCart,
      label: 'Marketplace',
      group: 'Commerce & Finance',
      matchPrefixes: ['/admin/marketplace', '/admin/picks'],
      quick: true,
    },
    {
      href: '/admin/deposits',
      icon: IconCreditCard,
      label: 'Finance & Payouts',
      group: 'Commerce & Finance',
      matchPrefixes: ['/admin/deposits', '/admin/withdrawals', '/admin/escrow', '/admin/wallet', '/admin/purchases'],
      quick: true,
    },
  ];

  if (vip) {
    items.push({
      href: '/admin/subscriptions',
      icon: IconStar,
      label: 'Subscriptions',
      group: 'Commerce & Finance',
      matchPrefixes: ['/admin/subscriptions', '/admin/ai-tipster-packages'],
    });
  }

  items.push(
    {
      href: '/admin/users',
      icon: IconUsers,
      label: 'Users',
      group: 'People & Community',
      quick: true,
    },
    {
      href: '/admin/support',
      icon: IconChat,
      label: 'Moderation & Support',
      group: 'People & Community',
      matchPrefixes: ['/admin/support', '/admin/chat', '/admin/pick-comments'],
      quick: true,
    },
    {
      href: '/admin/notifications',
      icon: IconBell,
      label: 'Notifications',
      group: 'People & Community',
    },
    {
      href: '/admin/fixtures',
      icon: IconLive,
      label: 'Fixtures & Sync',
      group: 'Data, Content & System',
      matchPrefixes: ['/admin/fixtures', '/admin/sports'],
      quick: true,
    },
    {
      href: '/admin/news',
      icon: IconBook,
      label: 'Content & SEO',
      group: 'Data, Content & System',
      matchPrefixes: ['/admin/news', '/admin/resources', '/admin/content', '/admin/ads', '/admin/seo'],
    },
    {
      href: '/admin/settings',
      icon: IconSettings,
      label: 'Settings & Email',
      group: 'Data, Content & System',
      matchPrefixes: ['/admin/settings', '/admin/email'],
      quick: true,
    },
    {
      href: '/admin/audit-log',
      icon: IconClipboard,
      label: 'Audit Log',
      group: 'Data, Content & System',
    },
  );

  return items;
}

export function isAdminNavItemActive(pathname: string | null, item: AdminNavItem): boolean {
  if (!pathname) return false;
  if (pathname === item.href) return true;
  if (item.href !== '/' && item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`)) {
    return true;
  }
  if (item.matchPrefixes) {
    return item.matchPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  }
  return false;
}

const GROUP_ORDER: AdminNavGroup[] = [
  'Overview',
  'Commerce & Finance',
  'People & Community',
  'Data, Content & System',
];

export function adminNavFor(surface: 'sidebar' | 'dashboard'): AdminNavItem[] {
  return getAdminNavItems().filter((item) => {
    const where = item.where ?? 'both';
    if (surface === 'dashboard') {
      return (where === 'both' || where === 'dashboard') && item.quick === true;
    }
    return where === 'both' || where === surface;
  });
}

export function getAdminNavGroups(): Array<{ group: AdminNavGroup; items: AdminNavItem[] }> {
  const sidebarItems = adminNavFor('sidebar');
  return GROUP_ORDER.map((group) => ({
    group,
    items: sidebarItems.filter((item) => item.group === group),
  })).filter((g) => g.items.length > 0);
}
