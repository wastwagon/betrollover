/**
 * Comprehensive notification types for BetRollover platform.
 * Each type maps to in-app notification + optional email (via Resend).
 * Professional email templates use category-based styling and contextual subjects.
 */
import { couponPublicRef, truncateCouponTitleForSubject } from '../../common/coupon-public-label';

function emailSubjectWithPickRef(base: string, ctx: Record<string, string>): string {
  const idRaw = ctx.pickId?.trim();
  if (!idRaw) return base;
  const idNum = Number(idRaw);
  if (Number.isNaN(idNum)) return base;
  const title = ctx.pickTitle?.trim();
  const suffix = title
    ? `${truncateCouponTitleForSubject(title)} · #${idNum}`
    : couponPublicRef(idNum);
  return `${base} · ${suffix}`;
}

export const NOTIFICATION_TYPES = {
  pick_published: {
    icon: 'check',
    defaultSubject: 'Pick Published',
    emailSubject: (ctx: Record<string, string>) =>
      emailSubjectWithPickRef('Your pick is live', ctx),
    ctaText: 'View Marketplace',
    category: 'marketplace',
  },
  purchase: {
    icon: 'cart',
    defaultSubject: 'Purchase Complete',
    emailSubject: (ctx: Record<string, string>) => emailSubjectWithPickRef('Purchase confirmed', ctx),
    ctaText: 'View My Purchases',
    category: 'marketplace',
  },
  settlement: {
    icon: 'trophy',
    defaultSubject: 'Pick Settled',
    emailSubject: (ctx: Record<string, string>) =>
      ctx.variant === 'won'
        ? emailSubjectWithPickRef('Pick won', ctx)
        : emailSubjectWithPickRef('Pick settled', ctx),
    ctaText: 'View My Purchases',
    category: 'marketplace',
  },
  roi_below_minimum: {
    icon: 'alert',
    defaultSubject: 'ROI Below Minimum',
    emailSubject: () => 'ROI below minimum — post free picks to rebuild',
    ctaText: 'Create Free Pick',
    category: 'account',
  },
  deposit_success: {
    icon: 'wallet',
    defaultSubject: 'Deposit Received',
    emailSubject: (ctx: Record<string, string>) => `Deposit of GHS ${ctx.amount || '0'} received`,
    ctaText: 'View Wallet',
    category: 'wallet',
  },
  withdrawal_done: {
    icon: 'wallet',
    defaultSubject: 'Withdrawal Completed',
    emailSubject: (ctx: Record<string, string>) => `Withdrawal of GHS ${ctx.amount || '0'} completed`,
    ctaText: 'View Wallet',
    category: 'wallet',
  },
  withdrawal_failed: {
    icon: 'alert',
    defaultSubject: 'Withdrawal Failed',
    emailSubject: (ctx: Record<string, string>) => `Withdrawal of GHS ${ctx.amount || '0'} failed`,
    ctaText: 'View Wallet',
    category: 'wallet',
  },
  withdrawal_rejected: {
    icon: 'alert',
    defaultSubject: 'Withdrawal Rejected',
    emailSubject: (ctx: Record<string, string>) =>
      ctx.reason
        ? `Withdrawal declined (GHS ${ctx.amount || '0'})`
        : `Withdrawal declined: GHS ${ctx.amount || '0'}`,
    ctaText: 'View Wallet',
    category: 'wallet',
  },
  coupon_sold: {
    icon: 'cart',
    defaultSubject: 'Pick Sold',
    emailSubject: (ctx: Record<string, string>) => emailSubjectWithPickRef('Someone purchased your pick', ctx),
    ctaText: 'View Marketplace',
    category: 'marketplace',
  },
  new_follower: {
    icon: 'user-plus',
    defaultSubject: 'New Follower',
    emailSubject: () => 'Someone started following you',
    ctaText: 'View Tipsters',
    category: 'social',
  },
  new_pick_from_followed: {
    icon: 'bell',
    defaultSubject: 'New Pick from Followed Tipster',
    emailSubject: (ctx: Record<string, string>) => {
      const name = ctx.tipsterName || 'A tipster';
      const t = ctx.pickTitle?.trim();
      if (t) {
        const short = truncateCouponTitleForSubject(t, 40);
        return `${name} posted: ${short}`;
      }
      return `${name} you follow posted a new pick`;
    },
    ctaText: 'View Marketplace',
    category: 'marketplace',
  },
  leaderboard_rank_up: {
    icon: 'trophy',
    defaultSubject: 'Leaderboard Rank Up',
    emailSubject: (ctx: Record<string, string>) => `Leaderboard: you’re now #${ctx.rank || '?'}`,
    ctaText: 'View Leaderboard',
    category: 'achievement',
  },
  tipster_approved: {
    icon: 'check',
    defaultSubject: 'Tipster Approved',
    emailSubject: () => 'You’re approved as a tipster',
    ctaText: 'Create Pick',
    category: 'account',
  },
  tipster_rejected: {
    icon: 'x',
    defaultSubject: 'Tipster Status Update',
    emailSubject: () => 'Update on your tipster status',
    ctaText: 'Go to Dashboard',
    category: 'account',
  },
  subscription: {
    icon: 'star',
    defaultSubject: 'Subscription Active',
    emailSubject: (ctx: Record<string, string>) =>
      ctx.packageName ? `You're subscribed to ${ctx.packageName}` : 'Your subscription is active',
    ctaText: 'View Subscriptions',
    category: 'marketplace',
  },
  subscription_refund: {
    icon: 'refund',
    defaultSubject: 'Subscription Refunded',
    emailSubject: (ctx: Record<string, string>) =>
      ctx.packageName ? `Refund: ${ctx.packageName}` : 'Subscription refund credited',
    ctaText: 'View Subscriptions',
    category: 'wallet',
  },
  subscription_payout: {
    icon: 'wallet',
    defaultSubject: 'Subscription Payout',
    emailSubject: (ctx: Record<string, string>) =>
      ctx.packageName ? `Payout received: ${ctx.packageName}` : 'Subscription payout to your wallet',
    ctaText: 'View Dashboard',
    category: 'wallet',
  },
  support: {
    icon: 'info',
    defaultSubject: 'Support Update',
    emailSubject: (ctx: Record<string, string>) =>
      ctx.ticketSubject ? `Support: ${ctx.ticketSubject.slice(0, 80)}` : 'Your support ticket was updated',
    ctaText: 'View Support',
    category: 'account',
  },
  system_announcement: {
    icon: 'megaphone',
    defaultSubject: 'Announcement',
    emailSubject: (ctx: Record<string, string>) => ctx.title || 'Platform announcement',
    ctaText: 'View Details',
    category: 'system',
  },
  pick_comment: {
    icon: 'comment',
    defaultSubject: 'New comment on your pick',
    emailSubject: (ctx: Record<string, string>) => emailSubjectWithPickRef('Someone commented on your pick', ctx),
    ctaText: 'View pick',
    category: 'social',
  },
  pick_comment_reply: {
    icon: 'comment',
    defaultSubject: 'New reply to your comment',
    emailSubject: (ctx: Record<string, string>) => emailSubjectWithPickRef('Someone replied to your comment', ctx),
    ctaText: 'View thread',
    category: 'social',
  },
  pick_comment_thread: {
    icon: 'comment',
    defaultSubject: 'New activity on a pick you commented on',
    emailSubject: (ctx: Record<string, string>) =>
      emailSubjectWithPickRef('New comment on a discussion you joined', ctx),
    ctaText: 'View thread',
    category: 'social',
  },
  pick_comment_reaction: {
    icon: 'comment',
    defaultSubject: 'New comment on a pick you liked',
    emailSubject: (ctx: Record<string, string>) =>
      emailSubjectWithPickRef('New comment on a pick you reacted to', ctx),
    ctaText: 'View pick',
    category: 'social',
  },
  pick_comment_mention: {
    icon: 'comment',
    defaultSubject: 'You were mentioned in a comment',
    emailSubject: (ctx: Record<string, string>) =>
      emailSubjectWithPickRef('You were mentioned in a comment', ctx),
    ctaText: 'View thread',
    category: 'social',
  },
  chat_mention: {
    icon: 'comment',
    defaultSubject: 'You were mentioned in Community',
    emailSubject: () => 'You were mentioned in Community',
    ctaText: 'Open chat',
    category: 'social',
  },
  chat_dm: {
    icon: 'comment',
    defaultSubject: 'New private message',
    emailSubject: () => 'New private message on BetRollover',
    ctaText: 'Open message',
    category: 'social',
  },
} as const;

