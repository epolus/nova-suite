/* SPDX-License-Identifier: AGPL-3.0-only */

import {
  normalizeLocale,
  renderNotificationTemplate,
  type NotificationLocale,
} from './notification-locale';

export const SYSTEM_NOTIFICATION_KEYS = [
  'watch.journal_update',
  'caller.responded',
  'caller.responded_body',
  'mention.journal',
  'sla.in_app_title',
  'sla.response_warning',
  'sla.resolution_warning',
  'sla.response_breach',
  'sla.resolution_breach',
  'sla.priority_escalated',
  'sla.resolution_warning_auto_assigned',
  'sla.post_breach_unresolved',
  'sla.auto_closed',
  'ops.inactivity',
  'ops.waiting_for_reply',
  'ops.waiting_for_reply_body',
  'catalog.approval_required',
  'catalog.approval_required_body',
  'chat.incident_title',
  'chat.nova_notification',
] as const;

export type SystemNotificationKey = (typeof SYSTEM_NOTIFICATION_KEYS)[number];

export type SystemNotificationRef = {
  key: SystemNotificationKey;
  vars?: Record<string, string>;
  extra?: SystemNotificationRef;
};

type Catalog = Record<SystemNotificationKey, string>;

const EN: Catalog = {
  'watch.journal_update': '{number}: journal update',
  'caller.responded': '{number}: caller responded',
  'caller.responded_body': '{title}: customer added an update. Status moved to in_progress.',
  'mention.journal': 'You were mentioned in a journal entry',
  'sla.in_app_title': 'Incident {number}',
  'sla.response_warning': 'Response SLA warning: {number} "{title}" is approaching its response due time.',
  'sla.resolution_warning': 'Resolution SLA warning: {number} "{title}" is approaching its resolution due time.',
  'sla.response_breach': 'Response SLA BREACHED: {number} "{title}".',
  'sla.resolution_breach': 'Resolution SLA BREACHED: {number} "{title}".',
  'sla.priority_escalated': 'Priority escalated to P{priority}.',
  'sla.resolution_warning_auto_assigned': 'Resolution SLA warning: {number} auto-assigned.',
  'sla.post_breach_unresolved': 'URGENT: {number} remains unresolved 30 minutes after resolution SLA breach.',
  'sla.auto_closed': 'Incident {number} was automatically closed after {days} days in resolved status.',
  'ops.inactivity': '{number}: no recent update',
  'ops.waiting_for_reply': '{number}: waiting for your reply',
  'ops.waiting_for_reply_body': 'Please update this incident.',
  'catalog.approval_required': '{number}: approval required',
  'catalog.approval_required_body': 'Please review task "{task}".',
  'chat.incident_title': 'Incident {number}',
  'chat.nova_notification': 'Nova Suite notification',
};

const DE: Catalog = {
  'watch.journal_update': '{number}: Journalaktualisierung',
  'caller.responded': '{number}: Anrufer hat geantwortet',
  'caller.responded_body': '{title}: Der Kunde hat eine Aktualisierung hinzugefügt. Status auf in_progress gesetzt.',
  'mention.journal': 'Sie wurden in einem Journaleintrag erwähnt',
  'sla.in_app_title': 'Incident {number}',
  'sla.response_warning': 'Reaktions-SLA-Warnung: {number} "{title}" nähert sich der Reaktionsfrist.',
  'sla.resolution_warning': 'Lösungs-SLA-Warnung: {number} "{title}" nähert sich der Lösungsfrist.',
  'sla.response_breach': 'Reaktions-SLA VERLETZT: {number} "{title}".',
  'sla.resolution_breach': 'Lösungs-SLA VERLETZT: {number} "{title}".',
  'sla.priority_escalated': 'Priorität auf P{priority} eskaliert.',
  'sla.resolution_warning_auto_assigned': 'Lösungs-SLA-Warnung: {number} automatisch zugewiesen.',
  'sla.post_breach_unresolved': 'DRINGEND: {number} ist 30 Minuten nach Verletzung des Lösungs-SLA weiterhin ungelöst.',
  'sla.auto_closed': 'Incident {number} wurde nach {days} Tagen im Status gelöst automatisch geschlossen.',
  'ops.inactivity': '{number}: keine aktuelle Aktualisierung',
  'ops.waiting_for_reply': '{number}: wartet auf Ihre Antwort',
  'ops.waiting_for_reply_body': 'Bitte aktualisieren Sie diesen Incident.',
  'catalog.approval_required': '{number}: Genehmigung erforderlich',
  'catalog.approval_required_body': 'Bitte prüfen Sie die Aufgabe "{task}".',
  'chat.incident_title': 'Incident {number}',
  'chat.nova_notification': 'Nova Suite-Benachrichtigung',
};

const DE_CH: Catalog = {
  ...DE,
  'caller.responded_body': '{title}: Der Kunde hat eine Aktualisierung hinzugefügt. Status auf in_progress gesetzt.',
};

