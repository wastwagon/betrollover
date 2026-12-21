'use client';

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { emitAuthStorageSync } from '@/lib/auth-storage-sync';
import { getAdminNavGroups, isAdminNavItemActive } from '@/lib/admin-nav';
import { IconLogout } from '@/components/ios/icons';

function SidebarContent({
  onItemClick,
  linkMode = 'default',
}: {
  onItemClick: () => void;
  /** Mobile drawer: avoid full-screen backdrop eating taps + force client navigation from portal */
  linkMode?: 'default' | 'spa-push';
}) {
  const pathname = usePathname();
  const router = useRouter();

  const onNavLink = useCallback(
    (href: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      onItemClick();
      if (linkMode !== 'spa-push') return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      router.push(href);
    },
    [onItemClick, linkMode, router],
  );

  return (
    <>
      <div className="p-4 border-b border-[var(--separator)] shrink-0 min-w-0">
        <div className="flex items-center justify-between min-w-0 gap-2">
          <Link
            href="/dashboard"
            onClick={onNavLink('/dashboard')}
            className="font-display text-[17px] font-semibold tracking-tight text-[var(--text)] hover:text-[var(--primary)] transition-colors min-w-0 truncate"
          >
            BetRollover Admin
          </Link>
        </div>
      </div>
      <nav className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-4 overscroll-contain" style={{ WebkitOverflowScrolling: 'touch' as const }}>
        {getAdminNavGroups().map(({ group, items }) => (
          <div key={group}>
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
              {group}
            </p>
            <div className="space-y-0.5">
              {items.map((item) => {
                const isActive = isAdminNavItemActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavLink(item.href)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-colors min-w-0 ${
                      isActive
                        ? 'bg-[var(--primary-light)] text-[var(--primary)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--fill-secondary)] hover:text-[var(--text)]'
                    }`}
                  >
                    <item.icon className="w-5 h-5 shrink-0" />
                    <span className="text-[13px] font-semibold min-w-0 truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="p-2.5 border-t border-[var(--separator)] shrink-0">
        <Link
          href="/"
          onClick={(e) => {
            localStorage.removeItem('token');
            emitAuthStorageSync();
            onItemClick();
            if (linkMode === 'spa-push') {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              router.push('/');
            }
          }}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--fill-secondary)] hover:text-[var(--text)] transition-colors min-w-0"
        >
          <IconLogout className="w-5 h-5" />
          <span className="text-[13px] font-semibold min-w-0 truncate">Sign Out</span>
        </Link>
      </div>
    </>
  );
}

export function AdminSidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    // Lock body scroll when mobile drawer is open
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  const handleItemClick = () => {
    setMobileOpen(false);
  };

  return (
    <>
      {/* Hamburger button — visible on mobile & portrait tablet (<1024px) */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="admin-mobile-nav-trigger lg:hidden fixed left-4 z-[60] p-2.5 rounded-xl bg-[var(--card)] border border-[var(--separator)] text-[var(--text)] hover:bg-[var(--fill-secondary)] transition-colors top-[calc(env(safe-area-inset-top,0px)+0.75rem)]"
        aria-label="Open admin menu"
        aria-expanded={mobileOpen}
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {/* Desktop sidebar — always visible on lg+ (>=1024px) */}
      <aside className="hidden lg:flex w-56 min-h-screen min-w-0 bg-[var(--card)] border-r border-[var(--separator)] flex-col fixed left-0 top-0 bottom-0 z-50 overflow-x-hidden">
        <SidebarContent onItemClick={() => {}} linkMode="default" />
      </aside>

      {/* Mobile & tablet drawer — portal; drawer first, backdrop only beside it */}
      {mobileOpen && mounted && createPortal(
        <div
          className="fixed inset-0 z-[100] flex flex-row lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
        >
          <div
            className="relative z-10 w-[280px] sm:w-[320px] max-w-[85vw] shrink-0 min-w-0 h-full min-h-[100dvh] min-h-screen bg-[var(--card)] border-r border-[var(--separator)] flex flex-col animate-slide-in-left pointer-events-auto overflow-x-hidden"
            style={{
              paddingTop: 'max(0px, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(0px, env(safe-area-inset-bottom, 0px))',
            }}
          >
            <div className="p-4 border-b border-[var(--separator)] shrink-0 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <h2 className="font-display text-[17px] font-semibold tracking-tight text-[var(--text)] min-w-0 flex-1 truncate pr-2">
                  BetRollover Admin
                </h2>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="shrink-0 rounded-xl p-2 text-[var(--text-muted)] hover:bg-[var(--fill-secondary)] hover:text-[var(--text)] transition-colors"
                  aria-label="Close menu"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            <SidebarContent onItemClick={handleItemClick} linkMode="spa-push" />
          </div>
          <button
            type="button"
            className="flex-1 min-w-0 min-h-0 self-stretch bg-black/50"
            style={{ backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)' }}
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
          />
        </div>,
        document.body
      )}
    </>
  );
}
