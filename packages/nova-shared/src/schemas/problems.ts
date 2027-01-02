/* SPDX-License-Identifier: AGPL-3.0-only */
import { z } from 'zod';
import { uuidSchema } from './common';

export const createProblemSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  impact: z.enum(['low', 'medium', 'high']).default('medium'),
  urgency: z.enum(['low', 'medium', 'high']).default('medium'),
  category: z.string().max(100).optional(),
  root_cause: z.string().max(10000).optional(),
  symptoms: z.string().max(10000).optional(),
  workaround: z.string().max(10000).optional(),
  permanent_fix: z.string().max(10000).optional(),
  reported_by: uuidSchema.optional(),
  assigned_to: uuidSchema.nullable().optional(),
  assignment_group_id: uuidSchema,
  affected_ci: uuidSchema.nullable().optional(),
  resolution_notes: z.string().max(10000).optional(),
  custom_fields: z.record(z.string(), z.unknown()).optional(),
});

export const updateProblemSchema = createProblemSchema.partial();

export const problemLifecycleSchema = z.object({
  action: z.enum([
    'confirm',
    'identify_root_cause',
    'mark_known_error',
    'start_fix',
    'resolve',
    'complete',
    'cancel',
    'accept_risk',
    'duplicate',
    'reanalyze',
    'resolve_related_incidents',
  ]),
  duplicate_of_id: uuidSchema.optional(),
  risk_accepted_reason: z.string().max(10000).optional(),
  resolution_notes: z.string().max(10000).optional(),
  cancel_reason: z.string().max(10000).optional(),
});

export const addProblemJournalSchema = z.object({
  entry_type: z.enum(['comment', 'work_note']).default('work_note'),
  content: z.string().min(1).max(10000),
  is_customer_visible: z.boolean().optional(),
});

export const updateProblemTaskSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().max(10000).nullable().optional(),
  task_type: z.enum(['investigate', 'analyze', 'test', 'document', 'rca', 'general']).nullable().optional(),
  is_active: z.boolean().optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'blocked']).optional(),
  assigned_to: uuidSchema.nullable().optional(),
  assignment_group_id: uuidSchema.nullable().optional(),
  due_date: z.string().nullable().optional(),
  cause_notes: z.string().max(10000).nullable().optional(),
  workaround: z.string().max(10000).nullable().optional(),
  proposed_fix: z.string().max(10000).nullable().optional(),
});

export type CreateProblemInput = z.input<typeof createProblemSchema>;
export type UpdateProblemInput = z.input<typeof updateProblemSchema>;
export type UpdateProblemTaskInput = z.input<typeof updateProblemTaskSchema>;
export type ProblemLifecycleInput = z.input<typeof problemLifecycleSchema>;

export type CreateProblem = z.output<typeof createProblemSchema>;
export type UpdateProblem = z.output<typeof updateProblemSchema>;
export type UpdateProblemTask = z.output<typeof updateProblemTaskSchema>;
