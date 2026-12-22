'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { hapticLight } from '@/lib/haptic';
import { localizeHref, stripLocalePrefix } from '@/lib/locale-path';
import { FREE_VIP_HREF, isFreeVipEnabled } from '@/lib/free-vip';
import { AUTH_STORAGE_SYNC } from '@/lib/auth-storage-sync';
import { getAuthToken } from '@/lib/auth-token-storage';
import { lastUnreadCount, requestAccountSheet, UNREAD_COUNT_EVENT } from '@/lib/account-sheet-events';

type NavItemId = 'home' | 'free_vip' | 'rollover' | 'marketplace' | 'tipsters' | 'create';

/** Pages reached from the account sheet; the Me tab reads as active on them. */
const ACCOUNT_PATHS = [
  '/dashboard',
  '/profile',
  '/wallet',
  '/earnings',
  '/my-picks',
  '/my-purchases',
  '/invite',
  '/subscriptions',
  '/notifications',
  '/create-pick',
];

interface NavItem {
  id: NavItemId;
  href: string;
  labelKey: string;
  /** Highlighted buyer/primary tab style */
  primary?: boolean;
}

/* ─── SVG icons (outline / filled when active) ───────────────────────────── */
function HomeIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill={active ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24" strokeWidth={active ? 0 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 2L2 12h3v8h6v-6h2v6h6v-8h3L12 2z" />
    </svg>
  );
}
function ShopIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill={active ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24" strokeWidth={active ? 0 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
    </svg>
  );
}
function TipstersIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill={active ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24" strokeWidth={active ? 0 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
    </svg>
  );
}
function CreateIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill="currentColor" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
  );
}
function FreeVipIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill={active ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24" strokeWidth={active ? 0 : 1.8}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
      />
    </svg>
  );
}
function RolloverIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill={active ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24" strokeWidth={active ? 0 : 1.8}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
      />
    </svg>
  );
}

