/**
 * The mobile account sheet lives in UnifiedHeader; the bottom "Me" tab talks to it through window events
 * so both stay in sync without a second wallet/notification fetch.
 */
export const OPEN_ACCOUNT_SHEET_EVENT = 'br:open-account-sheet';
export const UNREAD_COUNT_EVENT = 'br:unread-count';

type AccountSheetWindow = Window & {
  __brAccountSheetReady?: boolean;
  __brUnreadCount?: number;
};

function win(): AccountSheetWindow | null {
  return typeof window === 'undefined' ? null : (window as AccountSheetWindow);
}

export function setAccountSheetReady(ready: boolean): void {
  const w = win();
  if (w) w.__brAccountSheetReady = ready;
}

/** False when the current page renders no UnifiedHeader, so the caller can navigate instead. */
export function requestAccountSheet(): boolean {
  const w = win();
  if (!w?.__brAccountSheetReady) return false;
  w.dispatchEvent(new Event(OPEN_ACCOUNT_SHEET_EVENT));
  return true;
}

export function publishUnreadCount(count: number): void {
  const w = win();
  if (!w) return;
  w.__brUnreadCount = count;
  w.dispatchEvent(new CustomEvent<number>(UNREAD_COUNT_EVENT, { detail: count }));
}

export function lastUnreadCount(): number {
  return win()?.__brUnreadCount ?? 0;
}
