/* SPDX-License-Identifier: AGPL-3.0-only */
import { NavLink } from 'react-router';

export type EssNavLink = { to: string; label: string; end?: boolean; badge?: number };

export default function EssNavItems({
  links,
  orientation,
  onNavigate,
}: {
  links: EssNavLink[];
  orientation: 'horizontal' | 'vertical';
  onNavigate?: () => void;
}) {
  const vertical = orientation === 'vertical';
  return (
    <>
      {links.map(({ to, label, end, badge }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `relative flex items-center gap-1.5 rounded-lg text-sm font-medium transition-colors ${
              vertical ? 'w-full px-3 py-2.5' : 'px-3 py-2 whitespace-nowrap'
            } ${
              isActive
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'
            }`
          }
          style={({ isActive }) =>
            isActive
              ? {
                  color: 'var(--color-primary)',
                  backgroundColor: 'color-mix(in srgb, var(--color-primary) 10%, transparent)',
                }
              : {}
          }
        >
          {label}
          {badge && badge > 0 && (
            <span
              className="min-w-[18px] h-[18px] px-1 flex items-center justify-center text-[10px] font-bold text-white rounded-full"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              {badge}
            </span>
          )}
        </NavLink>
      ))}
    </>
  );
}
