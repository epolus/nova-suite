/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { catalogRequestStatusFromIncident } from './sync-catalog-request';

describe('catalogRequestStatusFromIncident', () => {
  it('fulfills the request when the incident is resolved or closed', () => {
    expect(catalogRequestStatusFromIncident('resolved')).toBe('fulfilled');
    expect(catalogRequestStatusFromIncident('closed')).toBe('fulfilled');
  });

  it('cancels the request when the incident is cancelled', () => {
    expect(catalogRequestStatusFromIncident('cancelled')).toBe('cancelled');
  });

  it('keeps the request in progress while the incident is open', () => {
    expect(catalogRequestStatusFromIncident('new')).toBe('in_progress');
    expect(catalogRequestStatusFromIncident('pending')).toBe('in_progress');
  });
});
