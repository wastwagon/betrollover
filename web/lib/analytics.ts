/**
 * Client-side analytics helpers.
 * Page views: AnalyticsBeacon. Custom events: trackEvent.
 */

import { getOrCreateSessionId } from '@/lib/analytics-client';

export { getOrCreateSessionId };

const REGISTRATION_STARTED_SESSION_KEY = 'br_tracked_registration_started';

/** Fires `registration_started` at most once per browser session (signup funnel). */
export function trackRegistrationStartedOnce(): void {
  if (typeof window === 'undefined') return;
  try {
    if (sessionStorage.getItem(REGISTRATION_STARTED_SESSION_KEY)) return;
    sessionStorage.setItem(REGISTRATION_STARTED_SESSION_KEY, '1');
  } catch {
    /* private mode / quota — still try to send one event */
  }
  trackEvent('registration_started');
}

/** Allowed event types for backend validation */
export type AnalyticsEventType =
  | 'purchase_completed'
  | 'followed_tipster'
  | 'unfollowed_tipster'
  | 'coupon_viewed'
  | 'coupon_purchased'
  | 'registration_started'
  | 'registration_completed'
  | 'language_change'
  | 'currency_change'
  | 'share_click'
  | 'account_menu_open'
  | 'telegram_cta_clicked'
  | 'partner_register_clicked'
  | 'install_cta_clicked'
  | 'rate_app_shown'
  | 'rate_app_clicked'
  | 'rate_app_dismissed';

/**
 * Track a custom event. Sends to /api/analytics/track-event.
 * Pass token when user is logged in so events are attributed.
 */
export function trackEvent(eventType: AnalyticsEventType, metadata?: Record<string, unknown>, token?: string) {
  if (typeof window === 'undefined') return;
  const sessionId = getOrCreateSessionId();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  fetch('/api/analytics/track-event', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sessionId,
      eventType,
      page: window.location.pathname || '/',
      metadata: metadata ?? {},
    }),
    keepalive: true,
  }).catch(() => {});
}
