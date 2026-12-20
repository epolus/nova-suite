/* SPDX-License-Identifier: AGPL-3.0-only */
import { NavLink } from 'react-router';
import { CreateMenu } from '../CreateMenu';
import DarkModeToggle from '../DarkModeToggle';
import NotificationBell from '../NotificationBell';

export function AgentHeaderActions({
  cartCount,
  cartLabel,
  displayName,
  rolesLabel,
  rolesTitle,
  settingsLabel,
  logoutLabel,
  onSettings,
  onLogout,
}: {
  cartCount: number;
  cartLabel: string;
  displayName: string;
  rolesLabel: string;
  rolesTitle: string;
  settingsLabel: string;
  logoutLabel: string;
  onSettings: () => void;
  onLogout: () => void;
}) {
  return (
    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
      <CreateMenu />
      <NavLink
        to="/cart"
        title={cartLabel}
        className={({ isActive }) =>
          `relative p-1.5 rounded-md transition-colors ${
            isActive ? 'text-white bg-white/10' : 'text-slate-400 hover:text-white hover:bg-white/10'
          }`
        }
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
        </svg>
        {cartCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 flex items-center justify-center text-[10px] font-bold text-white rounded-full"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {cartCount > 99 ? '99+' : cartCount}
          </span>
        )}
      </NavLink>
      <div className="hidden sm:block">
        <DarkModeToggle variant="on-dark-header" />
      </div>
      <NotificationBell />
      <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0" style={{ backgroundColor: 'var(--color-primary)' }}>
        {displayName.charAt(0) || '?'}
      </div>
      <div className="hidden sm:block min-w-0 max-w-40">
        <p className="text-sm font-medium text-white leading-none truncate" title={displayName}>{displayName}</p>
        {rolesLabel ? (
          <p className="text-xs text-slate-400 mt-0.5 truncate" title={rolesTitle}>{rolesLabel}</p>
        ) : null}
      </div>
      <button type="button" onClick={onSettings} className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-md transition-colors" title={settingsLabel}>
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </button>
      <button type="button" onClick={onLogout} className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-md transition-colors" title={logoutLabel}>
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
        </svg>
      </button>
    </div>
  );
}
