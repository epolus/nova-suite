/* SPDX-License-Identifier: AGPL-3.0-only */
import { z } from 'zod';
import { uuidSchema } from './common';

export const createProblemSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  impact: z.enum(['low', 'medium', 'high']).default('medium'),
  category: z.string().max(100).optional(),
  status: z.enum([
    'new',
    'investigating',
    'root_cause_identified',
    'fix_in_progress',
    'resolved',
    'closed',
    'known_error',
  ]).optional(),
  root_cause: z.string().max(10000).optional(),
  symptoms: z.string().max(10000).optional(),
  workaround: z.string().max(10000).optional(),
  permanent_fix: z.string().max(10000).optional(),
  reported_by: uuidSchema.optional(),
  assigned_to: uuidSchema.nullable().optional(),
  assignment_group_id: uuidSchema,
  affected_ci: uuidSchema.nullable().optional(),
  resolution_notes: z.string().max(10000).optional(),
});

export const updateProblemSchema = createProblemSchema.partial();

export const updateProblemTaskSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().max(10000).nullable().optional(),
  task_type: z.enum(['investigate', 'analyze', 'test', 'document']).nullable().optional(),
  is_active: z.boolean().optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'blocked']).optional(),
  assigned_to: uuidSchema.nullable().optional(),
  due_date: z.string().nullable().optional(),
});

export type CreateProblemInput = z.input<typeof createProblemSchema>;
export type UpdateProblemInput = z.input<typeof updateProblemSchema>;
export type UpdateProblemTaskInput = z.input<typeof updateProblemTaskSchema>;

export type CreateProblem = z.output<typeof createProblemSchema>;
export type UpdateProblem = z.output<typeof updateProblemSchema>;
export type UpdateProblemTask = z.output<typeof updateProblemTaskSchema>;