const FR: Catalog = {
  'watch.journal_update': '{number} : mise à jour du journal',
  'caller.responded': '{number} : le demandeur a répondu',
  'caller.responded_body': '{title} : le client a ajouté une mise à jour. Statut passé à in_progress.',
  'mention.journal': 'Vous avez été mentionné dans une entrée de journal',
  'sla.in_app_title': 'Incident {number}',
  'sla.response_warning': 'Alerte SLA de prise en charge : {number} « {title} » approche de l’échéance de prise en charge.',
  'sla.resolution_warning': 'Alerte SLA de résolution : {number} « {title} » approche de l’échéance de résolution.',
  'sla.response_breach': 'SLA de prise en charge DÉPASSÉ : {number} « {title} ».',
  'sla.resolution_breach': 'SLA de résolution DÉPASSÉ : {number} « {title} ».',
  'sla.priority_escalated': 'Priorité escaladée à P{priority}.',
  'sla.resolution_warning_auto_assigned': 'Alerte SLA de résolution : {number} assigné automatiquement.',
  'sla.post_breach_unresolved': 'URGENT : {number} reste non résolu 30 minutes après le dépassement du SLA de résolution.',
  'sla.auto_closed': 'L’incident {number} a été clôturé automatiquement après {days} jours à l’état résolu.',
  'ops.inactivity': '{number} : aucune mise à jour récente',
  'ops.waiting_for_reply': '{number} : en attente de votre réponse',
  'ops.waiting_for_reply_body': 'Veuillez mettre à jour cet incident.',
  'catalog.approval_required': '{number} : approbation requise',
  'catalog.approval_required_body': 'Veuillez examiner la tâche « {task} ».',
  'chat.incident_title': 'Incident {number}',
  'chat.nova_notification': 'Notification Nova Suite',
};

const IT: Catalog = {
  'watch.journal_update': '{number}: aggiornamento del journal',
  'caller.responded': '{number}: il richiedente ha risposto',
  'caller.responded_body': '{title}: il cliente ha aggiunto un aggiornamento. Stato passato a in_progress.',
  'mention.journal': 'Sei stato menzionato in una voce del journal',
  'sla.in_app_title': 'Incident {number}',
  'sla.response_warning': 'Avviso SLA di risposta: {number} "{title}" si sta avvicinando alla scadenza di risposta.',
  'sla.resolution_warning': 'Avviso SLA di risoluzione: {number} "{title}" si sta avvicinando alla scadenza di risoluzione.',
  'sla.response_breach': 'SLA di risposta VIOLATO: {number} "{title}".',
  'sla.resolution_breach': 'SLA di risoluzione VIOLATO: {number} "{title}".',
  'sla.priority_escalated': 'Priorità escalata a P{priority}.',
  'sla.resolution_warning_auto_assigned': 'Avviso SLA di risoluzione: {number} assegnato automaticamente.',
  'sla.post_breach_unresolved': 'URGENTE: {number} risulta ancora irrisolto 30 minuti dopo la violazione dello SLA di risoluzione.',
  'sla.auto_closed': 'L’incident {number} è stato chiuso automaticamente dopo {days} giorni nello stato risolto.',
  'ops.inactivity': '{number}: nessun aggiornamento recente',
  'ops.waiting_for_reply': '{number}: in attesa della tua risposta',
  'ops.waiting_for_reply_body': 'Aggiorna questo incident.',
  'catalog.approval_required': '{number}: approvazione richiesta',
  'catalog.approval_required_body': 'Esamina il task "{task}".',
  'chat.incident_title': 'Incident {number}',
  'chat.nova_notification': 'Notifica Nova Suite',
};

const CATALOGS: Record<NotificationLocale, Catalog> = {
  en: EN,
  de: DE,
  'de-ch': DE_CH,
  fr: FR,
  it: IT,
};

export function isSystemNotificationKey(value: string): value is SystemNotificationKey {
  return (SYSTEM_NOTIFICATION_KEYS as readonly string[]).includes(value);
}

export function isSystemNotificationRef(value: unknown): value is SystemNotificationRef {
  if (!value || typeof value !== 'object') return false;
  const key = (value as { key?: unknown }).key;
  return typeof key === 'string' && isSystemNotificationKey(key);
}

export function renderSystemNotification(
  key: SystemNotificationKey,
  locale: string,
  vars: Record<string, string> = {},
): string {
  const normalized = (normalizeLocale(locale) || 'en') as NotificationLocale;
  const catalog = CATALOGS[normalized] || EN;
  const template = catalog[key] || EN[key];
  return renderNotificationTemplate(template, vars);
}

export type SystemNotificationMessage = string | {
  key: string;
  vars?: Record<string, string>;
  extra?: SystemNotificationMessage;
};

export function renderSystemNotificationRef(
  message: SystemNotificationMessage,
  locale: string,
): string {
  if (typeof message === 'string') return message;
  const rendered = isSystemNotificationKey(message.key)
    ? renderSystemNotification(message.key, locale, message.vars || {})
    : message.key;
  if (!message.extra) return rendered;
  return `${rendered} ${renderSystemNotificationRef(message.extra, locale)}`.trim();
}

export function systemNotification(
  key: SystemNotificationKey,
  vars: Record<string, string> = {},
  extra?: SystemNotificationRef,
): SystemNotificationRef {
  return extra ? { key, vars, extra } : { key, vars };
}
