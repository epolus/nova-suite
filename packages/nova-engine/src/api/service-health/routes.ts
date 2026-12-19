/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getRequestClient,
  releaseTenantClient,
  setTenantRLS,
} from '../../middleware/auth';
import { validateQuery } from '../../middleware/validate';
import { AppError } from '../../middleware/errorHandler';
import { uuidSchema } from '../../domain/schemas';
import { canViewAlerts } from '../roles';
import { getServiceHealthDetail, listServiceHealth } from './query';
import { SERVICE_HEALTH_STATES } from './score';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

const listQuerySchema = z.object({
  search: z.string().max(200).optional(),
  severity: z.enum(['all', ...SERVICE_HEALTH_STATES]).default('all'),
  assignment_group_id: uuidSchema.optional(),
  company_id: uuidSchema.optional(),
});

router.get('/', validateQuery(listQuerySchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = req.query as unknown as z.infer<typeof listQuerySchema>;
    const result = await listServiceHealth(getRequestClient(req), {
      search: query.search?.trim() ?? '',
      severity: query.severity ?? 'all',
      assignmentGroupId: query.assignment_group_id ?? null,
      companyId: query.company_id ?? null,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'Invalid service id');
    const company = uuidSchema.safeParse(typeof req.query.company_id === 'string' ? req.query.company_id : undefined);
    if (req.query.company_id != null && req.query.company_id !== '' && !company.success) {
      throw new AppError(400, 'Invalid company id');
    }
    const group = uuidSchema.safeParse(
      typeof req.query.assignment_group_id === 'string' ? req.query.assignment_group_id : undefined,
    );
    if (req.query.assignment_group_id != null && req.query.assignment_group_id !== '' && !group.success) {
      throw new AppError(400, 'Invalid assignment group id');
    }
    const detail = await getServiceHealthDetail(
      getRequestClient(req),
      id.data,
      canViewAlerts(req),
      company.success ? company.data : null,
      group.success ? group.data : null,
    );
    if (!detail) throw new AppError(404, 'Service not found');
    res.json({ service: detail });
  } catch (err) {
    next(err);
  }
});

export default router;
