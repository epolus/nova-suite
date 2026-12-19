/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { alertHealthBand, scoreServiceHealth } from './score';

describe('alertHealthBand', () => {
  it('treats page and error as critical', () => {
    expect(alertHealthBand('page')).toBe('critical');
    expect(alertHealthBand('ERROR')).toBe('critical');
    expect(alertHealthBand('critical')).toBe('critical');
  });

  it('treats warning severities as warning and the rest as info', () => {
    expect(alertHealthBand('warning')).toBe('warning');
    expect(alertHealthBand('info')).toBe('info');
  });
});

describe('scoreServiceHealth', () => {
  const quiet = {
    openP1P2: 0,
    openMajorIncidents: 0,
    slaBreached: 0,
    criticalAlerts: 0,
    warningAlerts: 0,
  };

  it('marks a service critical for P1/P2, major incidents, or critical alerts', () => {
    expect(scoreServiceHealth({ ...quiet, openP1P2: 1 })).toBe('critical');
    expect(scoreServiceHealth({ ...quiet, openMajorIncidents: 1 })).toBe('critical');
    expect(scoreServiceHealth({ ...quiet, criticalAlerts: 1 })).toBe('critical');
  });

  it('marks a service warning for SLA breach or warning alerts', () => {
    expect(scoreServiceHealth({ ...quiet, slaBreached: 1 })).toBe('warning');
    expect(scoreServiceHealth({ ...quiet, warningAlerts: 2 })).toBe('warning');
  });

  it('stays ok when nothing is open', () => {
    expect(scoreServiceHealth(quiet)).toBe('ok');
  });
});