function MeIcon({ active }: { active?: boolean }) {
  return (
    <svg className="w-6 h-6 shrink-0" fill={active ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24" strokeWidth={active ? 0 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-7A4.5 4.5 0 0 0 4 19.5V21M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
    </svg>
  );
}

/** Signed-in users get the Me tab in Create's slot; Create moves to the top of the account sheet. */
function buildNavItems(freeVipOn: boolean, signedIn: boolean): NavItem[] {
  return [
    { id: 'home', href: '/', labelKey: 'header.home' },
    freeVipOn
      ? { id: 'free_vip', href: FREE_VIP_HREF, labelKey: 'free_vip.nav', primary: true }
      : { id: 'rollover', href: '/rollover', labelKey: 'nav.rollover_short', primary: true },
    { id: 'marketplace', href: '/marketplace', labelKey: 'nav.bottom_picks' },
    { id: 'tipsters', href: '/tipsters', labelKey: 'nav.tipsters_short' },
    ...(signedIn ? [] : [{ id: 'create' as const, href: '/create-pick', labelKey: 'nav.pick_tab' }]),
  ];
}

const ICONS: Record<NavItemId, (p: { active?: boolean }) => JSX.Element> = {
  home: HomeIcon,
  free_vip: FreeVipIcon,
  rollover: RolloverIcon,
  marketplace: ShopIcon,
  tipsters: TipstersIcon,
  create: CreateIcon,
};

/** Auth + admin — match UnifiedHeader isAuthPath so login/register/verify/forgot stay header-only. */
const HIDE_PATHS = ['/admin', '/login', '/register', '/forgot-password', '/verify-email'];

function isActive(pathname: string, href: string): boolean {
  const path = stripLocalePrefix(pathname);
  if (href === '/') return path === '/';
  return path === href || path.startsWith(href + '/');
}

function shouldHideNav(pathname: string): boolean {
  const path = stripLocalePrefix(pathname);
  return HIDE_PATHS.some((p) => path === p || path.startsWith(p + '/'));
}

export function MobileBottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLanguage();
  const [mounted, setMounted] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [unread, setUnread] = useState(0);

  const syncAuth = useCallback(() => setSignedIn(!!getAuthToken()), []);

  useLayoutEffect(() => {
    setMounted(true);
    syncAuth();
    setUnread(lastUnreadCount());
  }, [pathname, syncAuth]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'token' || e.key === null) syncAuth();
    };
    const onUnread = (e: Event) => setUnread((e as CustomEvent<number>).detail ?? 0);
    window.addEventListener('storage', onStorage);
    window.addEventListener(AUTH_STORAGE_SYNC, syncAuth);
    window.addEventListener(UNREAD_COUNT_EVENT, onUnread);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(AUTH_STORAGE_SYNC, syncAuth);
      window.removeEventListener(UNREAD_COUNT_EVENT, onUnread);
    };
  }, [syncAuth]);

  if (!mounted || shouldHideNav(pathname)) return null;

  const navItems = buildNavItems(isFreeVipEnabled(), signedIn);
  const path = stripLocalePrefix(pathname);
  const meActive = ACCOUNT_PATHS.some((p) => path === p || path.startsWith(p + '/'));
  const openAccount = () => {
    hapticLight();
    if (!requestAccountSheet()) router.push(localizeHref('/dashboard', pathname));
  };

  const nav = (
    <nav
      role="navigation"
      aria-label={t('a11y.bottom_tab_bar')}
      className="fixed inset-x-0 bottom-0 z-50 lg:hidden ios-chrome border-t shadow-[0_-1px_0_var(--separator)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {/* Equal-width tabs — no horizontal scroll on phones. */}
      <div className="flex w-full items-stretch gap-0.5 px-1 min-h-[56px] py-1 sm:gap-1 sm:px-3">
        {navItems.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = ICONS[item.id];
            const linkClass =
              'flex flex-1 min-w-0 flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 rounded-xl transition-all duration-200 active:scale-[0.98] min-h-[52px] touch-manipulation';

            if (item.primary) {
              return (
                <Link
                  key={item.id}
                  href={localizeHref(item.href, pathname)}
                  onClick={() => hapticLight()}
                  className={`${linkClass} ${active ? 'bg-[var(--primary)] text-white shadow-md' : 'bg-[var(--primary)]/12 text-[var(--primary)] hover:bg-[var(--primary)]/20'}`}
                >
                  <span className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/20">
                    <Icon active />
                  </span>
                  <span className={`text-[10px] sm:text-[11px] font-semibold truncate w-full text-center leading-tight ${active ? 'text-white' : ''}`}>
                    {t(item.labelKey)}
                  </span>
                </Link>
              );
            }

            return (
              <Link
                key={item.id}
                href={localizeHref(item.href, pathname)}
                onClick={() => hapticLight()}
                className={`${linkClass} relative ${active ? 'text-[var(--primary)] bg-[var(--primary)]/8' : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)]/30'}`}
              >
                {active && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[var(--primary)]" aria-hidden />}
                <span className="relative inline-flex">
                  <Icon active={active} />
                </span>
                <span className={`text-[10px] sm:text-[11px] font-medium truncate w-full text-center leading-tight ${active ? 'font-semibold' : ''}`}>
                  {t(item.labelKey)}
                </span>
              </Link>
            );
        })}
        {signedIn ? (
          <button
            type="button"
            onClick={openAccount}
            aria-label={unread > 0 ? `${t('nav.me_tab')} (${unread})` : t('nav.me_tab')}
            aria-haspopup="dialog"
            className={`flex flex-1 min-w-0 flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 rounded-xl transition-all duration-200 active:scale-[0.98] min-h-[52px] touch-manipulation relative ${meActive ? 'text-[var(--primary)] bg-[var(--primary)]/8' : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)]/30'}`}
          >
            {meActive && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[var(--primary)]" aria-hidden />}
            <span className="relative inline-flex">
              <MeIcon active={meActive} />
              {unread > 0 ? (
                <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--destructive)] px-1 text-[9px] font-bold text-white ring-2 ring-[var(--card)]">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </span>
            <span className={`text-[10px] sm:text-[11px] font-medium truncate w-full text-center leading-tight ${meActive ? 'font-semibold' : ''}`}>
              {t('nav.me_tab')}
            </span>
          </button>
        ) : null}
      </div>
    </nav>
  );

  return createPortal(nav, document.body);
}
