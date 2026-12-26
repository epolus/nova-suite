/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { NavLink } from 'react-router';
import { AppIcon } from '../globalSearchIcons';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { isNavItemActive, type NavItemDef, type AdminSection } from './agentNavConfig';

export function CollapsibleNavItem({ item, collapsed, currentPath, badge }: { item: NavItemDef; collapsed: boolean; currentPath?: string; badge?: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      title={item.label}
      className={({ isActive }) =>
        {
          const active = isNavItemActive(item.to, currentPath, isActive);
          return (
        `relative flex items-center px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
          collapsed ? 'justify-center' : 'gap-3'
        } ${
          active
            ? 'nav-active text-white'
            : 'text-slate-300 hover:bg-white/10 hover:text-white'
        }`
          );
        }
      }
      style={({ isActive }) => {
        const active = isNavItemActive(item.to, currentPath, isActive);
        return active ? { backgroundColor: 'var(--color-sidebar-active)' } : {};
      }}
    >
      <AppIcon name={item.icon} className="w-[18px] h-[18px] shrink-0" />
      {!collapsed && item.label}
      {!!badge && badge > 0 && (
        <span className={`${collapsed ? 'absolute -top-0.5 -right-0.5' : 'ml-auto'} min-w-5 h-5 px-1 rounded-full bg-primary text-[10px] font-semibold text-white flex items-center justify-center`}>
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </NavLink>
  );
}

function AdminNavLink({ item, currentPath, onNavigate }: { item: NavItemDef; currentPath?: string; onNavigate?: () => void }) {
  return (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      className={({ isActive }) =>
        {
          const active = isNavItemActive(item.to, currentPath, isActive);
          return (
        `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
          active
            ? 'text-white'
            : 'text-slate-400 hover:bg-white/10 hover:text-slate-200'
        }`
          );
        }
      }
      style={({ isActive }) => {
        const active = isNavItemActive(item.to, currentPath, isActive);
        return active ? { backgroundColor: 'var(--color-sidebar-active)' } : {};
      }}
    >
      <AppIcon name={item.icon} className="w-3.5 h-3.5 shrink-0" />
      {item.label}
    </NavLink>
  );
}

function isAdminSectionActive(section: AdminSection, currentPath?: string): boolean {
  if (!currentPath) return false;
  return section.items.some((item) => {
    const fallback = currentPath === item.to || currentPath.startsWith(`${item.to}/`);
    return isNavItemActive(item.to, currentPath, fallback);
  });
}

export function AdminSubMenu({ section, expanded, onToggle, collapsed = false, currentPath }: {
  section: AdminSection;
  expanded: boolean;
  onToggle: () => void;
  collapsed?: boolean;
  currentPath?: string;
}) {
  const [flyoutOpen, setFlyoutOpen] = useState(false);

  if (collapsed) {
    const sectionActive = isAdminSectionActive(section, currentPath);
    return (
      <Popover open={flyoutOpen} onOpenChange={setFlyoutOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={section.label}
            aria-label={section.label}
            aria-expanded={flyoutOpen}
            className={`relative flex w-full items-center justify-center rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              sectionActive
                ? 'nav-active text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            style={sectionActive ? { backgroundColor: 'var(--color-sidebar-active)' } : undefined}
          >
            <AppIcon name={section.icon} className="w-[18px] h-[18px] shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={8}
          data-sidebar-surface=""
          className="w-56 border-white/10 p-2 text-white shadow-xl"
          style={{ backgroundColor: 'var(--color-sidebar-bg)' }}
        >
          <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {section.label}
          </p>
          <div className="space-y-0.5">
            {section.items.map((item) => (
              <AdminNavLink
                key={item.to}
                item={item}
                currentPath={currentPath}
                onNavigate={() => setFlyoutOpen(false)}
              />
            ))}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <div>
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
      >
        <AppIcon name={section.icon} className="w-4 h-4 shrink-0" />
        <span className="flex-1 text-left">{section.label}</span>
        <svg
          className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </button>
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ${
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden min-h-0">
        <div className="pl-3 pt-0.5 space-y-0.5">
          {section.items.map((item) => (
            <AdminNavLink key={item.to} item={item} currentPath={currentPath} />
          ))}
        </div>
        </div>
      </div>
    </div>
  );
}
