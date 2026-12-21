import type { ComponentType } from 'react';
import {
  IconHome,
  IconDashboard,
  IconTrending,
  IconTarget,
  IconChart,
  IconPackage,
  IconStar,
  IconUsers,
  IconCart,
  IconBag,
  IconCreditCard,
  IconEarnings,
  IconChat,
  IconClipboard,
  IconShield,
  IconWallet,
  IconBell,
  IconLive,
  IconGlobe,
  IconBook,
  IconMegaphone,
  IconMail,
  IconSettings,
  IconSearch,
} from '@/components/ios/icons';
import { isSubscriptionsEnabled } from '@/lib/subscriptions-enabled';
import { isFreeVipEnabled } from '@/lib/free-vip';

export type AdminNavGroup =
  | 'Overview & Desks'
  | 'Money & Ops'
  | 'Users & Community'
  | 'Data & Content'
  | 'System';

export type AdminNavItem = {
  href: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  group: AdminNavGroup;
  /** Default: both. Home/Dashboard stay sidebar-only. */
  where?: 'sidebar' | 'dashboard' | 'both';
  /** Surface in Admin Home Quick Actions (top daily operator tasks). */
  quick?: boolean;
};

export function getAdminNavItems(): AdminNavItem[] {
  const vip = isSubscriptionsEnabled();
  const freeVip = isFreeVipEnabled();
  const items: AdminNavItem[] = [
    { href: '/', icon: IconHome, label: 'Home', group: 'Overview & Desks', where: 'sidebar' },
    { href: '/dashboard', icon: IconDashboard, label: 'Dashboard', group: 'Overview & Desks', where: 'sidebar' },
    { href: '/admin/analytics', icon: IconTrending, label: 'Analytics', group: 'Overview & Desks', quick: true },
    { href: '/admin/acca-desk', icon: IconChart, label: freeVip ? 'Acca Desk · Free VIP' : 'Acca Desk', group: 'Overview & Desks', quick: true },
    { href: '/admin/acca-desk#rollover', icon: IconTrending, label: '7-day Rollover', group: 'Overview & Desks', quick: true },
    { href: '/admin/sure-two-fold', icon: IconTarget, label: freeVip ? 'Sure · Two-Fold · Free VIP' : 'Sure · Two-Fold', group: 'Overview & Desks' },
    { href: '/admin/ai-predictions', icon: IconTarget, label: 'AI Predictions', group: 'Overview & Desks' },
  ];
  if (vip) {
    items.push(
      { href: '/admin/ai-tipster-packages', icon: IconPackage, label: freeVip ? 'AI Packages (paused)' : 'AI Packages', group: 'Overview & Desks' },
      { href: '/admin/subscriptions', icon: IconStar, label: freeVip ? 'Tipster subscribers' : 'VIP subscribers', group: 'Money & Ops' },
      { href: '/admin/acca-desk#vip-telegram', icon: IconBell, label: 'VIP Telegram', group: 'Overview & Desks' },
    );
  }
  items.push(
    { href: '/admin/deposits', icon: IconCreditCard, label: 'Deposits', group: 'Money & Ops', quick: true },
    { href: '/admin/withdrawals', icon: IconEarnings, label: 'Withdrawals', group: 'Money & Ops', quick: true },
    { href: '/admin/escrow', icon: IconShield, label: 'Settlement', group: 'Money & Ops', quick: true },
    { href: '/admin/marketplace', icon: IconCart, label: 'Marketplace', group: 'Money & Ops' },
    { href: '/admin/purchases', icon: IconBag, label: 'Purchases', group: 'Money & Ops' },
    { href: '/admin/wallet', icon: IconWallet, label: 'Wallet', group: 'Money & Ops' },
    { href: '/admin/users', icon: IconUsers, label: 'Users', group: 'Users & Community', quick: true },
    { href: '/admin/support', icon: IconChat, label: 'Support', group: 'Users & Community' },
    { href: '/admin/chat', icon: IconChat, label: 'Chat Moderation', group: 'Users & Community' },
    { href: '/admin/pick-comments', icon: IconChat, label: 'Pick Comments', group: 'Users & Community' },
    { href: '/admin/notifications', icon: IconBell, label: 'Notifications', group: 'Users & Community' },
    { href: '/admin/fixtures', icon: IconLive, label: 'Fixtures', group: 'Data & Content', quick: true },
    { href: '/admin/sports', icon: IconGlobe, label: 'Multi-Sport', group: 'Data & Content' },
    { href: '/admin/content', icon: IconBook, label: 'Content', group: 'Data & Content' },
    { href: '/admin/seo', icon: IconSearch, label: 'SEO / GSC', group: 'Data & Content' },
    { href: '/admin/news', icon: IconBook, label: 'News', group: 'Data & Content' },
    { href: '/admin/resources', icon: IconBook, label: 'Resources', group: 'Data & Content' },
    { href: '/admin/ads', icon: IconMegaphone, label: 'Ads', group: 'Data & Content' },
    { href: '/admin/email', icon: IconMail, label: 'Email', group: 'System' },
    { href: '/admin/audit-log', icon: IconClipboard, label: 'Audit log', group: 'System' },
    { href: '/admin/settings', icon: IconSettings, label: 'Settings', group: 'System' },
  );
  return items;
}

const GROUP_ORDER: AdminNavGroup[] = [
  'Overview & Desks',
  'Money & Ops',
  'Users & Community',
  'Data & Content',
  'System',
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
