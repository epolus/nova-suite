/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import type { PoolClient } from 'pg';
import {
  authenticate,
  getRequestClient,
  releaseTenantClient,
  setTenantRLS,
} from '../../middleware/auth';
import { validateBody, validateQuery } from '../../middleware/validate';
import {
  addProblemJournalSchema,
  createProblemSchema,
  paginationSchema,
  problemLifecycleSchema,
  updateProblemSchema,
  updateProblemTaskSchema,
} from '../../domain/schemas';
import { resolveProblemPriority } from '../../domain/problem-priority';
import {
  applyProblemLifecycle,
  communicateProblemOutcome,
  copyTaskAnalysisToProblem,
  createChangeFromProblem,
  linkedChangeCount,
  listProblemChanges,
  writeProblemJournal,
} from './workflow';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { isAdminRole, hasProblemRole } from '../roles';
import { enqueueNotificationDispatchStartJob } from '../../temporal/workflow-start-queue';
import { resolveSlaDueAt } from '../../domain/sla';
import { canRetireKnownError } from '../../domain/known-errors';
import { usesStoredRecurrenceScan } from '../../domain/problem-recurrence';
import { appendPrefixColumnFilters, paginationMeta, sqlSortDirection } from '../../domain/list-query';
import {
  canWorkOnProblem,
  isProblemEnabledGroup,
  listProblemAssignmentGroups,
} from './permissions';
import { listProblemTaskQueue } from './task-queue';
import { loadCustomFieldsMap, upsertCustomFields } from '../../domain/custom-fields';
import {
  DEFAULT_RECURRENCE_THRESHOLD,
  DEFAULT_TITLE_SIMILARITY,
  PROBLEM_RECURRENCE_CANDIDATE_SQL,
} from '@nova-suite/shared';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

function hasElevatedProblemRole(req: Request): boolean {
  return hasProblemRole(req);
}

function problemActorFrom(req: Request) {
  return {
    id: req.user!.id,
    isAdmin: isAdminRole(req),
    hasElevatedProblemRole: hasElevatedProblemRole(req),
  };
}

