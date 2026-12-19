/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  authenticate,
  getRequestClient,
  releaseTenantClient,
  setTenantRLS,
} from '../../middleware/auth';
import { canAccessImprovements, canReadAllIncidents, hasAnyRole, hasChangeRole, hasProblemRole, isAdminRole, isFulfillerRole } from '../roles';
import { getTodoSummary, type TodoScope } from './summary';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

router.get('/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope: TodoScope = req.query.scope === 'group' ? 'group' : 'me';
    const summary = await getTodoSummary(getRequestClient(req), {
      scope,
      userId: req.user!.id,
      canReadAllIncidents: canReadAllIncidents(req),
      hasChangeRole: hasChangeRole(req),
      hasProblemRole: hasProblemRole(req) || hasAnyRole(req, ['problem_manager']),
      canAccessImprovements: canAccessImprovements(req),
      canReadReleases: isAdminRole(req) || hasChangeRole(req) || isFulfillerRole(req),
    });
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

export default router;
