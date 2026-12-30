/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Change Routes ───
// Thin HTTP layer: auth, validation, response shaping, Temporal enqueue
// side effects. DB / business logic lives in the sibling service modules
// (permissions, list, mutations, workflow, conflicts, config, risk, journal).
import { Router, Request, Response, NextFunction } from 'express';
import {
  authenticate,
  getRequestClient,
  releaseTenantClient,
  setTenantRLS,
} from '../../middleware/auth';
import { validateBody, validateQuery } from '../../middleware/validate';
import {
  addChangeJournalEntrySchema,
  changeApprovalDecisionSchema,
  changeTransitionSchema,
  createBlackoutSchema,
  createCabMeetingSchema,
  createChangeRiskQuestionSchema,
  createChangeSchema,
  createChangeTypeSchema,
  createChangeTaskSchema,
  createStandardTaskTemplateSchema,
  createStandardTemplateSchema,
  paginationSchema,
  submitChangeRiskAssessmentSchema,
  updateBlackoutSchema,
  updateChangeRiskQuestionSchema,
  updateChangeSchema,
  updateChangeTypeSchema,
  updateChangeTaskSchema,
  updateStandardTaskTemplateSchema,
  updateStandardTemplateSchema,
} from '../../domain/schemas';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { hasAnyRole, hasChangeRole, isAdminRole } from '../roles';
import { enqueueNotificationDispatchStartJob } from '../../temporal/workflow-start-queue';
import { listChangeAssignmentGroups } from './permissions';
import { getChangeCalendar, getChangeNav, getChangeStats, listChanges } from './list';
import { listChangeConflicts } from './conflicts';
import { createChange, getChange, updateChange } from './mutations';
import { advanceChangeIfPhaseComplete, decideApproval, transitionChange } from './workflow';
import {
  createChangeTask,
  createTemplateTask,
  deleteTemplateTask,
  getChangeTask,
  listChangeTaskQueue,
  listChangeTasks,
  listTemplateTaskTemplates,
  updateChangeTask,
  updateTemplateTask,
} from './tasks';
import {
  addChangeToCabMeeting,
  createBlackout,
  createCabMeeting,
  createChangeType,
  createRiskQuestion,
  createStandardTemplate,
  deactivateRiskQuestion,
  listBlackouts,
  listCabMeetings,
  listChangeTypes,
  listRiskQuestions,
  listStandardTemplates,
  recordCabDecision,
  updateBlackout,
  updateChangeType,
  updateRiskQuestion,
  updateStandardTemplate,
} from './config';
import { getRiskAnswers, submitRiskAssessment } from './risk';
import { addJournalEntry, getAudit, getJournal } from './journal';
import type { ChangeActor } from './types';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

function actorFrom(req: Request): ChangeActor {
  return {
    id: req.user!.id,
    tenant_id: req.user!.tenant_id,
    isAdmin: isAdminRole(req),
    hasChangeRole: hasChangeRole(req),
    canOverrideBlockingConflicts: hasAnyRole(req, ['admin', 'change_manager']),
  };
}

router.get('/assignment-groups', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const assignment_groups = await listChangeAssignmentGroups(client);
    res.json({ assignment_groups });
  } catch (err) {
    next(err);
  }
});

router.get('/types', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const change_types = await listChangeTypes(client);
    res.json({ change_types });
  } catch (err) {
    next(err);
  }
});

