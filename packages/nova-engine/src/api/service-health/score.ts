/* SPDX-License-Identifier: AGPL-3.0-only */

export const SERVICE_HEALTH_STATES = ['critical', 'warning', 'ok'] as const;
export type ServiceHealthState = (typeof SERVICE_HEALTH_STATES)[number];

export type ServiceHealthSignals = {
  openP1P2: number;
  openMajorIncidents: number;
  slaBreached: number;
  criticalAlerts: number;
  warningAlerts: number;
};

const CRITICAL_ALERTS = new Set(['critical', 'page', 'error']);
const WARNING_ALERTS = new Set(['warning', 'warn']);

export function alertHealthBand(severity: string): 'critical' | 'warning' | 'info' {
  const value = severity.trim().toLowerCase();
  if (CRITICAL_ALERTS.has(value)) return 'critical';
  if (WARNING_ALERTS.has(value)) return 'warning';
  return 'info';
}

export function scoreServiceHealth(signals: ServiceHealthSignals): ServiceHealthState {
  if (signals.openP1P2 > 0 || signals.openMajorIncidents > 0 || signals.criticalAlerts > 0) {
    return 'critical';
  }
  if (signals.slaBreached > 0 || signals.warningAlerts > 0) {
    return 'warning';
  }
  return 'ok';
}

export function healthRank(state: ServiceHealthState): number {
  if (state === 'critical') return 0;
  if (state === 'warning') return 1;
  return 2;
}
