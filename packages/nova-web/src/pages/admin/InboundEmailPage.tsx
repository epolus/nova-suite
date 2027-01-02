/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import {
  admin,
  catalog,
  inboundEmail as inboundEmailApi,
  type AssignmentGroupItem,
  type InboundEmailRule,
  type MailboxItem,
  type ServiceItem,
} from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Spinner from '@/components/Spinner';
import { INBOUND_EMAIL_QUERY_KEY } from './inboundEmailForms';
import InboundEmailHistoryPanel from './InboundEmailHistoryPanel';
import InboundEmailMailboxesPanel from './InboundEmailMailboxesPanel';
import InboundEmailRulesPanel from './InboundEmailRulesPanel';

type Tab = 'mailboxes' | 'rules' | 'history';

type InboundEmailData = {
  mailboxes: MailboxItem[];
  rules: InboundEmailRule[];
  groups: AssignmentGroupItem[];
  catalogItems: ServiceItem[];
};

const EMPTY: InboundEmailData = { mailboxes: [], rules: [], groups: [], catalogItems: [] };

export default function InboundEmailPage() {
  const t = useTranslations('pages.admin.inboundEmail');
  const [tab, setTab] = useState<Tab>('mailboxes');
  const [actionError, setActionError] = useState('');

  const query = useQuery({
    queryKey: INBOUND_EMAIL_QUERY_KEY,
    queryFn: async (): Promise<InboundEmailData> => {
      const [mb, rl, ag, items] = await Promise.all([
        inboundEmailApi.mailboxes(),
        inboundEmailApi.rules(),
        admin.assignmentGroups(),
        catalog.items(),
      ]);
      return {
        mailboxes: mb.mailboxes,
        rules: rl.inbound_email_rules,
        groups: ag.assignment_groups,
        catalogItems: items.items,
      };
    },
  });

  const data = query.data ?? EMPTY;
  const loadError = query.error instanceof Error ? query.error.message : query.error ? t('loadFailed') : '';
  const error = actionError || loadError;

  if (query.isLoading) return <Spinner />;

  return (
    <>
      <PageHeader title={t('title')} description={t('description')} />
      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      <div className="mb-4 flex gap-2 border-b border-gray-200">
        {([
          ['mailboxes', 'tabMailboxes'],
          ['rules', 'tabRules'],
          ['history', 'tabHistory'],
        ] as const).map(([key, labelKey]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${
              tab === key
                ? 'border-primary text-primary'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {tab === 'mailboxes' ? (
        <InboundEmailMailboxesPanel
          mailboxes={data.mailboxes}
          groups={data.groups}
          catalogItems={data.catalogItems}
          onError={setActionError}
        />
      ) : tab === 'rules' ? (
        <InboundEmailRulesPanel
          rules={data.rules}
          mailboxes={data.mailboxes}
          catalogItems={data.catalogItems}
          onError={setActionError}
        />
      ) : (
        <InboundEmailHistoryPanel mailboxes={data.mailboxes} />
      )}
    </>
  );
}
