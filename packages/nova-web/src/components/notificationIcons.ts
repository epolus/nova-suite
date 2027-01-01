/* SPDX-License-Identifier: AGPL-3.0-only */
import type { AppNotification } from '@/api/client';
import type { IconName } from './globalSearchConfig';

const ENTITY_ICONS: Record<string, IconName> = {
  incident: 'incident',
  major_incident: 'major_incident',
  change: 'change',
  problem: 'problem',
  request: 'request',
  knowledge: 'knowledge',
  alert: 'alert',
};

const TYPE_ICONS: Record<string, IconName> = {
  assignment: 'check',
  mention: 'users',
  sla_warning: 'sla',
  sla_breach: 'sla',
  sla: 'sla',
  workflow: 'workflow',
  watch: 'incident',
};

export function notificationIconName(
  notification: Pick<AppNotification, 'type' | 'entity_type'>,
): IconName {
  if (notification.entity_type && ENTITY_ICONS[notification.entity_type]) {
    return ENTITY_ICONS[notification.entity_type]!;
  }
  return TYPE_ICONS[notification.type] ?? 'notifications';
}
