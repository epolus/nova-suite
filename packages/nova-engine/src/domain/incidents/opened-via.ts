/* SPDX-License-Identifier: AGPL-3.0-only */

export const INCIDENT_OPENED_VIA = [
  'ess',
  'walk_in',
  'phone',
  'email',
  'chat',
  'monitoring',
  'catalog',
  'api',
  'import',
] as const;

export type IncidentOpenedVia = (typeof INCIDENT_OPENED_VIA)[number];

export const AGENT_OPENED_VIA: readonly IncidentOpenedVia[] = ['phone', 'walk_in', 'email', 'ess'];

const SYSTEM_FORCED: Record<string, IncidentOpenedVia> = {
  ess: 'ess',
  email: 'email',
  chat: 'chat',
  monitoring: 'monitoring',
  catalog: 'catalog',
  import: 'import',
};

export function isIncidentOpenedVia(value: unknown): value is IncidentOpenedVia {
  return typeof value === 'string' && (INCIDENT_OPENED_VIA as readonly string[]).includes(value);
}

/**
 * Resolve how an incident was opened. System channels are forced; agents may
 * only pick phone, walk-in, email, or ESS. Clients cannot spoof monitoring/import.
 */
export function resolveOpenedVia(input: {
  requested?: unknown;
  forced?: IncidentOpenedVia;
  agentCreate?: boolean;
  apiDefault?: boolean;
}): IncidentOpenedVia {
  if (input.forced) return input.forced;
  if (input.agentCreate) {
    if (isIncidentOpenedVia(input.requested) && AGENT_OPENED_VIA.includes(input.requested)) {
      return input.requested;
    }
    return 'phone';
  }
  if (input.apiDefault) {
    if (isIncidentOpenedVia(input.requested) && AGENT_OPENED_VIA.includes(input.requested)) {
      return input.requested;
    }
    return 'api';
  }
  if (isIncidentOpenedVia(input.requested) && SYSTEM_FORCED[input.requested]) {
    return SYSTEM_FORCED[input.requested];
  }
  return 'api';
}
