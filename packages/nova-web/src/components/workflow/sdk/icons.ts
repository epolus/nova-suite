/* SPDX-License-Identifier: AGPL-3.0-only */
/**
 * SDK 4 no longer ships the full Phosphor set. Register every icon name our
 * node types use via defineIcons + WorkflowBuilder.Root `icons`.
 * @see https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#icons
 */
import arrowsMergeIcon from '@iconify-icons/ph/arrows-merge';
import arrowsSplitIcon from '@iconify-icons/ph/arrows-split';
import bellIcon from '@iconify-icons/ph/bell';
import bracketsCurlyIcon from '@iconify-icons/ph/brackets-curly';
import clipboardTextIcon from '@iconify-icons/ph/clipboard-text';
import codeIcon from '@iconify-icons/ph/code';
import gitBranchIcon from '@iconify-icons/ph/git-branch';
import lightningIcon from '@iconify-icons/ph/lightning';
import magnifyingGlassIcon from '@iconify-icons/ph/magnifying-glass';
import playIcon from '@iconify-icons/ph/play';
import plusCircleIcon from '@iconify-icons/ph/plus-circle';
import repeatIcon from '@iconify-icons/ph/repeat';
import sealCheckIcon from '@iconify-icons/ph/seal-check';
import shareNetworkIcon from '@iconify-icons/ph/share-network';
import stopIcon from '@iconify-icons/ph/stop';
import ticketIcon from '@iconify-icons/ph/ticket';
import timerIcon from '@iconify-icons/ph/timer';
import treeStructureIcon from '@iconify-icons/ph/tree-structure';
import userPlusIcon from '@iconify-icons/ph/user-plus';
import webhooksLogoIcon from '@iconify-icons/ph/webhooks-logo';
import { defineIcons } from '@workflowbuilder/sdk';
import type { UnifiedBuilderNodeType } from '@nova-suite/shared';

export const workflowIcons = defineIcons({
  Play: playIcon,
  Lightning: lightningIcon,
  GitBranch: gitBranchIcon,
  Timer: timerIcon,
  Stop: stopIcon,
  WebhooksLogo: webhooksLogoIcon,
  MagnifyingGlass: magnifyingGlassIcon,
  PlusCircle: plusCircleIcon,
  TreeStructure: treeStructureIcon,
  Bell: bellIcon,
  Ticket: ticketIcon,
  UserPlus: userPlusIcon,
  Code: codeIcon,
  ShareNetwork: shareNetworkIcon,
  Repeat: repeatIcon,
  ArrowsSplit: arrowsSplitIcon,
  ArrowsMerge: arrowsMergeIcon,
  SealCheck: sealCheckIcon,
  ClipboardText: clipboardTextIcon,
  BracketsCurly: bracketsCurlyIcon,
});

declare module '@workflowbuilder/sdk' {
  interface Register {
    icons: typeof workflowIcons;
  }
}

export type WorkflowIconName = keyof typeof workflowIcons;

export const NODE_TYPE_ICONS: Record<UnifiedBuilderNodeType, WorkflowIconName> = {
  start: 'Play',
  activity: 'Lightning',
  decision: 'GitBranch',
  delay: 'Timer',
  end: 'Stop',
  'action.rest': 'WebhooksLogo',
  'action.ci.lookup': 'MagnifyingGlass',
  'action.ci.create': 'PlusCircle',
  'decision.advanced': 'TreeStructure',
  'action.notification': 'Bell',
  'action.ticket': 'Ticket',
  'action.assign': 'UserPlus',
  'action.script': 'Code',
  'call.workflow': 'ShareNetwork',
  'loop.foreach': 'Repeat',
  'parallel.fork': 'ArrowsSplit',
  'parallel.join': 'ArrowsMerge',
  'action.approval': 'SealCheck',
  'action.task': 'ClipboardText',
  'variables.set': 'BracketsCurly',
};
