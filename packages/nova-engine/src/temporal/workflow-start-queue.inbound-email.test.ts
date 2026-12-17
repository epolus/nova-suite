/* SPDX-License-Identifier: AGPL-3.0-only */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const startInboundEmailPollSchedule = vi.fn();
const stopInboundEmailPollSchedule = vi.fn();
const setTenantContext = vi.fn();
const releaseTenantClient = vi.fn();
const queryMock = vi.fn();

vi.mock('./workflows', () => ({
  cancelDataSourceSchedule: vi.fn(),
  checkTemporalHealth: vi.fn(),
  startCatalogFulfillment: vi.fn(),
  startDataSourceSync: vi.fn(),
  startInboundEmailPollSchedule,
  startIncidentAutoClose: vi.fn(),
  startIncidentEscalation: vi.fn(),
  startKnowledgeApproval: vi.fn(),
  startMajorIncidentWorkflow: vi.fn(),
  startNotificationDispatch: vi.fn(),
  stopInboundEmailPollSchedule,
}));

vi.mock('../data/db', () => ({
  db: {
    getClient: vi.fn(async () => ({ query: queryMock })),
    setTenantContext,
    releaseTenantClient,
  },
}));

vi.mock('../logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe('reconcileInboundEmailPollSchedule', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    startInboundEmailPollSchedule.mockResolvedValue('inbound-email-poll-schedule');
    stopInboundEmailPollSchedule.mockResolvedValue(undefined);
    releaseTenantClient.mockResolvedValue(undefined);
    setTenantContext.mockResolvedValue(undefined);
  });

  it('starts the schedule when an active mailbox exists', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'tenant-1' }] })
      .mockResolvedValueOnce({ rows: [{}], rowCount: 1 });

    const { reconcileInboundEmailPollSchedule } = await import('./workflow-start-queue');
    await expect(reconcileInboundEmailPollSchedule()).resolves.toBe('started');
    expect(startInboundEmailPollSchedule).toHaveBeenCalledTimes(1);
    expect(stopInboundEmailPollSchedule).not.toHaveBeenCalled();
  });

  it('stops the schedule when no active mailbox exists', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'tenant-1' }, { id: 'tenant-2' }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const { reconcileInboundEmailPollSchedule } = await import('./workflow-start-queue');
    await expect(reconcileInboundEmailPollSchedule()).resolves.toBe('stopped');
    expect(stopInboundEmailPollSchedule).toHaveBeenCalledTimes(1);
    expect(startInboundEmailPollSchedule).not.toHaveBeenCalled();
  });
});