router.post('/types', validateBody(createChangeTypeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const created = await createChangeType(client, req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch('/types/:id', validateBody(updateChangeTypeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const updated = await updateChangeType(client, String(req.params.id), req.body);
    if (!updated) return void res.json({ success: true });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get('/standard-templates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const templates = await listStandardTemplates(client);
    res.json({ templates });
  } catch (err) {
    next(err);
  }
});

router.post('/standard-templates', validateBody(createStandardTemplateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const created = await createStandardTemplate(client, req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch('/standard-templates/:id', validateBody(updateStandardTemplateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const updated = await updateStandardTemplate(client, String(req.params.id), req.body);
    if (!updated) return void res.json({ success: true });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get('/standard-templates/:id/task-templates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const task_templates = await listTemplateTaskTemplates(client, String(req.params.id));
    res.json({ task_templates });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/standard-templates/:id/task-templates',
  validateBody(createStandardTaskTemplateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
      const client = getRequestClient(req);
      const created = await createTemplateTask(client, String(req.params.id), req.body);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/standard-templates/:id/task-templates/:taskId',
  validateBody(updateStandardTaskTemplateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
      const client = getRequestClient(req);
      const updated = await updateTemplateTask(client, String(req.params.id), String(req.params.taskId), req.body);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  },
);

router.delete('/standard-templates/:id/task-templates/:taskId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    await deleteTemplateTask(client, String(req.params.id), String(req.params.taskId));
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/cab-meetings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const meetings = await listCabMeetings(client);
    res.json({ meetings });
  } catch (err) {
    next(err);
  }
});

router.post('/cab-meetings', validateBody(createCabMeetingSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const created = await createCabMeeting(client, actorFrom(req), req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post('/cab-meetings/:id/changes/:changeId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    await addChangeToCabMeeting(client, String(req.params.id), String(req.params.changeId));
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/cab-meetings/:id/changes/:changeId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const decision = req.body?.decision;
    const notes = req.body?.notes || null;
    if (!['approved', 'rejected', 'deferred'].includes(decision)) {
      throw new AppError(400, 'decision must be approved, rejected or deferred');
    }
    await recordCabDecision(client, String(req.params.id), String(req.params.changeId), decision, notes);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/blackouts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const blackouts = await listBlackouts(client);
    res.json({ blackouts });
  } catch (err) {
    next(err);
  }
});

router.post('/blackouts', validateBody(createBlackoutSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const created = await createBlackout(client, req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch('/blackouts/:id', validateBody(updateBlackoutSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const updated = await updateBlackout(client, String(req.params.id), req.body);
    if (!updated) return void res.json({ success: true });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get('/risk-questions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const includeInactive = String(req.query.include_inactive || '') === 'true';
    const questions = await listRiskQuestions(client, includeInactive && hasChangeRole(req));
    res.json({ questions });
  } catch (err) {
    next(err);
  }
});

router.post('/risk-questions', validateBody(createChangeRiskQuestionSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const created = await createRiskQuestion(client, req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch('/risk-questions/:id', validateBody(updateChangeRiskQuestionSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const updated = await updateRiskQuestion(client, String(req.params.id), req.body);
    if (!updated) return void res.json({ success: true });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete('/risk-questions/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const deactivated = await deactivateRiskQuestion(client, String(req.params.id));
    res.json(deactivated);
  } catch (err) {
    next(err);
  }
});

router.get('/calendar', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasAnyRole(req, ['admin', 'fulfiller', 'change_manager'])) {
      throw new AppError(403, 'Insufficient permissions');
    }
    const client = getRequestClient(req);
    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const result = await getChangeCalendar(client, { from, to });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/conflicts/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query('SELECT 1 FROM changes WHERE id = $1', [req.params.id]);
    if (parent.rows.length === 0) throw NotFound('Change not found');
    const conflicts = await listChangeConflicts(client, String(req.params.id));
    res.json({ conflicts });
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
      const result = await listChanges(
        client,
        req.query as Record<string, unknown>,
        { id: req.user!.id },
        { hasChangeRole: hasChangeRole(req), page, limit },
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/changes/stats ───
router.get('/by-ci/:ciId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req) && !isAdminRole(req)) {
      res.json({ changes: [] });
      return;
    }
    const client = getRequestClient(req);
    const openOnly = req.query.open === 'true';
    const result = await client.query(
      `SELECT c.id, c.number, c.title, c.status::text AS status, c.updated_at
         FROM changes c
         JOIN change_cis cc ON cc.change_id = c.id AND cc.tenant_id = c.tenant_id
        WHERE c.tenant_id = current_tenant_id()
          AND cc.ci_id = $1
          ${openOnly ? `AND c.status::text NOT IN ('closed', 'cancelled', 'rejected')` : ''}
        ORDER BY c.updated_at DESC`,
      [req.params.ciId],
    );
    res.json({ changes: result.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/stats', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const stats = await getChangeStats(client);
    res.json(stats);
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
      const result = await listChangeTaskQueue(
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

router.get('/tasks/:taskId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const task = await getChangeTask(client, String(req.params.taskId));
    res.json(task);
  } catch (err) {
    next(err);
  }
});

router.get('/nav', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const nav = await getChangeNav(
      client,
      req.query as Record<string, unknown>,
      { id: req.user!.id },
      { hasChangeRole: hasChangeRole(req) },
    );
    res.json(nav);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/risk-answers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await getRiskAnswers(client, actorFrom(req), String(req.params.id));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/risk-assessment',
  validateBody(submitChangeRiskAssessmentSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const result = await submitRiskAssessment(client, actorFrom(req), String(req.params.id), req.body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const change = await getChange(client, actorFrom(req), String(req.params.id));
    res.json(change);
  } catch (err) {
    next(err);
  }
});

router.post('/', validateBody(createChangeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const created = await createChange(client, actorFrom(req), req.body);
    enqueueNotificationDispatchStartJob({
      tenantId: req.user!.tenant_id,
      entityType: 'change',
      triggerKey: 'change.created',
      entityId: String(created.id),
      actorUserId: req.user!.id,
    }).catch(() => {});
    res.status(201).json(created);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      return next(new AppError(409, 'Change number conflict; retry create'));
    }
    next(err);
  }
});

router.patch('/:id', validateBody(updateChangeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const updated = await updateChange(client, actorFrom(req), String(req.params.id), req.body);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const TRANSITION_TRIGGER_BY_ACTION: Record<string, string> = {
  request_approval: 'change.pending_approval',
  approve: 'change.approved',
  reject: 'change.rejected',
  schedule: 'change.scheduled',
};

router.post('/:id/transition', validateBody(changeTransitionSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const updated = await transitionChange(client, actorFrom(req), String(req.params.id), req.body);
    const advanced = await advanceChangeIfPhaseComplete(client, actorFrom(req), String(req.params.id));
    const result = advanced || updated;
    const transitionTrigger = TRANSITION_TRIGGER_BY_ACTION[String(req.body.action)]
      || (String(result.status) === 'pending_approval' && String(updated.status) !== 'pending_approval'
        ? TRANSITION_TRIGGER_BY_ACTION.request_approval
        : undefined);
    if (transitionTrigger) {
      enqueueNotificationDispatchStartJob({
        tenantId: req.user!.tenant_id,
        entityType: 'change',
        triggerKey: transitionTrigger,
        entityId: String(req.params.id),
        actorUserId: req.user!.id,
      }).catch(() => {});
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/approvals/:approvalId/decision', validateBody(changeApprovalDecisionSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await decideApproval(
      client,
      actorFrom(req),
      String(req.params.id),
      String(req.params.approvalId),
      req.body,
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/journal', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query('SELECT 1 FROM changes WHERE id = $1', [req.params.id]);
    if (parent.rows.length === 0) throw NotFound('Change not found');
    const entries = await getJournal(client, String(req.params.id));
    res.json({ entries });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/journal',
  validateBody(addChangeJournalEntrySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const entry = await addJournalEntry(client, actorFrom(req), String(req.params.id), req.body);
      res.status(201).json(entry);
    } catch (err) {
      next(err);
    }
  },
);

router.get('/:id/tasks', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const parent = await client.query('SELECT 1 FROM changes WHERE id = $1', [req.params.id]);
    if (parent.rows.length === 0) throw NotFound('Change not found');
    const tasks = await listChangeTasks(client, String(req.params.id));
    res.json({ tasks });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/tasks', validateBody(createChangeTaskSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const created = await createChangeTask(client, actorFrom(req), String(req.params.id), req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/tasks/:taskId', validateBody(updateChangeTaskSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const before = await client.query(
      `SELECT status FROM changes WHERE tenant_id = current_tenant_id() AND id = $1`,
      [req.params.id],
    );
    const updated = await updateChangeTask(
      client,
      actorFrom(req),
      String(req.params.id),
      String(req.params.taskId),
      req.body,
    );
    const change = await advanceChangeIfPhaseComplete(client, actorFrom(req), String(req.params.id));
    const transitionTrigger = change && before.rows[0] && String(change.status) !== String(before.rows[0].status)
      ? TRANSITION_TRIGGER_BY_ACTION[
        String(change.status) === 'pending_approval' ? 'request_approval'
          : String(change.status) === 'implementing' ? 'start_implementation'
            : ''
      ]
      : undefined;
    if (transitionTrigger) {
      enqueueNotificationDispatchStartJob({
        tenantId: req.user!.tenant_id,
        entityType: 'change',
        triggerKey: transitionTrigger,
        entityId: String(req.params.id),
        actorUserId: req.user!.id,
      }).catch(() => {});
    }
    res.json({ task: updated, change });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/audit', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const entries = await getAudit(client, String(req.params.id));
    res.json({ entries });
  } catch (err) {
    next(err);
  }
});

export default router;
