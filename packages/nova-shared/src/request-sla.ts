/* SPDX-License-Identifier: AGPL-3.0-only */
import { dueIsoFromHours, type BusinessCalendarData } from './sla-calendar';

export type RequestSlaQueryable = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

type SlaMatch = {
  responseDueAt: string | null;
  resolutionDueAt: string | null;
  slaDefinitionId: string | null;
  warningPct: number;
};

const REQUEST_OPEN = new Set(['submitted', 'pending_approval', 'approved', 'in_progress']);
const REQUEST_TERMINAL = new Set(['fulfilled', 'cancelled', 'rejected']);
const TASK_OPEN = new Set(['pending', 'in_progress']);

type CalendarRow = { id: string; timezone: string };
type HourRow = { day_of_week: number; start_time: string; end_time: string };
type HolidayRow = { holiday_date: string; recurs_annually: boolean };

export async function loadRequestSlaCalendar(
  client: RequestSlaQueryable,
): Promise<BusinessCalendarData | null> {
  const cal = await client.query(
    `SELECT id, timezone
     FROM business_calendars
     WHERE is_default = true
     ORDER BY created_at ASC
     LIMIT 1`,
  );
  const row = cal.rows?.[0] as CalendarRow | undefined;
  if (!row) return null;

  const [hoursRes, holidaysRes] = await Promise.all([
    client.query(
      `SELECT day_of_week, start_time::text AS start_time, end_time::text AS end_time
       FROM business_hours WHERE calendar_id = $1
       ORDER BY day_of_week, start_time`,
      [row.id],
    ),
    client.query(
      `SELECT holiday_date::text AS holiday_date, recurs_annually
       FROM holidays WHERE calendar_id = $1`,
      [row.id],
    ),
  ]);

  const holidayRows = holidaysRes.rows as HolidayRow[];
  return {
    timezone: String(row.timezone || 'UTC'),
    hours: (hoursRes.rows as HourRow[]).map((h) => ({
      dayOfWeek: Number(h.day_of_week),
      startTime: String(h.start_time),
      endTime: String(h.end_time),
    })),
    holidays: holidayRows
      .filter((h) => !h.recurs_annually)
      .map((h) => String(h.holiday_date).slice(0, 10)),
    recurringHolidays: holidayRows
      .filter((h) => h.recurs_annually)
      .map((h) => String(h.holiday_date).slice(5, 10)),
  };
}

async function matchSlaDefinition(
  client: RequestSlaQueryable,
  processType: 'request' | 'task',
  serviceId: string | null,
  from: Date,
  fallbackHours: number | null,
): Promise<SlaMatch> {
  const rows = await client.query(
    `SELECT id, resolution_hours, response_hours, warning_pct
     FROM sla_definitions sd
     WHERE sd.process_type = $1
       AND sd.is_active = true
       AND sd.condition_priority IS NULL
       AND sd.condition_impact IS NULL
       AND sd.condition_urgency IS NULL
       AND sd.condition_category IS NULL
       AND sd.condition_category_id IS NULL
       AND (sd.condition_service_id IS NULL OR sd.condition_service_id = $2)
     ORDER BY
       CASE WHEN sd.condition_service_id IS NOT NULL THEN 0 ELSE 1 END,
       sd.sort_order ASC,
       sd.name ASC
     LIMIT 1`,
    [processType, serviceId],
  );
  const def = rows.rows?.[0];
  const calendar = await loadRequestSlaCalendar(client);
  if (def) {
    return {
      responseDueAt: dueIsoFromHours(Number(def.response_hours ?? 0), from, calendar),
      resolutionDueAt: dueIsoFromHours(Number(def.resolution_hours ?? 0), from, calendar),
      slaDefinitionId: def.id ? String(def.id) : null,
      warningPct: Number(def.warning_pct ?? 80),
    };
  }
  const hours = fallbackHours != null && Number.isFinite(fallbackHours) ? Number(fallbackHours) : 0;
  return {
    responseDueAt: null,
    resolutionDueAt: dueIsoFromHours(hours, from, calendar),
    slaDefinitionId: null,
    warningPct: 80,
  };
}

function asDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

/** Stamp request SLA clocks after insert. Pauses while the request waits for approval. */
export async function applyRequestSlaClock(
  client: RequestSlaQueryable,
  requestId: string,
  from: Date = new Date(),
): Promise<void> {
  const loaded = await client.query(
    `SELECT r.id, r.status, r.created_at, r.priority, si.sla_hours
     FROM requests r
     JOIN service_items si ON si.id = r.service_item_id
     WHERE r.id = $1`,
    [requestId],
  );
  const row = loaded.rows[0];
  if (!row) return;
  const existing = await client.query(
    `SELECT sla_due_at, response_due_at FROM requests WHERE id = $1`,
    [requestId],
  );
  if (existing.rows[0]?.sla_due_at || existing.rows[0]?.response_due_at) return;

  const started = from ?? asDate(row.created_at);
  const match = await matchSlaDefinition(
    client,
    'request',
    null,
    started,
    row.sla_hours == null ? 72 : Number(row.sla_hours),
  );
  const status = String(row.status);
  const paused = status === 'pending_approval';
  const responded = status === 'in_progress' || status === 'approved' || status === 'fulfilled';

  await client.query(
    `UPDATE requests
        SET sla_definition_id = $2,
            sla_due_at = $3,
            response_due_at = $4,
            sla_paused_at = CASE WHEN $5 THEN COALESCE(sla_paused_at, $6) ELSE sla_paused_at END,
            responded_at = CASE WHEN $7 THEN COALESCE(responded_at, $6) ELSE responded_at END,
            sla_breached = CASE
              WHEN $3::timestamptz IS NOT NULL AND NOT $5 AND $3::timestamptz < $6 THEN true
              ELSE sla_breached
            END
      WHERE id = $1`,
    [
      requestId,
      match.slaDefinitionId,
      match.resolutionDueAt,
      match.responseDueAt,
      paused,
      started.toISOString(),
      responded,
    ],
  );
}

function resumeDue(due: unknown, pausedAt: unknown, now: Date): string | null {
  if (!due) return null;
  const dueDate = asDate(due);
  if (!pausedAt) return dueDate.toISOString();
  const paused = asDate(pausedAt);
  const delta = Math.max(0, now.getTime() - paused.getTime());
  return new Date(dueDate.getTime() + delta).toISOString();
}

