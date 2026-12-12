/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { useApiObjectUrl } from '../hooks/useApiObjectUrl';
import { approvals as approvalsApi } from '../api/client';
import DarkModeToggle from './DarkModeToggle';
import NotificationBell from './NotificationBell';
import EssNavItems, { type EssNavLink } from './ess/EssNavItems';
import { useTranslations } from 'use-intl';
import { AiAssistantProvider } from './ai/AiAssistantProvider';

const DEFAULT_LOGO_SRC = '/default-logo.svg';

function useFullWidthContent(pathname: string): boolean {
  const fullWidthPaths = new Set([
    '/incidents',
    '/requests',
    '/changes',
    '/problems',
    '/cmdb',
    '/catalog',
    '/knowledge',
  ]);
  return fullWidthPaths.has(pathname);
}

export default function ESSLayout() {
  const tNavigation = useTranslations('navigation');
  const tCommon = useTranslations('common');
  const { user, logout } = useAuth();
  const { cartCount } = useCart();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  // Menu is tied to the path it was opened on, so a route change closes it without setState-in-effect.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === location.pathname;
  const closeMenu = () => setMenuPath(null);
  const toggleMenu = () => setMenuPath((path) => (path === location.pathname ? null : location.pathname));

  const needsContainer = !location.pathname.startsWith('/ess');
  const isFullWidthPage = useFullWidthContent(location.pathname);
  const contentContainerClass = isFullWidthPage ? 'w-full max-w-none' : 'max-w-6xl mx-auto';

  const logoSrc = useApiObjectUrl(theme.logo_url ? `/settings/logo?v=${encodeURIComponent(theme.logo_url)}` : null)
    ?? DEFAULT_LOGO_SRC;

  const [pendingApprovals, setPendingApprovals] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      approvalsApi.pendingCount()
        .then(({ count }) => {
          if (!cancelled) setPendingApprovals(count);
        })
        .catch(() => {
          // non-critical
        });
    };
    load();
    const id = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuPath(null);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const appNameParts = (theme.app_name || 'Nova Suite').split(' ');
  const firstName = appNameParts[0];
  const restName = appNameParts.slice(1).join(' ');

  const handleLogout = () => {
    void logout().then(() => navigate('/login'));
  };

  const navLinks: EssNavLink[] = [
    { to: '/ess', label: tNavigation('ess.home'), end: true },
    { to: '/catalog', label: tNavigation('ess.catalog') },
    { to: '/requests', label: tNavigation('ess.myRequests') },
    { to: '/incidents', label: tNavigation('ess.myIncidents') },
    { to: '/cmdb', label: tNavigation('ess.cmdb') },
    { to: '/knowledge', label: tNavigation('ess.knowledge') },
    ...(pendingApprovals > 0 ? [{ to: '/ess/approvals', label: tNavigation('ess.approvals'), badge: pendingApprovals }] : []),
  ];

  return (
    <AiAssistantProvider persona="ess">
    <div className="flex flex-col min-h-screen bg-slate-50 border-x border-gray-200 overflow-x-hidden">
      <header className="bg-white border-b border-gray-200 shrink-0 z-20">
        <div className="w-full px-4 sm:px-6 h-16 flex items-center gap-3 sm:gap-6 min-w-0">
          <button
            type="button"
            className="md:hidden p-2 -ml-1 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors shrink-0"
            aria-expanded={menuOpen}
            aria-controls="ess-mobile-nav"
            onClick={toggleMenu}
            title={menuOpen ? tNavigation('ess.closeMenu') : tNavigation('ess.openMenu')}
          >
            {menuOpen ? (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
            <span className="sr-only">{menuOpen ? tNavigation('ess.closeMenu') : tNavigation('ess.openMenu')}</span>
          </button>

          <button
            onClick={() => navigate('/ess')}
            className="flex items-center gap-2.5 hover:opacity-80 transition-opacity shrink-0 min-w-0"
          >
            {logoSrc && <img src={logoSrc} alt="" className="w-7 h-7 object-contain rounded-sm shrink-0" />}
            <span className="text-lg font-bold tracking-tight text-gray-900 truncate">
              <span style={{ color: 'var(--color-primary)' }}>{firstName}</span>
              {restName ? <span className="hidden sm:inline">{` ${restName}`}</span> : null}
            </span>
            {theme.app_subtitle && (
              <span className="text-xs text-gray-400 hidden lg:block border-l border-gray-200 pl-2.5">
                {theme.app_subtitle}
              </span>
            )}
          </button>

          <nav className="hidden md:flex items-center gap-0.5 flex-1 min-w-0" aria-label={tNavigation('ess.menu')}>
            <EssNavItems links={navLinks} orientation="horizontal" />
          </nav>

          <div className="flex-1 md:hidden" />

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <DarkModeToggle variant="on-light-header" />
            <NotificationBell />
            {cartCount > 0 && (
              <button
                onClick={() => navigate('/cart')}
                className="relative p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md transition-colors"
                title={tCommon('cart.label')}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 flex items-center justify-center text-[10px] font-bold text-white rounded-full"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {cartCount}
                </span>
              </button>
            )}

            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 cursor-pointer"
              style={{ backgroundColor: 'var(--color-primary)' }}
              onClick={() => navigate('/profile/settings')}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  navigate('/profile/settings');
                }
              }}
              role="button"
              tabIndex={0}
              aria-label={tCommon('userMenu.profileSettings')}
              title={tCommon('userMenu.profileSettings')}
            >
              {user?.display_name?.charAt(0) || '?'}
            </div>
            <div className="hidden md:block">
              <p className="text-sm font-medium text-gray-900 leading-none">{user?.display_name}</p>
            </div>

            <button
              onClick={() => navigate('/profile/settings')}
              className="hidden sm:inline-flex p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
              title={tCommon('userMenu.profileSettings')}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>

            <button
              onClick={handleLogout}
              className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
              title={tCommon('userMenu.logout')}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={tNavigation('ess.menu')}>
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label={tNavigation('ess.closeMenu')}
            onClick={closeMenu}
          />
          <nav
            id="ess-mobile-nav"
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl border-r border-gray-200 flex flex-col"
          >
            <div className="px-4 h-16 flex items-center justify-between border-b border-gray-100 shrink-0">
              <p className="text-sm font-semibold text-gray-900">{tNavigation('ess.menu')}</p>
              <button
                type="button"
                className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-md"
                onClick={closeMenu}
                title={tNavigation('ess.closeMenu')}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-1">
              <EssNavItems links={navLinks} orientation="vertical" onNavigate={closeMenu} />
            </div>
          </nav>
        </div>
      )}

      <main className="flex-1 min-w-0">
        {needsContainer ? (
          <div className={`${contentContainerClass} px-4 sm:px-6 py-8`}>
            <Outlet />
          </div>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
    </AiAssistantProvider>
  );
}
