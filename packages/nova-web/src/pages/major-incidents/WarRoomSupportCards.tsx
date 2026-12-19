/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import Card from '../../components/Card';
import { Button } from '../../components/ui/button';
import { Link } from 'react-router';
import { majorIncidents as majorIncidentsApi } from '../../api/client';

export function WarRoomSupportCards({
  suggestedRunbooks,
  assignedTeamId,
  onCallName,
  commPlans,
  canManage,
  disabled,
  majorIncidentId,
  onCommPlansChange,
}: {
  suggestedRunbooks: Array<Record<string, unknown>>;
  assignedTeamId: string;
  onCallName: string | null;
  commPlans: Array<Record<string, unknown>>;
  canManage: boolean;
  disabled: boolean;
  majorIncidentId: string;
  onCommPlansChange: (plans: Array<Record<string, unknown>>) => void;
}) {
  const t = useTranslations('pages.majorIncidents.warRoom');
  return (
    <>
      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{t('runbooks')}</h3>
        <ul className="text-sm space-y-1 text-gray-800">
          {suggestedRunbooks.map((rb) => (
            <li key={String(rb.id)}>
              <Link className="text-primary hover:underline" to={`/knowledge?articleId=${String(rb.kb_article_id || rb.id)}`}>
                {String(rb.article_number)} — {String(rb.article_title)}
              </Link>
            </li>
          ))}
        </ul>
        {suggestedRunbooks.length === 0 && (
          <p className="text-xs text-gray-500">{t('noRunbooks')}</p>
        )}
      </Card>
      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{t('onCall')}</h3>
        <p className="text-sm text-gray-800">{assignedTeamId && onCallName ? onCallName : t('noOnCall')}</p>
      </Card>
      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{t('commPlans')}</h3>
        {commPlans.length === 0 ? <p className="text-xs text-gray-500">{t('noCommPlans')}</p> : commPlans.map((plan) => (
          <p key={String(plan.id)} className="text-sm">{String(plan.name)} · {String(plan.status)}</p>
        ))}
        {canManage && !disabled && (
          <Button className="mt-2" size="sm" variant="outline" onClick={() => {
            if (!majorIncidentId) return;
            void majorIncidentsApi.createCommPlan(majorIncidentId, { name: t('defaultCommPlan'), cadence_minutes: 30 }).then(() =>
              majorIncidentsApi.commPlans(majorIncidentId).then((res) => onCommPlansChange(res.plans)),
            );
          }}>{t('addCommPlan')}</Button>
        )}
      </Card>
    </>
  );
}