/** Keep request SLA pause/resume/response in sync with status changes. */
export async function syncRequestSlaForStatus(
  client: RequestSlaQueryable,
  requestId: string,
  nextStatus: string,
  now: Date = new Date(),
): Promise<void> {
  const loaded = await client.query(
    `SELECT status, sla_due_at, response_due_at, sla_paused_at, sla_paused_ms, responded_at, sla_breached
     FROM requests WHERE id = $1`,
    [requestId],
  );
  const row = loaded.rows[0];
  if (!row) return;
  if (!row.sla_due_at && !row.response_due_at) {
    await applyRequestSlaClock(client, requestId, now);
  }

  const current = (await client.query(
    `SELECT sla_due_at, response_due_at, sla_paused_at, sla_paused_ms, responded_at
     FROM requests WHERE id = $1`,
    [requestId],
  )).rows[0];
  if (!current) return;

  if (nextStatus === 'pending_approval') {
    await client.query(
      `UPDATE requests
          SET sla_paused_at = COALESCE(sla_paused_at, $2)
        WHERE id = $1`,
      [requestId, now.toISOString()],
    );
    return;
  }

  const pausedAt = current.sla_paused_at;
  const pausedMs = Number(current.sla_paused_ms ?? 0);
  let nextPausedMs = pausedMs;
  let slaDue = current.sla_due_at ? asDate(current.sla_due_at).toISOString() : null;
  let responseDue = current.response_due_at ? asDate(current.response_due_at).toISOString() : null;
  if (pausedAt) {
    const paused = asDate(pausedAt);
    nextPausedMs += Math.max(0, now.getTime() - paused.getTime());
    slaDue = resumeDue(current.sla_due_at, pausedAt, now);
    responseDue = resumeDue(current.response_due_at, pausedAt, now);
  }

  const responded = nextStatus === 'in_progress' || nextStatus === 'approved' || nextStatus === 'fulfilled';
  const terminal = REQUEST_TERMINAL.has(nextStatus);
  const breached = Boolean(
    slaDue && new Date(slaDue).getTime() < now.getTime() && nextStatus !== 'cancelled' && nextStatus !== 'rejected',
  );

  await client.query(
    `UPDATE requests
        SET sla_paused_at = NULL,
            sla_paused_ms = $2,
            sla_due_at = $3,
            response_due_at = $4,
            responded_at = CASE WHEN $5 THEN COALESCE(responded_at, $6) ELSE responded_at END,
            sla_breached = CASE WHEN $7 THEN sla_breached OR $8 ELSE sla_breached END,
            response_breached = CASE
              WHEN $5 AND response_due_at IS NOT NULL AND COALESCE(responded_at, $6) > response_due_at
              THEN true
              ELSE response_breached
            END
      WHERE id = $1`,
    [
      requestId,
      nextPausedMs,
      slaDue,
      responseDue,
      responded,
      now.toISOString(),
      terminal || REQUEST_OPEN.has(nextStatus),
      breached && nextStatus === 'fulfilled',
    ],
  );
}

/** Start a task SLA clock when the task becomes active. */
export async function startRequestTaskSlaClock(
  client: RequestSlaQueryable,
  taskId: string,
  from: Date = new Date(),
): Promise<void> {
  const loaded = await client.query(
    `SELECT rt.id, rt.status, rt.sla_hours, rt.sla_due_at
     FROM request_tasks rt
     WHERE rt.id = $1`,
    [taskId],
  );
  const row = loaded.rows[0];
  if (!row) return;
  if (!TASK_OPEN.has(String(row.status)) && String(row.status) !== 'in_progress') return;
  if (row.sla_due_at) return;

  const fallback = row.sla_hours == null ? null : Number(row.sla_hours);
  const match = await matchSlaDefinition(
    client,
    'task',
    null,
    from,
    fallback,
  );
  if (!match.resolutionDueAt && fallback == null) return;

  await client.query(
    `UPDATE request_tasks
        SET sla_definition_id = $2,
            sla_due_at = $3,
            sla_hours = COALESCE(sla_hours, $4)
      WHERE id = $1`,
    [taskId, match.slaDefinitionId, match.resolutionDueAt, fallback],
  );
}

export async function copyRequestTaskSlaHours(
  client: RequestSlaQueryable,
  taskId: string,
  slaHours: number | null,
): Promise<void> {
  await client.query(
    `UPDATE request_tasks SET sla_hours = $2 WHERE id = $1`,
    [taskId, slaHours],
  );
}

export async function completeRequestTaskSlaClock(
  client: RequestSlaQueryable,
  taskId: string,
  completedAt: Date = new Date(),
): Promise<void> {
  await client.query(
    `UPDATE request_tasks
        SET sla_breached = CASE
          WHEN sla_due_at IS NOT NULL AND sla_due_at < $2 THEN true
          ELSE sla_breached
        END
      WHERE id = $1`,
    [taskId, completedAt.toISOString()],
  );
}

export function warningReached(dueAt: Date, startedAt: Date, warningPct: number, now: Date): boolean {
  const pct = Number.isFinite(warningPct) ? Math.min(99, Math.max(1, warningPct)) : 80;
  const span = Math.max(0, dueAt.getTime() - startedAt.getTime());
  const warningAt = dueAt.getTime() - Math.floor(span * ((100 - pct) / 100));
  return now.getTime() >= warningAt;
}
