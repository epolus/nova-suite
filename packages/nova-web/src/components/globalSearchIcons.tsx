/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ReactNode } from 'react';
import type { IconName } from './globalSearchConfig';

function Icon({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      className={className || 'w-4 h-4'}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const path = {
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export function AppIcon({ name, className }: { name: IconName; className?: string }) {
  switch (name) {
    case 'home':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <rect width="7" height="9" x="3" y="3" rx="1" />
            <rect width="7" height="5" x="14" y="3" rx="1" />
            <rect width="7" height="9" x="14" y="12" rx="1" />
            <rect width="7" height="5" x="3" y="16" rx="1" />
          </g>
        </Icon>
      );
    case 'check':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M13 5h8m-8 7h8m-8 7h8M3 17l2 2l4-4" />
            <rect width="6" height="6" x="3" y="4" rx="1" />
          </g>
        </Icon>
      );
    case 'users':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-17.87a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0-3-3.85" />
        </Icon>
      );
    case 'users_plus':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M3 21v-2a4 4 0 0 1 4-4h4c.96 0 1.84.338 2.53.901M16 3.13a4 4 0 0 1 0 7.75M16 19h6m-3-3v6"/>        </Icon>
      );
    case 'incident':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 20H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M9 17h6m4-1v3m0 3v.01"/>
        </Icon>
      );
    case 'alert':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.875 6.27c.7.398 1.13 1.143 1.125 1.948v7.284c0 .809-.443 1.555-1.158 1.948l-6.75 4.27a2.27 2.27 0 0 1-2.184 0l-6.75-4.27A2.23 2.23 0 0 1 3 15.502V8.217c0-.809.443-1.554 1.158-1.947l6.75-3.98a2.33 2.33 0 0 1 2.25 0l6.75 3.98zM12 8v4m0 4h.01"/>
        </Icon>
      );
    case 'major_incident':
      return (
        <Icon className={className}>
          <path {...path} d="M12 3v4m0 10v4M3 12h4m10 0h4" />
          <path {...path} d="M6.3 6.3l2.8 2.8m5.8 5.8l2.8 2.8M17.7 6.3l-2.8 2.8M9.1 14.9l-2.8 2.8" />
        </Icon>
      );
    case 'change':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm12 12a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1zm6-5V8a2 2 0 0 0-2-2h-6l3 3m0-6l-3 3M3 13v3a2 2 0 0 0 2 2h6l-3-3m0 6l3-3"/>
        </Icon>
      );
    case 'change_tasks':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
            <path d="M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2m0 9h.01M9 17h.01M12 16l1 1l3-3" />
          </g>
        </Icon>
      );
    case 'change_calendar':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M10.5 21H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3m-4-7v4M8 3v4m-4 4h10M14 18a4 4 0 1 0 8 0a4 4 0 1 0-8 0M18 16.5V18l.5.5" />
          </g>
        </Icon>
      );
    case 'problem':
      return (
        <Icon className={className}>
          <path {...path} d="M9 9.5c0-1.8 1.3-3 3-3s3 1.2 3 3v6c0 1.8-1.3 3-3 3s-3-1.2-3-3v-6z" />
          <path {...path} d="M12 9v7M9 11H6M15 11h3M9 14H6M15 14h3M9 17H6M15 17h3M10.2 6.8L8 4.5M13.8 6.8L16 4.5" />
        </Icon>
      );
    case 'knowledge':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0M3 6v13m9-13v13m9-13v13" />
        </Icon>
      );
    case 'known_errors':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
          <path d="M14 3v4a1 1 0 0 0 1 1h4"/>
          <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2m-7-9l4 4m0-4l-4 4"/>
          </g>
        </Icon>
      );
    case 'improvements':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 20h4L18.5 9.5a2.828 2.828 0 1 0-4-4L4 16zm9.5-13.5l4 4M19 16l-2 3h4l-2 3"/>
        </Icon>
      );
    case 'ci':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
              <path d="M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm4 15h10m-8-4v4m6-4v4"/>
              <path d="M7 10h2l2 3l2-6l1 3h3"/>
          </g>
        </Icon>
      );
    case 'catalog':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m15 11l-1 9m5-9l-4-7M2 11h20M3.5 11l1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4M4.5 15.5h15M5 11l4-7m0 7l1 9" />
        </Icon>
      );
    case 'request':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21v-2a4 4 0 0 1 4-4h3.5m5.5 7v.01M19 19a2.003 2.003 0 0 0 .914-3.782a1.98 1.98 0 0 0-2.414.483" />
        </Icon>
      );
    case 'request_tasks':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 9h6M4 5h4M6 5v11a1 1 0 0 0 1 1h5m0-9a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1zm0 8a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1z"/>
          </g>
        </Icon>
      );
    case 'phone':
      return (
        <Icon className={className}>
            <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2m10 2l2 2l4-4"/>        </Icon>
      );
    case 'assets':
      return (
        <Icon className={className}>
          <rect x="3" y="5" width="18" height="12" rx="2" />
          <path {...path} d="M8 21h8M12 17v4" />
        </Icon>
      );
    case 'releases':
      return (
        <Icon className={className}>
          <path {...path} d="M5 19L19 5M14 5h5v5" />
          <path {...path} d="M9 15l-4 4" />
        </Icon>
      );
    case 'reports':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M3 3v18h18m-1-3v3m-4-5v5m-4-8v8m-4-5v5"/>
            <path d="M3 11c6 0 5-5 9-5s3 5 9 5"/>
          </g>
        </Icon>
      );
    case 'user':
      return (
        <Icon className={className}>
          <circle cx="12" cy="8" r="4" />
          <path {...path} d="M4 21a8 8 0 0116 0" />
        </Icon>
      );
    case 'department':
      return (
        <Icon className={className}>
          <path {...path} d="M3 21h18M5 21V7l7-4 7 4v14M9 9h.01M9 13h.01M15 9h.01M15 13h.01" />
        </Icon>
      );
    case 'cost_center':
      return (
        <Icon className={className}>
          <circle cx="12" cy="12" r="9" />
          <path {...path} d="M12 7v10M9.5 9.5c.5-1 1.5-1.5 2.5-1.5s2 .7 2 2-1 1.5-2.5 2-2.5 1-2.5 2.5 1.2 2 2.5 2 2-.5 2.5-1.5" />
        </Icon>
      );
    case 'company':
      return (
        <Icon className={className}>
          <path {...path} d="M3 21h18M6 21V9l6-4 6 4v12M10 13h4M10 17h4" />
        </Icon>
      );
    case 'location':
      return (
        <Icon className={className}>
          <path {...path} d="M12 21s7-5.5 7-11a7 7 0 10-14 0c0 5.5 7 11 7 11z" />
          <circle cx="12" cy="10" r="2.5" />
        </Icon>
      );
    case 'roles':
      return (
        <Icon className={className}>
          <path {...path} d="M15 7h2a2 2 0 012 2v2" />
          <circle cx="9" cy="9" r="3" />
          <path {...path} d="M4 20a5 5 0 0110 0" />
          <path {...path} d="M17 14v4M15 16h4" />
        </Icon>
      );
    case 'classes':
      return (
        <Icon className={className}>
          <rect x="3" y="4" width="7" height="7" rx="1" />
          <rect x="14" y="4" width="7" height="7" rx="1" />
          <rect x="3" y="15" width="7" height="7" rx="1" />
          <rect x="14" y="15" width="7" height="7" rx="1" />
        </Icon>
      );
    case 'sla':
      return (
        <Icon className={className}>
          <circle cx="12" cy="12" r="9" />
          <path {...path} d="M12 7v5l3 3" />
        </Icon>
      );
    case 'automation':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M13 20.693c-.905.628-2.36.292-2.675-1.01a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37c1 .608 2.296.07 2.572-1.065c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.492.362 1.716 2.219.674 3.03"/>
            <path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0m8 10l5-3l-5-3z"/>
          </g>
        </Icon>
      );
    case 'workflow':
      return (
        <Icon className={className}>
          <circle cx="5" cy="7" r="2" />
          <circle cx="19" cy="7" r="2" />
          <circle cx="12" cy="17" r="2" />
          <path {...path} d="M7 7h10M6.7 8.4l4.3 7.2M17.3 8.4L13 15.6" />
        </Icon>
      );
    case 'settings':
      return (
        <Icon className={className}>
          <circle cx="12" cy="12" r="3" />
          <path
            {...path}
            d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5h.1a1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9c.2.6.8 1 1.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"
          />
        </Icon>
      );
    case 'settings_ai':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37c1 .608 2.296.07 2.572-1.065"/>
            <path d="M9 14v-2.5a1.5 1.5 0 0 1 3 0V14m-3-1h3m3-3v4"/>
          </g>
        </Icon>
      );
    case 'checklist':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
             <path d="M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2m0 9h.01M9 17h.01M12 16l1 1l3-3"/>
          </g>
        </Icon>
      );
    case 'theme':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M12 21a9 9 0 0 1 0-18c4.97 0 9 3.582 9 8c0 1.06-.474 2.078-1.318 2.828S17.693 15 16.5 15H14a2 2 0 0 0-1 3.75A1.3 1.3 0 0 1 12 21"/>
            <path d="M7.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0m4-3a1 1 0 1 0 2 0a1 1 0 1 0-2 0m4 3a1 1 0 1 0 2 0a1 1 0 1 0-2 0"/>
          </g>
        </Icon>
      );
    case 'import':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8M3 10h18M10 3v18m9 1v-6m3 3l-3-3l-3 3"/>
        </Icon>
      );
    case 'service_item':
      return (
        <Icon className={className}>
          <path {...path} d="M3 7l9-4 9 4-9 4-9-4z" />
          <path {...path} d="M3 7v10l9 4 9-4V7" />
        </Icon>
      );
    case 'services':
      return (
        <Icon className={className}>
          <path {...path} d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />
        </Icon>
      );
    case 'processes':
      return (
        <Icon className={className}>
          <path {...path} d="M4 7h12M16 7l-3-3M16 7l-3 3" />
          <path {...path} d="M20 17H8M8 17l3-3M8 17l3 3" />
        </Icon>
      );
    case 'notifications':
      return (
        <Icon className={className}>
          <path {...path} d="M18 8A6 6 0 106 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path {...path} d="M13.73 21a2 2 0 01-3.46 0" />
        </Icon>
      );
    case 'mailbox':
      return (
        <Icon className={className}>
          <path {...path} d="M6 19V9a4 4 0 014-4h6a4 4 0 014 4v10" />
          <path {...path} d="M6 19h14" />
          <path {...path} d="M10 5V3" />
          <path {...path} d="M10 3h5l-1 3H10" />
          <path {...path} d="M10 12h6" />
        </Icon>
      );
    case 'mailbox_incoming':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"><path d="M12 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5.5M19 16v6m3-3l-3 3l-3-3"/>
            <path d="m3 7l9 6l9-6"/>
          </g>
        </Icon>
      );
    case 'notification_deliveries':
      return (
        <Icon className={className}>
          <path {...path} d="M4 6h16v12H4zM4 7l8 6 8-6" />
        </Icon>
      );
    case 'data_sources':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M4 6c0 1.657 3.582 3 8 3s8-1.343 8-3s-3.582-3-8-3s-8 1.343-8 3"/>
            <path d="M4 6v6c0 1.657 3.582 3 8 3q.316 0 .626-.01M20 11.5V6"/>
            <path d="M4 12v6c0 1.657 3.582 3 8 3m5.001-2a2 2 0 1 0 4 0a2 2 0 1 0-4 0m2-3.5V17m0 4v1.5m3.031-5.25l-1.299.75m-3.463 2l-1.3.75m0-3.5l1.3.75m3.463 2l1.3.75"/>
          </g>
        </Icon>
      );
    case 'credentials':
      return (
        <Icon className={className}>
          <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zm3-2V7a4 4 0 1 1 8 0v4m-1 5h.01m-3 0h.01m-3 0h.01"/>
        </Icon>
      );
    case 'config_packages':
      return (
        <Icon className={className}>
          <path {...path} d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" />
          <path {...path} d="M3.3 7L12 12l8.7-5M12 22V12" />
        </Icon>
      );
    case 'status':
      return <Icon className={className}><path {...path} d="M22 12h-4l-3 9L9 3l-3 9H2" /></Icon>;
    case 'help':
      return <Icon className={className}><circle cx="12" cy="12" r="9" /><path {...path} d="M9.09 9a3 3 0 015.82 1c0 2-3 2-3 4M12 17h.01" /></Icon>;
    case 'workbench':
      return (
        <Icon className={className}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <rect width="20" height="16" x="2" y="4" rx="2" />
            <path d="M10 4v4M2 8h20M6 4v4" />
          </g>
        </Icon>
      );
    default:
      return <Icon className={className}><rect x="5" y="4" width="14" height="16" rx="2" /></Icon>;
  }
}
