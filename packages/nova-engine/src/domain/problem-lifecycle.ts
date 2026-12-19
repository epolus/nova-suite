/* SPDX-License-Identifier: AGPL-3.0-only */
export {
  PROBLEM_LIFECYCLE_ACTIONS,
  PROBLEM_RESOLUTION_CODES,
  PROBLEM_STATUSES,
  allowedProblemActions,
  assertProblemActionAllowed,
  isProblemLifecycleAction,
  nextStatusForAction,
  resolutionCodeForAction,
} from '@nova-suite/shared';
export type {
  ProblemLifecycleAction,
  ProblemResolutionCode,
  ProblemStatus,
} from '@nova-suite/shared';