router.get('/assignment-groups', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const groups = await listProblemAssignmentGroups(client);
    const ids = groups.map((group) => group.id);
    const members = ids.length === 0
      ? { rows: [] as Array<{ group_id: string; id: string; display_name: string }> }
      : await client.query(
        `SELECT agm.group_id, u.id, u.display_name
         FROM assignment_group_members agm
         JOIN users u ON u.id = agm.user_id
         WHERE agm.tenant_id = current_tenant_id()
           AND agm.group_id = ANY($1::uuid[])
         ORDER BY u.display_name`,
        [ids],
      );
    const membersByGroup = new Map<string, Array<{ id: string; display_name: string }>>();
    for (const row of members.rows) {
      const list = membersByGroup.get(String(row.group_id)) || [];
      list.push({ id: String(row.id), display_name: String(row.display_name) });
      membersByGroup.set(String(row.group_id), list);
    }
    res.json({
      assignment_groups: groups.map((group) => ({
        ...group,
        members: membersByGroup.get(group.id) || [],
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/incidents/search', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const q = String(req.query.q || '').trim();
    if (!q) return void res.json({ incidents: [] });
    const rows = await client.query(
      `SELECT i.id, i.number, i.title, i.status
       FROM incidents i
       WHERE i.tenant_id = current_tenant_id()
         AND (i.number ILIKE $1 OR i.title ILIKE $1)
       ORDER BY i.updated_at DESC
       LIMIT 25`,
      [`%${q}%`],
    );
    res.json({ incidents: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/incidents/recurrence-candidates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasElevatedProblemRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const threshold = Math.max(2, Number(req.query.threshold) || DEFAULT_RECURRENCE_THRESHOLD);
    const similarity = Math.min(1, Math.max(0.1, Number(req.query.similarity) || DEFAULT_TITLE_SIMILARITY));

    const scan = await client.query(
      `SELECT scanned_at FROM problem_recurrence_scans WHERE tenant_id = current_tenant_id()`,
    );
    const scannedAt = scan.rows[0]?.scanned_at ?? null;
    if (usesStoredRecurrenceScan(scannedAt !== null, threshold, similarity)) {
      const stored = await client.query(
        `SELECT
           c.seed_incident_id AS seed_id,
           c.representative_title,
           c.configuration_item_id,
           c.service_id,
           ci.display_name AS configuration_item_name,
           s.name AS service_name,
           c.incident_ids,
           c.incidents,
           c.incident_count,
           c.avg_similarity
         FROM problem_recurrence_candidates c
         LEFT JOIN configuration_items ci ON ci.id = c.configuration_item_id AND ci.tenant_id = c.tenant_id
         LEFT JOIN services s ON s.id = c.service_id AND s.tenant_id = c.tenant_id
         WHERE c.tenant_id = current_tenant_id()
         ORDER BY c.incident_count DESC, c.avg_similarity DESC
         LIMIT 50`,
      );
      res.json({
        candidates: stored.rows,
        threshold,
        similarity,
        scanned_at: scannedAt,
      });
      return;
    }

    const rows = await client.query(PROBLEM_RECURRENCE_CANDIDATE_SQL, [similarity, threshold]);
    res.json({
      candidates: rows.rows,
      threshold,
      similarity,
      scanned_at: null,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/from-recurring-incidents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasElevatedProblemRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const b = req.body || {};
    const incidentIds: string[] = Array.isArray(b.incident_ids)
      ? b.incident_ids.map((x: unknown) => String(x)).filter(Boolean)
      : [];
    if (incidentIds.length < 2) throw new AppError(400, 'incident_ids must include at least 2 incidents');
    if (!b.assignment_group_id) throw new AppError(400, 'assignment_group_id is required');

    const createGroupOk = await isProblemEnabledGroup(client, b.assignment_group_id);
    if (!createGroupOk) throw new AppError(400, 'Assignment group is not enabled for Problem Management');

    const incidentsRes = await client.query(
      `SELECT id, number, title, configuration_item_id, service_id, status
       FROM incidents
       WHERE tenant_id = current_tenant_id()
         AND id = ANY($1::uuid[])
         AND status NOT IN ('resolved', 'closed', 'cancelled')`,
      [incidentIds],
    );
    if (incidentsRes.rows.length < 2) {
      throw new AppError(400, 'At least 2 open incidents are required to create a problem from recurrence');
    }

    const title = String(b.title || incidentsRes.rows[0].title || '').trim();
    if (!title) throw new AppError(400, 'title is required');

    const affectedCi = b.affected_ci
      || incidentsRes.rows.find((r: { configuration_item_id: string | null }) => r.configuration_item_id)?.configuration_item_id
      || null;

    const seq = await client.query(`SELECT nextval('problem_number_seq') AS n`);
    const number = `PRB${String(seq.rows[0].n).padStart(7, '0')}`;
    const urgency = b.urgency || 'medium';
    const impact = b.impact || 'medium';
    const priority = await resolveProblemPriority(client, impact, urgency);
    const slaDueAt = await resolveSlaDueAt(client, 'problem', {
      priority,
      impact,
      urgency,
      category: b.category || null,
      serviceId: null,
    });

    const description = b.description
      || `Created from ${incidentsRes.rows.length} recurring incidents: ${incidentsRes.rows.map((r: { number: string }) => r.number).join(', ')}`;

    const created = await client.query(
      `INSERT INTO problems (
         tenant_id, number, title, description, priority, impact, urgency, category, status,
         root_cause, symptoms, workaround, permanent_fix,
         reported_by, assigned_to, assignment_group_id, affected_ci, resolution_notes,
         sla_due_at, sla_breached
       ) VALUES (
         current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, 'new'::problem_status_enum,
         $8, $9, $10, $11,
         $12, $13, $14, $15, $16, $17, false
       ) RETURNING *`,
      [
        number,
        title,
        description,
        priority,
        impact,
        urgency,
        b.category || null,
        b.root_cause || null,
        b.symptoms || null,
        b.workaround || null,
        b.permanent_fix || null,
        b.reported_by || req.user!.id,
        b.assigned_to || null,
        b.assignment_group_id,
        affectedCi,
        b.resolution_notes || null,
        slaDueAt.resolutionDueAt,
      ],
    );
    const createdProblem = created.rows[0];

    for (const row of incidentsRes.rows) {
      await client.query(
        `INSERT INTO problem_incidents (tenant_id, problem_id, incident_id, relationship_type)
         VALUES (current_tenant_id(), $1, $2, 'caused_by')
         ON CONFLICT (tenant_id, problem_id, incident_id) DO UPDATE
         SET relationship_type = EXCLUDED.relationship_type`,
        [createdProblem.id, row.id],
      );
    }

    await client.query(
      `DELETE FROM problem_recurrence_candidates
       WHERE tenant_id = current_tenant_id()
         AND incident_ids && $1::uuid[]`,
      [incidentsRes.rows.map((r: { id: string }) => r.id)],
    );
    await client.query(
      `UPDATE problem_recurrence_scans
       SET candidate_count = (
         SELECT count(*)::int FROM problem_recurrence_candidates
         WHERE tenant_id = current_tenant_id()
       )
       WHERE tenant_id = current_tenant_id()`,
    );

    enqueueNotificationDispatchStartJob({
      tenantId: req.user!.tenant_id,
      entityType: 'problem',
      triggerKey: 'problem.created',
      entityId: String(createdProblem.id),
      actorUserId: req.user!.id,
    }).catch(() => {});

    res.status(201).json({
      ...createdProblem,
      linked_incident_ids: incidentsRes.rows.map((r: { id: string }) => r.id),
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/',
  validateQuery(paginationSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 20;
      const offset = (page - 1) * limit;

      const conditions: string[] = ['p.tenant_id = current_tenant_id()'];
      const params: unknown[] = [];
      let idx = 1;

      if (!hasElevatedProblemRole(req)) {
        conditions.push(`(p.reported_by = $${idx} OR p.assigned_to = $${idx})`);
        params.push(req.user!.id);
        idx++;
      }

      if (req.query.status) {
        conditions.push(`p.status = $${idx++}`);
        params.push(req.query.status);
      } else if (req.query.assigned_to_me === 'true' || req.query.my_groups === 'true' || req.query.open === 'true') {
        conditions.push(`p.status NOT IN ('resolved', 'closed', 'cancelled')`);
      }
      if (req.query.assigned_to_me === 'true') {
        conditions.push(`p.assigned_to = $${idx++}`);
        params.push(req.user!.id);
      }
      if (req.query.my_groups === 'true') {
        conditions.push(
          `p.assignment_group_id IN (SELECT group_id FROM assignment_group_members WHERE user_id = $${idx++})`,
        );
        params.push(req.user!.id);
      }
      if (req.query.priority) {
        conditions.push(`p.priority = $${idx++}`);
        params.push(req.query.priority);
      }
      if (req.query.assignment_group_id) {
        conditions.push(`p.assignment_group_id = $${idx++}`);
        params.push(req.query.assignment_group_id);
      }
      if (req.query.affected_ci) {
        conditions.push(`p.affected_ci = $${idx++}`);
        params.push(req.query.affected_ci);
      }
      if (req.query.search) {
        conditions.push(`(p.number ILIKE $${idx} OR p.title ILIKE $${idx} OR p.description ILIKE $${idx})`);
        params.push(`%${req.query.search}%`);
        idx++;
      }

      const cfMap: Record<string, string> = {
        number: 'p.number',
        title: 'p.title',
        status: 'p.status::text',
        priority: 'p.priority::text',
        category: 'p.category',
        assignment_group_name: 'ag.name',
        assigned_to_name: 'u.display_name',
        reported_by_name: 'r.display_name',
      };
      idx = appendPrefixColumnFilters(req.query as Record<string, unknown>, cfMap, conditions, params, idx);

      const where = `WHERE ${conditions.join(' AND ')}`;

      const allowedSortCols: Record<string, string> = {
        number: 'p.number',
        title: 'p.title',
        status: 'p.status',
        priority: 'p.priority',
        category: 'p.category',
        assignment_group_name: 'ag.name',
        assigned_to_name: 'u.display_name',
        created_at: 'p.created_at',
        updated_at: 'p.updated_at',
        sla_due_at: 'p.sla_due_at',
      };
      const sortCol = allowedSortCols[String(req.query.sort_by || '')];
      const sortDir = sqlSortDirection(req.query.sort_dir);
      const orderClause = sortCol ? `ORDER BY ${sortCol} ${sortDir}` : 'ORDER BY p.created_at DESC';

      const count = await client.query(
        `SELECT count(*)
         FROM problems p
         LEFT JOIN assignment_groups ag ON ag.id = p.assignment_group_id
         LEFT JOIN users u ON u.id = p.assigned_to
         LEFT JOIN users r ON r.id = p.reported_by
         ${where}`,
        params,
      );
      const total = Number(count.rows[0]?.count || 0);

      params.push(limit, offset);
      const list = await client.query(
        `SELECT p.*,
                ag.name AS assignment_group_name,
                u.display_name AS assigned_to_name,
                r.display_name AS reported_by_name,
                ci.display_name AS affected_ci_name,
                COALESCE(pi_stats.incident_count, 0)::int AS incident_count,
                COALESCE(pi_stats.open_incident_count, 0)::int AS open_incident_count
         FROM problems p
         LEFT JOIN assignment_groups ag ON ag.id = p.assignment_group_id
         LEFT JOIN users u ON u.id = p.assigned_to
         LEFT JOIN users r ON r.id = p.reported_by
         LEFT JOIN configuration_items ci ON ci.id = p.affected_ci
         LEFT JOIN (
           SELECT pi.problem_id,
                  count(*) AS incident_count,
                  count(*) FILTER (WHERE i.status NOT IN ('resolved', 'closed', 'cancelled')) AS open_incident_count
           FROM problem_incidents pi
           JOIN incidents i ON i.id = pi.incident_id
           WHERE pi.tenant_id = current_tenant_id()
           GROUP BY pi.problem_id
         ) pi_stats ON pi_stats.problem_id = p.id
         ${where}
         ${orderClause}
         LIMIT $${idx} OFFSET $${idx + 1}`,
        params,
      );

      res.json({
        problems: list.rows,
        pagination: paginationMeta(page, limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/nav', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const currentId = String(req.query.current || '');
    if (!currentId) return void res.json({ prev_id: null, next_id: null });

    const conditions: string[] = ['p.tenant_id = current_tenant_id()'];
    const params: unknown[] = [];
    let idx = 1;

    if (!hasElevatedProblemRole(req)) {
      conditions.push(`(p.reported_by = $${idx} OR p.assigned_to = $${idx})`);
      params.push(req.user!.id);
      idx++;
    }
    if (req.query.status) { conditions.push(`p.status = $${idx++}`); params.push(req.query.status); }
    if (req.query.priority) { conditions.push(`p.priority = $${idx++}`); params.push(req.query.priority); }
    if (req.query.assignment_group_id) { conditions.push(`p.assignment_group_id = $${idx++}`); params.push(req.query.assignment_group_id); }
    if (req.query.affected_ci) { conditions.push(`p.affected_ci = $${idx++}`); params.push(req.query.affected_ci); }
    if (req.query.search) {
      conditions.push(`(p.number ILIKE $${idx} OR p.title ILIKE $${idx} OR p.description ILIKE $${idx})`);
      params.push(`%${req.query.search}%`);
      idx++;
    }
    const where = `WHERE ${conditions.join(' AND ')}`;

    const allowedSortCols: Record<string, string> = {
      number: 'p.number',
      title: 'p.title',
      status: 'p.status',
      priority: 'p.priority',
      category: 'p.category',
      assignment_group_name: 'ag.name',
      assigned_to_name: 'u.display_name',
      created_at: 'p.created_at',
      updated_at: 'p.updated_at',
    };
    const sortCol = allowedSortCols[String(req.query.sort_by || '')];
    const sortDir = sqlSortDirection(req.query.sort_dir);
    const orderClause = sortCol ? `ORDER BY ${sortCol} ${sortDir}` : 'ORDER BY p.created_at DESC';

    const rows = await client.query(
      `SELECT p.id
       FROM problems p
       LEFT JOIN assignment_groups ag ON ag.id = p.assignment_group_id
       LEFT JOIN users u ON u.id = p.assigned_to
       ${where}
       ${orderClause}`,
      params,
    );
    const ids: string[] = rows.rows.map((r: { id: string }) => r.id);
    const pos = ids.indexOf(currentId);
    res.json({
      prev_id: pos > 0 ? ids[pos - 1] : null,
      next_id: pos >= 0 && pos < ids.length - 1 ? ids[pos + 1] : null,
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/tasks',
  validateQuery(paginationSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 20;
      const result = await listProblemTaskQueue(
        client,
        req.user!.id,
        req.query as Record<string, unknown>,
        page,
        limit,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get('/known-errors', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasElevatedProblemRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const q = String(req.query.q || '').trim();
    const activeOnly = String(req.query.active || 'true') !== 'false';
    const params: unknown[] = [];
    const conditions = ['ke.tenant_id = current_tenant_id()'];
    if (activeOnly) conditions.push('ke.is_active = true');
    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(
        ke.title ILIKE $1 OR ke.symptoms ILIKE $1 OR ke.workaround ILIKE $1
        OR COALESCE(ke.root_cause, '') ILIKE $1 OR p.number ILIKE $1
        OR COALESCE(ci.display_name, '') ILIKE $1 OR COALESCE(ci.name, '') ILIKE $1
      )`);
    }
    const rows = await client.query(
      `SELECT ke.*,
              p.number AS problem_number,
              p.title AS problem_title,
              p.affected_ci,
              ci.display_name AS affected_ci_name,
              ka.number AS kb_article_number,
              ka.title AS kb_article_title
       FROM known_errors ke
       JOIN problems p ON p.id = ke.problem_id AND p.tenant_id = ke.tenant_id
       LEFT JOIN configuration_items ci ON ci.id = p.affected_ci AND ci.tenant_id = p.tenant_id
       LEFT JOIN knowledge_articles ka ON ka.id = ke.kb_article_id AND ka.tenant_id = ke.tenant_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ke.updated_at DESC
       LIMIT 100`,
      params,
    );
    res.json({ known_errors: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/by-ci/:ciId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT id, number, title, status, priority, updated_at
       FROM problems
       WHERE tenant_id = current_tenant_id()
         AND affected_ci = $1
       ORDER BY updated_at DESC`,
      [req.params.ciId],
    );
    res.json({ problems: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const row = await client.query(
      `SELECT p.*,
              ag.name AS assignment_group_name,
              u.display_name AS assigned_to_name,
              r.display_name AS reported_by_name,
              ci.display_name AS affected_ci_name,
              dup.number AS duplicate_of_number,
              COALESCE(pi_stats.incident_count, 0)::int AS incident_count,
              COALESCE(pi_stats.open_incident_count, 0)::int AS open_incident_count
       FROM problems p
       LEFT JOIN assignment_groups ag ON ag.id = p.assignment_group_id
       LEFT JOIN users u ON u.id = p.assigned_to
       LEFT JOIN users r ON r.id = p.reported_by
       LEFT JOIN configuration_items ci ON ci.id = p.affected_ci
       LEFT JOIN problems dup ON dup.id = p.duplicate_of_id AND dup.tenant_id = p.tenant_id
       LEFT JOIN (
         SELECT pi.problem_id,
                count(*) AS incident_count,
                count(*) FILTER (WHERE i.status NOT IN ('resolved', 'closed', 'cancelled')) AS open_incident_count
         FROM problem_incidents pi
         JOIN incidents i ON i.id = pi.incident_id
         WHERE pi.tenant_id = current_tenant_id()
         GROUP BY pi.problem_id
       ) pi_stats ON pi_stats.problem_id = p.id
       WHERE p.id = $1 AND p.tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (row.rows.length === 0) throw NotFound('Problem not found');
    const problem = row.rows[0];
    if (!hasElevatedProblemRole(req) && problem.reported_by !== req.user!.id && problem.assigned_to !== req.user!.id) {
      throw new AppError(403, 'Insufficient permissions');
    }
    problem.custom_fields = await loadCustomFieldsMap(client, 'problem', String(problem.id));
    res.json(problem);
  } catch (err) {
    next(err);
  }
});

router.post('/', validateBody(createProblemSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasElevatedProblemRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const b = req.body || {};

    if (!b.assignment_group_id) {
      throw new AppError(400, 'assignment_group_id is required');
    }
    const createGroupOk = await isProblemEnabledGroup(client, b.assignment_group_id);
    if (!createGroupOk) throw new AppError(400, 'Assignment group is not enabled for Problem Management');

    const seq = await client.query(`SELECT nextval('problem_number_seq') AS n`);
    const number = `PRB${String(seq.rows[0].n).padStart(7, '0')}`;
    const impact = b.impact || 'medium';
    const urgency = b.urgency || 'medium';
    const priority = await resolveProblemPriority(client, impact, urgency);
    const sla = await resolveSlaDueAt(client, 'problem', {
      priority,
      impact,
      urgency,
      category: b.category || null,
      serviceId: null,
    });
    const created = await client.query(
      `INSERT INTO problems (
         tenant_id, number, title, description, priority, impact, urgency, category, status,
         root_cause, symptoms, workaround, permanent_fix,
         reported_by, assigned_to, assignment_group_id, affected_ci, resolution_notes,
         sla_due_at, sla_breached
       ) VALUES (
         current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, 'new'::problem_status_enum,
         $8, $9, $10, $11,
         $12, $13, $14, $15, $16, $17, false
       ) RETURNING *`,
      [
        number,
        b.title,
        b.description || null,
        priority,
        impact,
        urgency,
        b.category || null,
        b.root_cause || null,
        b.symptoms || null,
        b.workaround || null,
        b.permanent_fix || null,
        b.reported_by || req.user!.id,
        b.assigned_to || null,
        b.assignment_group_id || null,
        b.affected_ci || null,
        b.resolution_notes || null,
        sla.resolutionDueAt,
      ],
    );
    const createdProblem = created.rows[0];
    await upsertCustomFields(client, 'problem', String(createdProblem.id), b.custom_fields ?? {}, 'create');
    createdProblem.custom_fields = await loadCustomFieldsMap(client, 'problem', String(createdProblem.id));
    enqueueNotificationDispatchStartJob({
      tenantId: req.user!.tenant_id,
      entityType: 'problem',
      triggerKey: 'problem.created',
      entityId: String(createdProblem.id),
      actorUserId: req.user!.id,
    }).catch(() => {});
    res.status(201).json(createdProblem);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', validateBody(updateProblemSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const currentRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (currentRes.rows.length === 0) throw NotFound('Problem not found');
    const current = currentRes.rows[0];

    const canWork = await canWorkOnProblem(client, problemActorFrom(req), current);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const updates = req.body || {};
    if (
      updates.assignment_group_id !== undefined
      && (updates.assignment_group_id === null || String(updates.assignment_group_id).trim() === '')
    ) {
      throw new AppError(400, 'assignment_group_id is required');
    }
    const effectiveAssignmentGroupId = updates.assignment_group_id ?? current.assignment_group_id;
    if (!effectiveAssignmentGroupId) {
      throw new AppError(400, 'assignment_group_id is required');
    }
    if (updates.assignment_group_id !== undefined) {
      const ok = await isProblemEnabledGroup(client, updates.assignment_group_id);
      if (!ok) throw new AppError(400, 'Assignment group is not enabled for Problem Management');
    }

    if (updates.status !== undefined && String(updates.status) !== String(current.status)) {
      throw new AppError(400, 'Use a lifecycle action to change problem status');
    }

    const ALLOWED_PROBLEM_COLUMNS = new Set([
      'title',
      'description',
      'impact',
      'urgency',
      'category',
      'root_cause',
      'symptoms',
      'workaround',
      'permanent_fix',
      'reported_by',
      'assigned_to',
      'assignment_group_id',
      'affected_ci',
      'resolution_notes',
    ]);
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    for (const [k, v] of Object.entries(updates)) {
      if (!ALLOWED_PROBLEM_COLUMNS.has(k)) continue;
      sets.push(`${k} = $${i++}`);
      vals.push(v);
    }
    const priorityInputsChanged = updates.impact !== undefined || updates.urgency !== undefined;
    const priority = priorityInputsChanged
      ? await resolveProblemPriority(
        client,
        String(updates.impact ?? current.impact),
        String(updates.urgency ?? current.urgency ?? 'medium'),
      )
      : String(current.priority || 'medium');
    if (priorityInputsChanged) {
      sets.push(`priority = $${i++}`);
      vals.push(priority);
    }
    if (
      priorityInputsChanged
      || updates.category !== undefined
    ) {
      if (!['resolved', 'closed', 'cancelled'].includes(String(current.status))) {
        const due = await resolveSlaDueAt(client, 'problem', {
          priority,
          impact: updates.impact ?? current.impact,
          urgency: updates.urgency ?? current.urgency,
          category: updates.category ?? current.category,
          serviceId: null,
        });
        sets.push(`sla_due_at = $${i++}`);
        vals.push(due.resolutionDueAt);
        sets.push('sla_breached = false');
      }
    }
    if (updates.custom_fields !== undefined) {
      await upsertCustomFields(client, 'problem', String(req.params.id), updates.custom_fields, 'update');
    }
    if (sets.length === 0) {
      current.custom_fields = await loadCustomFieldsMap(client, 'problem', String(req.params.id));
      return void res.json(current);
    }
    vals.push(req.params.id);
    const updated = await client.query(
      `UPDATE problems
       SET ${sets.join(', ')}
       WHERE id = $${i} AND tenant_id = current_tenant_id()
       RETURNING *`,
      vals,
    );
    const updatedProblem = updated.rows[0];
    updatedProblem.custom_fields = await loadCustomFieldsMap(client, 'problem', String(req.params.id));
    if (updates.assigned_to !== undefined && String(updates.assigned_to || '') !== String(current.assigned_to || '')) {
      await writeProblemJournal(
        client,
        String(req.params.id),
        req.user!.id,
        'assignment',
        updates.assigned_to ? 'Problem assigned.' : 'Problem unassigned.',
      );
      enqueueNotificationDispatchStartJob({
        tenantId: req.user!.tenant_id,
        entityType: 'problem',
        triggerKey: 'problem.assigned',
        entityId: String(req.params.id),
        actorUserId: req.user!.id,
      }).catch(() => {});
    }
    res.json(updatedProblem);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/incidents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query(
      'SELECT 1 FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()',
      [req.params.id],
    );
    if (parent.rows.length === 0) throw NotFound('Problem not found');
    const rows = await client.query(
      `SELECT pi.problem_id, pi.incident_id, pi.relationship_type, pi.created_at,
              i.number AS incident_number, i.title AS incident_title, i.status AS incident_status
       FROM problem_incidents pi
       JOIN incidents i ON i.id = pi.incident_id
       WHERE pi.problem_id = $1
         AND pi.tenant_id = current_tenant_id()
       ORDER BY pi.created_at DESC`,
      [req.params.id],
    );
    res.json({ incidents: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/tasks', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query(
      'SELECT 1 FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()',
      [req.params.id],
    );
    if (parent.rows.length === 0) throw NotFound('Problem not found');
    const rows = await client.query(
      `SELECT t.*, u.display_name AS assigned_to_name, ag.name AS assignment_group_name
       FROM problem_tasks t
       LEFT JOIN users u ON u.id = t.assigned_to
       LEFT JOIN assignment_groups ag ON ag.id = t.assignment_group_id
       WHERE t.tenant_id = current_tenant_id()
         AND t.problem_id = $1
       ORDER BY CASE t.status
         WHEN 'in_progress' THEN 0
         WHEN 'pending' THEN 1
         WHEN 'blocked' THEN 2
         ELSE 3
       END, t.created_at DESC`,
      [req.params.id],
    );
    res.json({ tasks: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/tasks', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const {
      title, description, task_type, status, assigned_to, assignment_group_id, due_date,
      cause_notes, workaround, proposed_fix,
    } = req.body || {};
    if (!title) throw new AppError(400, 'title is required');
    const created = await client.query(
      `INSERT INTO problem_tasks
       (tenant_id, problem_id, title, description, task_type, status, assigned_to, assignment_group_id, due_date, cause_notes, workaround, proposed_fix)
       VALUES (current_tenant_id(), $1, $2, $3, $4, COALESCE($5, 'pending'), $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        req.params.id, title, description || null, task_type || null, status || null,
        assigned_to || null, assignment_group_id || null, due_date || null,
        cause_notes || null, workaround || null, proposed_fix || null,
      ],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) {
    next(err);
  }
});

const ALLOWED_PROBLEM_TASK_COLUMNS = new Set([
  'title',
  'description',
  'task_type',
  'is_active',
  'status',
  'assigned_to',
  'assignment_group_id',
  'due_date',
  'cause_notes',
  'workaround',
  'proposed_fix',
]);

router.patch('/:id/tasks/:taskId', validateBody(updateProblemTaskSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!ALLOWED_PROBLEM_TASK_COLUMNS.has(k)) continue;
      sets.push(`${k} = $${i++}`);
      vals.push(v);
    }
    if (req.body?.status === 'completed') sets.push(`completed_at = now()`);
    if (sets.length === 0) return void res.json({ success: true });
    vals.push(req.params.id, req.params.taskId);
    const updated = await client.query(
      `UPDATE problem_tasks
       SET ${sets.join(', ')}
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $${i}
         AND id = $${i + 1}
       RETURNING *`,
      vals,
    );
    if (updated.rows.length === 0) throw NotFound('Problem task not found');
    res.json(updated.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/tasks/:taskId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    await client.query(
      `DELETE FROM problem_tasks
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $1
         AND id = $2`,
      [req.params.id, req.params.taskId],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

async function resolveKbArticleId(
  client: PoolClient,
  kbArticleId: unknown,
): Promise<string | null | undefined> {
  if (kbArticleId === undefined) return undefined;
  if (kbArticleId === null || kbArticleId === '') return null;
  const article = await client.query(
    `SELECT id FROM knowledge_articles
     WHERE tenant_id = current_tenant_id() AND id = $1`,
    [String(kbArticleId)],
  );
  if (article.rows.length === 0) throw new AppError(400, 'kb_article_id not found');
  return String(kbArticleId);
}

const KNOWN_ERROR_SELECT = `SELECT ke.*,
       ka.number AS kb_article_number,
       ka.title AS kb_article_title
FROM known_errors ke
LEFT JOIN knowledge_articles ka ON ka.id = ke.kb_article_id AND ka.tenant_id = current_tenant_id()`;

router.get('/:id/known-errors', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query(
      'SELECT 1 FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()',
      [req.params.id],
    );
    if (parent.rows.length === 0) throw NotFound('Problem not found');
    const rows = await client.query(
      `${KNOWN_ERROR_SELECT}
       WHERE ke.tenant_id = current_tenant_id()
         AND ke.problem_id = $1
       ORDER BY ke.is_active DESC, ke.updated_at DESC`,
      [req.params.id],
    );
    res.json({ known_errors: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/known-errors', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    const { title, symptoms, workaround, root_cause, permanent_fix_eta, tags, severity, is_active, kb_article_id } = req.body || {};
    if (!title || !symptoms || !workaround) throw new AppError(400, 'title, symptoms and workaround are required');
    const kbArticleId = await resolveKbArticleId(client, kb_article_id);
    const created = await client.query(
      `INSERT INTO known_errors
       (tenant_id, problem_id, title, symptoms, workaround, root_cause, permanent_fix_eta, tags, severity, is_active, kb_article_id)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, COALESCE($7, '{}'::text[]), $8, COALESCE($9, true), $10)
       RETURNING *`,
      [req.params.id, title, symptoms, workaround, root_cause || problemRes.rows[0].root_cause || null, permanent_fix_eta || null, Array.isArray(tags) ? tags : [], severity || null, is_active, kbArticleId ?? null],
    );
    const row = await client.query(
      `${KNOWN_ERROR_SELECT}
       WHERE ke.tenant_id = current_tenant_id() AND ke.id = $1`,
      [created.rows[0].id],
    );
    res.status(201).json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/known-errors/:knownErrorId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const allowed = new Set([
      'title', 'symptoms', 'workaround', 'root_cause', 'permanent_fix_eta', 'tags', 'severity', 'is_active', 'kb_article_id',
    ]);
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!allowed.has(k)) continue;
      if (k === 'kb_article_id') {
        const kbArticleId = await resolveKbArticleId(client, v);
        sets.push(`kb_article_id = $${i++}`);
        vals.push(kbArticleId ?? null);
        continue;
      }
      sets.push(`${k} = $${i++}`);
      vals.push(k === 'tags' && !Array.isArray(v) ? [] : v);
    }
    if (sets.length === 0) return void res.json({ success: true });
    if (req.body?.is_active === false) {
      const changes = await linkedChangeCount(client, String(req.params.id));
      if (!canRetireKnownError(problemRes.rows[0].permanent_fix, changes)) {
        throw new AppError(400, 'A permanent fix or a linked change is required before closing a known error');
      }
    }
    vals.push(req.params.id, req.params.knownErrorId);
    const updated = await client.query(
      `UPDATE known_errors
       SET ${sets.join(', ')}
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $${i}
         AND id = $${i + 1}
       RETURNING id`,
      vals,
    );
    if (updated.rows.length === 0) throw NotFound('Known error not found');
    const row = await client.query(
      `${KNOWN_ERROR_SELECT}
       WHERE ke.tenant_id = current_tenant_id() AND ke.id = $1`,
      [updated.rows[0].id],
    );
    res.json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/known-errors/:knownErrorId/create-knowledge', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const known = await client.query(
      `SELECT * FROM known_errors
       WHERE tenant_id = current_tenant_id() AND problem_id = $1 AND id = $2`,
      [req.params.id, req.params.knownErrorId],
    );
    if (known.rows.length === 0) throw NotFound('Known error not found');
    const error = known.rows[0];
    const seq = await client.query(`SELECT nextval('kb_number_seq') AS n`);
    const number = `KB${String(seq.rows[0].n).padStart(7, '0')}`;
    const content = [
      '## Issue',
      '',
      String(error.title),
      '',
      '## Cause',
      '',
      String(error.root_cause || problemRes.rows[0].root_cause || ''),
      '',
      '## Symptoms',
      '',
      String(error.symptoms ?? ''),
      '',
      '## Workaround',
      '',
      String(error.workaround ?? ''),
    ].join('\n');
    const created = await client.query(
      `INSERT INTO knowledge_articles
         (tenant_id, number, title, content, template_key, version_no, status, author_id)
       VALUES (current_tenant_id(), $1, $2, $3, 'kcs', 1, 'draft', $4)
       RETURNING id, number`,
      [number, error.title, content, req.user!.id],
    );
    await client.query(
      `UPDATE known_errors SET kb_article_id = $2 WHERE id = $1`,
      [error.id, created.rows[0].id],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/known-errors/:knownErrorId/kb-article', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const kbArticleId = await resolveKbArticleId(client, req.body?.kb_article_id);
    if (!kbArticleId) throw new AppError(400, 'kb_article_id is required');

    const updated = await client.query(
      `UPDATE known_errors
       SET kb_article_id = $3
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $1
         AND id = $2
       RETURNING id`,
      [req.params.id, req.params.knownErrorId, kbArticleId],
    );
    if (updated.rows.length === 0) throw NotFound('Known error not found');
    const row = await client.query(
      `${KNOWN_ERROR_SELECT}
       WHERE ke.tenant_id = current_tenant_id() AND ke.id = $1`,
      [updated.rows[0].id],
    );
    res.json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/known-errors/:knownErrorId/kb-article', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');

    const updated = await client.query(
      `UPDATE known_errors
       SET kb_article_id = NULL
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $1
         AND id = $2
       RETURNING id`,
      [req.params.id, req.params.knownErrorId],
    );
    if (updated.rows.length === 0) throw NotFound('Known error not found');
    const row = await client.query(
      `${KNOWN_ERROR_SELECT}
       WHERE ke.tenant_id = current_tenant_id() AND ke.id = $1`,
      [updated.rows[0].id],
    );
    res.json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/incidents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const incidentId = req.body?.incident_id;
    const relationshipType = req.body?.relationship_type || 'caused_by';
    if (!incidentId) throw new AppError(400, 'incident_id is required');
    await client.query(
      `INSERT INTO problem_incidents (tenant_id, problem_id, incident_id, relationship_type)
       VALUES (current_tenant_id(), $1, $2, $3)
       ON CONFLICT (tenant_id, problem_id, incident_id) DO UPDATE
       SET relationship_type = EXCLUDED.relationship_type`,
      [req.params.id, incidentId, relationshipType],
    );
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/journal', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query(
      'SELECT 1 FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()',
      [req.params.id],
    );
    if (parent.rows.length === 0) throw NotFound('Problem not found');
    const rows = await client.query(
      `SELECT j.*, u.display_name AS author_name
       FROM problem_journal j
       JOIN users u ON u.id = j.author_id
       WHERE j.tenant_id = current_tenant_id() AND j.problem_id = $1
       ORDER BY j.created_at DESC`,
      [req.params.id],
    );
    res.json({ entries: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/journal', validateBody(addProblemJournalSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    const created = await client.query(
      `INSERT INTO problem_journal (tenant_id, problem_id, author_id, entry_type, content, is_customer_visible)
       VALUES (current_tenant_id(), $1, $2, $3, $4, COALESCE($5, false))
       RETURNING *`,
      [req.params.id, req.user!.id, req.body.entry_type || 'work_note', req.body.content, req.body.is_customer_visible],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/lifecycle', validateBody(problemLifecycleSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    const updated = await applyProblemLifecycle(
      client,
      { id: req.user!.id, tenantId: req.user!.tenant_id },
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/communicate-workaround', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    res.json(await communicateProblemOutcome(client, { id: req.user!.id, tenantId: req.user!.tenant_id }, String(req.params.id), 'workaround'));
  } catch (err) {
    next(err);
  }
});

router.post('/:id/communicate-fix', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    res.json(await communicateProblemOutcome(client, { id: req.user!.id, tenantId: req.user!.tenant_id }, String(req.params.id), 'fix'));
  } catch (err) {
    next(err);
  }
});

router.get('/:id/changes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query(
      'SELECT 1 FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()',
      [req.params.id],
    );
    if (parent.rows.length === 0) throw NotFound('Problem not found');
    res.json({ changes: await listProblemChanges(client, String(req.params.id)) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/changes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    const kind = req.body?.kind === 'emergency' ? 'emergency' : 'normal';
    const created = await createChangeFromProblem(client, { id: req.user!.id }, String(req.params.id), kind);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/tasks/:taskId/copy-analysis', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const problemRes = await client.query(
      `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (problemRes.rows.length === 0) throw NotFound('Problem not found');
    const canWork = await canWorkOnProblem(client, problemActorFrom(req), problemRes.rows[0]);
    if (!canWork) throw new AppError(403, 'Only assigned problem group members or admins can work on this problem');
    res.json(await copyTaskAnalysisToProblem(client, req.user!.id, String(req.params.id), String(req.params.taskId)));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/incidents/:incidentId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await client.query(
      `DELETE FROM problem_incidents
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $1
         AND incident_id = $2`,
      [req.params.id, req.params.incidentId],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