export type NotificationTypeKey = keyof typeof NOTIFICATION_TYPES;

/** Align with web `globals.css` --primary (#10b981) / --primary-hover (#059669). Social uses same green (no pink). */
const CATEGORY_COLORS: Record<string, string> = {
  marketplace: '#10b981',
  wallet: '#3b82f6',
  account: '#8b5cf6',
  social: '#10b981',
  achievement: '#f59e0b',
  system: '#64748b',
};

export function getNotificationTypeConfig(type: string) {
  return (NOTIFICATION_TYPES as Record<string, { emailSubject: (ctx: Record<string, string>) => string; ctaText?: string; category?: string }>)[type];
}

export function getEmailSubject(type: string, title: string, metadata?: Record<string, string>): string {
  const config = getNotificationTypeConfig(type);
  if (config?.emailSubject) {
    return config.emailSubject(metadata || {});
  }
  return title;
}

export function getCtaText(type: string): string {
  const config = getNotificationTypeConfig(type);
  return config?.ctaText || 'View details';
}

export function getCategoryColor(type: string): string {
  const config = getNotificationTypeConfig(type);
  const cat = config?.category || 'system';
  return CATEGORY_COLORS[cat] || CATEGORY_COLORS.system;
}

const CATEGORY_EYEBROWS: Record<string, string> = {
  marketplace: 'Marketplace',
  wallet: 'Wallet',
  account: 'Account',
  social: 'Community',
  achievement: 'Leaderboard',
  system: 'BetRollover',
};

export function getCategoryEyebrow(type: string): string {
  const config = getNotificationTypeConfig(type);
  const cat = config?.category || 'system';
  return CATEGORY_EYEBROWS[cat] || CATEGORY_EYEBROWS.system;
}
